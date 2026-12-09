import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFileSync } from 'node:fs'
import { timingSafeEqual } from 'node:crypto'
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server'
import QR from 'qrcode'
import * as C from './core.ts'
import * as V from './views.ts'
import * as N from './notify.ts'

const PORT = Number(process.env.PORT ?? 8787)
const ORIGIN = (process.env.PUBLIC_URL ?? `http://localhost:${PORT}`).replace(/\/$/, '')
const STORE = process.env.STORE_URL ?? 'http://127.0.0.1:3300'
const MERCHANT_KEY = process.env.RECEIPT_KEY || C.rnd()
const RP = new URL(ORIGIN).hostname, SECURE = ORIGIN.startsWith('https:')
const ADMIN = process.env.ADMIN_KEY ?? C.setting('admin', () => C.rnd())
const phoneKey = () => C.setting('phone', () => C.rnd())
const same = (a: string, b: string) => timingSafeEqual(C.sha(a), C.sha(b))
class Http extends Error { status: number; constructor(status: number, m: string) { super(m); this.status = status } }

const cookies = (q: IncomingMessage) => Object.fromEntries((q.headers.cookie ?? '').split(/; */).filter(Boolean).map(c => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)] })) as Record<string, string>
const addCookie = (r: ServerResponse, k: string, v: string) => r.appendHeader('Set-Cookie', `${k}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${SECURE ? '; Secure' : ''}`)
async function body(q: IncomingMessage) { let s = ''; for await (const c of q) { s += c; if (s.length > 100_000) throw new Http(413, 'Too large') } return s }
const form = async (q: IncomingMessage) => Object.fromEntries(new URLSearchParams(await body(q))) as Record<string, string>
const json = async (q: IncomingMessage) => { try { return JSON.parse(await body(q)) ?? {} } catch (e) { if (e instanceof Http) throw e; throw new Http(400, 'Bad JSON') } }
const html = (r: ServerResponse, s: string, status = 200) => { r.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(s) }
const send = (r: ServerResponse, o: unknown, status = 200) => { r.writeHead(status, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
const go = (r: ServerResponse, to: string) => { r.writeHead(303, { Location: to }); r.end() }

const isAdmin = (q: IncomingMessage) => same(cookies(q).adm ?? '', C.sha('adm' + ADMIN).toString('base64url'))
const isPhone = (q: IncomingMessage) => same(cookies(q).phone ?? '', C.sha('phone' + phoneKey()).toString('base64url'))

let waiting = 0
let win = 0, hits = 0
function limit() { const w = Math.floor(Date.now() / 60_000); if (w !== win) { win = w; hits = 0 } if (++hits > 150) throw new Http(429, 'Too many requests. Try again in a minute.') }

const keys = () => C.db.prepare('SELECT * FROM passkeys').all() as { id: string; pub: string; counter: number; transports: string }[]
/** Whether this phone, not just any phone, set up a passkey. Only affects what the page offers. */
const hasKey = (q: IncomingMessage) => keys().some(k => k.id === cookies(q).pk)
async function checkSig(o: C.Order, response: any) {
  const k = keys().find(x => x.id === response?.id)
  if (!k) return null
  const v = await verifyAuthenticationResponse({
    response, expectedChallenge: Buffer.from(o.hash, 'hex').toString('base64url'), expectedOrigin: ORIGIN, expectedRPID: RP, requireUserVerification: true,
    // counter 0: lets a stored approval be re-checked later. Reuse is blocked by the single-use order state.
    credential: { id: k.id, publicKey: new Uint8Array(Buffer.from(k.pub, 'base64url')), counter: 0 },
  }).catch(() => null)
  return v?.verified ? k : null
}
let regChallenge = { v: '', at: 0 }

// The merchant's server calls these. Never reachable through the public link, and the key is checked too.
async function internal(q: IncomingMessage, r: ServerResponse, path: string, url: URL) {
  if (q.headers['x-forwarded-for'] || !same(String(q.headers['x-receipt-key'] ?? ''), MERCHANT_KEY)) throw new Http(404, 'Page not found')
  if (path === '/internal/holds' && q.method === 'POST') {
    const b = await json(q), id = String(b.number ?? ''), now = Date.now(), ua = String(b.userAgent ?? '').slice(0, 300), customer = String(b.customer ?? '').slice(0, 60)
    if (!C.ORDER_ID.test(id) || !b.placedBy?.name) throw new Http(400, 'The order is not valid.')
    const prev = C.orderBy('id', id)
    if (prev ? !b.k || !same(prev.k, String(b.k)) || prev.status !== 'changes_requested' : b.k) throw new Http(409, 'The order being corrected has ended. Start a new order.')
    const d = C.buildDoc(id, (prev?.version ?? 0) + 1, customer, b.placedBy, b.cart, prev ? C.docOf(prev) : null, String(b.merchant ?? ''))
    if (typeof d === 'string') throw new Http(400, d)
    const t = JSON.stringify(d), hash = C.sha(t).toString('hex'), k = prev?.k ?? C.rnd(12)
    if (prev) {
      // The old review token stops working, so the old cart can't be approved.
      const c = C.db.prepare("UPDATE orders SET status='pending', version=?, doc=?, hash=?, token=?, at=?, ua=? WHERE id=? AND status='changes_requested' AND version=?").run(d.version, t, hash, C.rnd(), now, ua, id, prev.version)
      if (Number(c.changes) !== 1) throw new Http(409, 'This order changed. Start again.')
      C.log(id, d.placedBy.name, `Sent a corrected cart (v${d.version}): ${d.changes.join('; ') || 'no changes'}`)
    } else {
      if (Number((C.db.prepare("SELECT count(*) c FROM orders WHERE status='pending'").get() as any).c) >= 50) throw new Http(429, 'Too many orders are waiting. Try again later.')
      C.db.prepare("INSERT INTO orders(id,k,token,status,version,doc,hash,ua,created,at) VALUES(?,?,?,'pending',1,?,?,?,?,?)").run(id, k, C.rnd(), t, hash, ua, now, now)
      C.log(id, d.placedBy.name, `Checked out: ${d.lines.map(l => `${l.qty} × ${l.item}, ${C.optText(l)}`).join('; ')} for ${C.money(d.total)}`)
      C.log(id, d.merchant, C.isShopify(id) ? 'Paused the order: card authorized, not charged, nothing ships' : 'Paused the order before payment'); C.log(id, 'Receipt', 'Asked the shopper to review the final cart')
    }
    // After the merchant has the answer, so it has stored the hold before the shopper can act.
    send(r, { k, version: d.version, hash }); setTimeout(() => N.orderPaused(id, ORIGIN), 300); return
  }
  const x = path.match(/^\/internal\/holds\/([\w-]{3,20})$/)
  let o = x && C.ORDER_ID.test(x[1]) ? C.orderBy('id', x[1]) : undefined
  if (!x || !o) throw new Http(404, 'Order not found')
  if (url.searchParams.get('wait') === '1' && waiting < 100) {
    // Hold until the shopper answers, at most 20 seconds so proxies and browsers don't time out.
    waiting++
    try { for (let i = 0; i < 40 && o?.status === 'pending' && !r.destroyed; i++) { await new Promise(f => setTimeout(f, 500)); o = C.orderBy('id', x[1]) } } finally { waiting-- }
    if (!o || r.destroyed) return
  }
  send(r, { status: o.status, version: o.version, note: o.note, problem: C.problem(o.id) })
}
/** Where the merchant's side lives: the Shopify app for SH- orders, otherwise the store behind the proxy. */
const SHOPIFY_APP = (process.env.SHOPIFY_APP_URL ?? 'http://127.0.0.1:3457').replace(/\/$/, '')
const merchantUrl = (o: C.Order) => C.isShopify(o.id) ? SHOPIFY_APP : STORE
/** Tells a Shopify merchant the shopper declined or sent the cart back, so it can cancel or keep holding the order. */
async function tell(o: C.Order, status: 'declined' | 'changes_requested', note = '') {
  if (!C.isShopify(o.id)) return
  try {
    const x = await fetch(SHOPIFY_APP + '/api/receipt/answer', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-receipt-key': MERCHANT_KEY }, body: JSON.stringify({ number: o.id, version: o.version, status, note }), signal: AbortSignal.timeout(15_000) })
    const r = (await x.json().catch(() => ({}))) as any
    if (x.ok) C.log(o.id, C.docOf(o).merchant, r.done ?? (status === 'declined' ? 'Cancelled the order. The card was not charged' : 'Kept the order on hold'))
    else C.setProblem(o.id, r.error ?? 'The store did not accept the answer.')
  } catch { C.setProblem(o.id, 'The store could not be reached with the answer.') }
}
/** Tells the merchant to place the approved order. */
async function release(o: C.Order) {
  const who = C.docOf(o).merchant
  let p = `${who} could not be reached to place the order.`
  for (let i = 0; i < 2; i++) try {
    const x = await fetch(merchantUrl(o) + '/api/receipt/release', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-receipt-key': MERCHANT_KEY }, body: JSON.stringify({ number: o.id, version: o.version, hash: o.hash }), signal: AbortSignal.timeout(10_000) })
    if (x.ok) { const r = (await x.json().catch(() => ({}))) as any; C.setProblem(o.id, null); C.log(o.id, who, r.done ?? `Placed order ${o.id}. Demo store: no payment taken, nothing ships`); return }
    p = ((await x.json().catch(() => ({}))) as any).error ?? p; break
  } catch { /* try once more */ }
  C.setProblem(o.id, p); C.log(o.id, who, `Approved, but the order was not placed: ${p}`)
}
/** Everything else is the storefront. Receipt's own cookies are not passed to it. */
function proxy(q: IncomingMessage, r: ServerResponse) {
  const to = new URL(STORE), headers: Record<string, any> = { ...q.headers, 'x-forwarded-host': new URL(ORIGIN).host, 'x-forwarded-proto': SECURE ? 'https' : 'http' }
  delete headers['x-receipt-key']
  const keep = (q.headers.cookie ?? '').split(/; */).filter(c => !/^(phone|adm|pk|sid)=/.test(c)).join('; ')
  if (keep) headers.cookie = keep; else delete headers.cookie
  const up = request({ host: to.hostname, port: to.port, method: q.method, path: q.url, headers }, a => { r.writeHead(a.statusCode ?? 502, { ...a.headers, 'x-robots-tag': 'noindex, nofollow' }); a.pipe(r) })
  up.on('error', () => { if (!r.headersSent) html(r, V.error('The store is starting. Try again in a moment.'), 502); else r.end() })
  r.on('close', () => up.destroy()); q.pipe(up)
}

async function phone(q: IncomingMessage, r: ServerResponse, path: string) {
  let x: RegExpMatchArray | null
  if ((x = path.match(/^\/pair\/([\w-]+)$/))) { if (!same(x[1], phoneKey())) throw new Http(404, 'Page not found'); addCookie(r, 'phone', C.sha('phone' + phoneKey()).toString('base64url')); return go(r, '/phone') }
  if ((x = path.match(/^\/r\/([\w-]{20,40})$/))) {
    const l = N.linked(x[1])
    if (!l) throw new Http(404, 'This review link has ended. The cart was answered, replaced or expired.')
    if (isPhone(q)) return go(r, '/review/' + l.o.token)
    if (l.used) throw new Http(410, 'This link was already opened on another phone.')
    // Opening the page does not use up the link, so link previews can't claim it. Only the button does.
    if (q.method !== 'POST') return html(r, V.openLink(x[1]))
    if (!N.claim(x[1])) throw new Http(410, 'This link was already opened on another phone.')
    addCookie(r, 'phone', C.sha('phone' + phoneKey()).toString('base64url')); C.log(l.o.id, 'Shopper', 'Opened the texted review link on their phone')
    return go(r, '/review/' + l.o.token)
  }
  if (!isPhone(q)) throw new Http(404, 'Page not found')
  if (path === '/phone') return html(r, V.phone(hasKey(q)))
  if (path === '/api/phone/state') return send(r, { passkey: hasKey(q), waiting: C.allOrders().filter(o => o.status === 'pending').map(o => ({ token: o.token, by: C.docOf(o).placedBy.name, total: C.money(C.docOf(o).total, C.docOf(o).currency), id: o.id, version: o.version })) })
  if (path === '/api/phone/reg' && q.method === 'GET') {
    const o = await generateRegistrationOptions({ rpName: 'Receipt demo', rpID: RP, userName: 'shopper@demo', userDisplayName: 'Receipt demo shopper', attestationType: 'none', authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' } })
    regChallenge = { v: o.challenge, at: Date.now() }; return send(r, o)
  }
  if (path === '/api/phone/reg' && q.method === 'POST') {
    const response = await json(q), ch = regChallenge; regChallenge = { v: '', at: 0 }
    if (!ch.v || Date.now() - ch.at > 120_000) throw new Http(400, 'Setup timed out. Try again.')
    const v = await verifyRegistrationResponse({ response, expectedChallenge: ch.v, expectedOrigin: ORIGIN, expectedRPID: RP, requireUserVerification: true }).catch(() => null)
    if (!v?.verified || !v.registrationInfo) throw new Http(400, 'The passkey could not be verified.')
    const c = v.registrationInfo.credential
    C.db.prepare('INSERT OR REPLACE INTO passkeys VALUES(?,?,?,?,?)').run(c.id, Buffer.from(c.publicKey).toString('base64url'), c.counter, '', Date.now())
    addCookie(r, 'pk', c.id)
    return send(r, { ok: true })
  }
  if ((x = path.match(/^\/review\/([\w-]+)$/))) { const o = C.orderBy('token', x[1]); if (!o) throw new Http(404, 'This review was replaced by a newer cart.'); return html(r, V.review(o, hasKey(q))) }
  if ((x = path.match(/^\/api\/review\/([\w-]+)\/(options|approve|flag|decline)$/))) {
    if (q.method !== 'POST') throw new Http(405, 'POST only')
    const o = C.orderBy('token', x[1]), b = await json(q)
    if (!o || o.status !== 'pending') throw new Http(409, 'This cart is no longer waiting for approval.')
    const d = C.docOf(o)
    if (x[2] === 'flag') { const t = String(b.text ?? '').trim().slice(0, 300); if (!t) throw new Http(400, 'Say what is wrong.'); if (!C.move(o, 'changes_requested', { note: t, flagged: true })) throw new Http(409, 'This order changed.'); C.log(o.id, 'Shopper', `Flagged cart v${o.version}: “${t}”`); void tell(o, 'changes_requested', t); return send(r, { ok: true }) }
    if (x[2] === 'decline') { if (!C.move(o, 'declined')) throw new Http(409, 'This order changed.'); C.log(o.id, 'Shopper', `Declined cart v${o.version}. Nothing was charged`); void tell(o, 'declined'); return send(r, { ok: true }) }
    if (x[2] === 'options') return send(r, await generateAuthenticationOptions({ rpID: RP, challenge: new Uint8Array(Buffer.from(o.hash, 'hex')), userVerification: 'required', allowCredentials: keys().map(k => ({ id: k.id, transports: ['internal'] })) }))
    const ticked: string[] = Array.isArray(b.ticked) ? b.ticked.map(String) : []
    if (!C.tickKeys(d).every(k => ticked.includes(k))) throw new Http(400, 'Confirm every line first.')
    let a: C.Approval
    if (b.simulated === true) a = { simulated: true, method: 'Passcode (simulated)', at: Date.now(), ticked: C.tickKeys(d) }
    else { const k = await checkSig(o, b.response); if (!k) throw new Http(400, 'The device signature did not match this cart.'); a = { simulated: false, method: 'Device passkey (Face ID / Touch ID)', at: Date.now(), ticked: C.tickKeys(d), response: b.response, credentialId: k.id } }
    if (!C.move(o, 'approved', { approval: JSON.stringify(a) })) throw new Http(409, 'This order changed. Nothing was approved.')
    C.log(o.id, 'Shopper', `Approved ${C.money(d.total, d.currency)} (cart v${o.version}): ${a.method}`); C.log(o.id, 'Receipt', `Saved record rcpt_${o.hash.slice(0, 12)} with order ${o.id}`)
    if (d.merchant === C.MERCHANT || C.isShopify(o.id)) await release(o)
    return send(r, { ok: true })
  }
  throw new Http(404, 'Page not found')
}

async function admin(q: IncomingMessage, r: ServerResponse, path: string) {
  if (path === '/admin/login' && q.method === 'POST') { if (!same((await form(q)).key ?? '', ADMIN)) return html(r, V.login('That key is not right.'), 401); addCookie(r, 'adm', C.sha('adm' + ADMIN).toString('base64url')); return go(r, '/admin') }
  if (!isAdmin(q)) return html(r, V.login(), 401)
  if (path === '/admin') return html(r, V.admin(C.allOrders()))
  if (path === '/admin/pair') { const link = `${ORIGIN}/pair/${phoneKey()}`; return html(r, V.pair(link, await QR.toString(link, { type: 'svg', margin: 1 }), keys().length, N.number(), N.lastStatus(), N.via())) }
  if (path === '/admin/number' && q.method === 'POST') {
    const v = (await form(q)).number ?? '', n = v.trim() ? N.clean(v) : ''
    if (n === null) throw new Http(400, 'That phone number does not look right. Include the country code, like +1.')
    if (n !== N.number()) { C.setSetting('shopper', n); C.setSetting('phone', C.rnd()); C.setSetting('textstatus', '') }
    return go(r, '/admin/pair')
  }
  if (path === '/admin/number/test' && q.method === 'POST') { void N.test(); return go(r, '/admin/pair') }
  if (path === '/admin/unpair' && q.method === 'POST') { C.setSetting('phone', C.rnd()); return go(r, '/admin/pair') }
  const x = path.match(/^\/admin\/orders\/((?:RDG-|TH)\d{4,9}|CL-\d{6}|SH-\d{1,9})(\.json)?$/), o = x && C.orderBy('id', x[1])
  if (x && o) {
    const a = o.approval ? JSON.parse(o.approval) as C.Approval : null
    const hashOk = C.sha(o.doc).toString('hex') === o.hash, sigOk = a && !a.simulated ? !!(await checkSig(o, a.response)) : null
    if (x[2]) { r.setHeader('Content-Disposition', `attachment; filename="${o.id}.json"`); return send(r, { demo: true, record: 'rcpt_' + o.hash.slice(0, 12), status: o.status, cart_exact_text: o.doc, cart: C.docOf(o), cart_sha256: o.hash, fingerprint_matches: hashOk, approval: a, signature_valid: sigOk, public_key_cose_b64url: a?.credentialId ? keys().find(k => k.id === a.credentialId)?.pub : null, agent_user_agent: o.ua, events: C.events(o.id).map(e => ({ ...e, t: new Date(e.t).toISOString() })) }) }
    return html(r, V.evidence(o, a, hashOk, sigOk, /[?&]dispute=1(&|$)/.test(q.url ?? '')))
  }
  throw new Http(404, 'Page not found')
}

const FILES: Record<string, [string, string]> = {
  '/mark.svg': ['public/mark.svg', 'image/svg+xml'], '/base.css': ['src/styles.css', 'text/css'], '/live.css': ['live/live.css', 'text/css'], '/review.js': ['live/review.js', 'text/javascript'],
  '/webauthn.js': ['node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js', 'text/javascript'],
}
function file(r: ServerResponse, path: string) {
  const f = FILES[path] ?? (/^\/f\/(outfit|inter|barlow-condensed|jetbrains-mono)\/(\d+\.css|files\/[\w-]+\.woff2?)$/.test(path) ? ['node_modules/@fontsource/' + path.slice(3), path.endsWith('css') ? 'text/css' : 'font/woff2'] as const : null)
  if (!f) return false
  r.writeHead(200, { 'Content-Type': f[1], 'Cache-Control': 'max-age=300' }); r.end(readFileSync(f[0])); return true
}

createServer(async (q, r) => {
  try {
    const url = new URL(q.url ?? '/', 'http://x'), path = url.pathname
    if (/^\/api\/receipt(\/|$)/i.test(decodeURIComponent(path).replace(/\/+/g, '/'))) throw new Http(404, 'Page not found')
    const mine = FILES[path] || /^\/(admin|phone|pair|review|r|internal|f)(\/|$)|^\/api\/(phone|review)(\/|$)/.test(path)
    if (!mine) { if (q.method === 'POST' && path === '/api/checkout') limit(); return proxy(q, r) }
    r.setHeader('X-Robots-Tag', 'noindex, nofollow'); r.setHeader('X-Content-Type-Options', 'nosniff'); r.setHeader('X-Frame-Options', 'DENY'); r.setHeader('Referrer-Policy', 'same-origin'); r.setHeader('Cache-Control', 'no-store')
    r.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://cdn.shopify.com; frame-ancestors 'none'; form-action 'self'; base-uri 'none'")
    if (q.method === 'GET' && file(r, path)) return
    if (path.startsWith('/internal')) return await internal(q, r, path, url)
    if (q.method === 'POST') { limit(); const o = q.headers.origin; if (o && o !== ORIGIN) throw new Http(403, 'Wrong origin') }
    if (path.startsWith('/admin')) return await admin(q, r, path)
    return await phone(q, r, path)
  } catch (e) {
    const h = e instanceof Http ? e : new Http(500, 'Something went wrong.')
    if (!(e instanceof Http)) console.error(e)
    if (r.headersSent) return r.end()
    if ((q.url ?? '').match(/^\/(api|internal)/)) return send(r, { error: h.message }, h.status)
    html(r, V.error(h.message), h.status)
  }
}).on('upgrade', (q, sock, head) => {
  // The store's dev server live-reloads over a WebSocket, and Next 16 dev pages
  // only start once it connects. Pass /_next/ upgrades straight through.
  if (!(q.url ?? '').startsWith('/_next/')) return sock.destroy()
  const to = new URL(STORE)
  const up = request({ host: to.hostname, port: to.port, path: q.url, method: 'GET', headers: { ...q.headers, host: to.host } })
  up.on('upgrade', (a, upSock, upHead) => {
    sock.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(a.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`)
    if (upHead.length) sock.write(upHead)
    if (head.length) upSock.write(head)
    upSock.pipe(sock).pipe(upSock)
    upSock.on('error', () => sock.destroy()); sock.on('error', () => upSock.destroy())
  })
  up.on('response', () => sock.destroy())
  up.on('error', () => sock.destroy())
  up.end()
}).listen(PORT, process.env.HOST ?? '127.0.0.1', () => console.log(`Live store  ${ORIGIN}\nConsole     ${ORIGIN}/admin   (key: ${process.env.ADMIN_KEY ? 'from ADMIN_KEY' : ADMIN})`))
