import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFileSync } from 'node:fs'
import { timingSafeEqual } from 'node:crypto'
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server'
import QR from 'qrcode'
import * as C from './core.ts'
import * as V from './views.ts'
import * as N from './notify.ts'

const PORT = Number(process.env.PORT ?? 8787)
const ORIGIN = (process.env.PUBLIC_URL ?? `http://localhost:${PORT}`).replace(/\/$/, '')
const RP = new URL(ORIGIN).hostname, SECURE = ORIGIN.startsWith('https:')
const ADMIN = process.env.ADMIN_KEY ?? C.setting('admin', () => C.rnd())
const phoneKey = () => C.setting('phone', () => C.rnd())
const same = (a: string, b: string) => timingSafeEqual(C.sha(a), C.sha(b))
class Http extends Error { status: number; constructor(status: number, m: string) { super(m); this.status = status } }

const cookies = (q: IncomingMessage) => Object.fromEntries((q.headers.cookie ?? '').split(/; */).filter(Boolean).map(c => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)] })) as Record<string, string>
const addCookie = (r: ServerResponse, k: string, v: string) => r.appendHeader('Set-Cookie', `${k}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${SECURE ? '; Secure' : ''}`)
async function body(q: IncomingMessage) { let s = ''; for await (const c of q) { s += c; if (s.length > 20_000) throw new Http(413, 'Too large') } return s }
const form = async (q: IncomingMessage) => Object.fromEntries(new URLSearchParams(await body(q))) as Record<string, string>
const json = async (q: IncomingMessage) => { try { return JSON.parse(await body(q)) ?? {} } catch (e) { if (e instanceof Http) throw e; throw new Http(400, 'Bad JSON') } }
const html = (r: ServerResponse, s: string, status = 200) => { r.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(s) }
const send = (r: ServerResponse, o: unknown, status = 200) => { r.writeHead(status, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
const go = (r: ServerResponse, to: string) => { r.writeHead(303, { Location: to }); r.end() }

interface Sess { sid: string; cart: C.Line[]; editing: string | null }
function session(q: IncomingMessage, r: ServerResponse): Sess {
  const sid = cookies(q).sid, row = sid ? C.db.prepare('SELECT * FROM sessions WHERE sid=?').get(sid) as any : null
  if (row) return { sid, cart: JSON.parse(row.cart), editing: row.editing }
  const n = C.rnd(); addCookie(r, 'sid', n)
  return { sid: n, cart: [], editing: null }
}
const save = (s: Sess) => { C.db.prepare('INSERT INTO sessions VALUES(?,?,?,?) ON CONFLICT(sid) DO UPDATE SET cart=excluded.cart, editing=excluded.editing, at=excluded.at').run(s.sid, JSON.stringify(s.cart), s.editing, Date.now()) }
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

async function store(q: IncomingMessage, r: ServerResponse, path: string, url: URL) {
  const s = session(q, r), n = s.cart.reduce((a, l) => a + l.qty, 0), m = q.method
  let x: RegExpMatchArray | null
  if (m === 'GET' && path === '/') return html(r, V.home(n))
  if (m === 'GET' && (x = path.match(/^\/products\/([\w-]+)$/))) { const p = C.PRODUCTS.find(p => p.id === x![1]); if (p) return html(r, V.product(n, p)) }
  if (m === 'POST' && path === '/cart/add') {
    const f = await form(q), l = C.makeLine(f)
    if (typeof l === 'string') { const p = C.PRODUCTS.find(p => p.id === f.sku); if (!p) throw new Http(400, l); return html(r, V.product(n, p, l, f), 400) }
    if (s.cart.length >= 10) throw new Http(400, 'The cart is full.')
    s.cart.push(l); save(s); return go(r, '/cart')
  }
  if (m === 'POST' && path === '/cart/remove') { const i = Number((await form(q)).i); s.cart = s.cart.filter((_, j) => j !== i); save(s); return go(r, '/cart') }
  if (m === 'GET' && path === '/cart') return html(r, V.cart(n, s.cart, s.editing))
  if (m === 'GET' && path === '/checkout') return s.cart.length ? html(r, V.checkout(n, s.cart, s.editing)) : go(r, '/cart')
  if (m === 'POST' && path === '/checkout') {
    if (!s.cart.length) return go(r, '/cart')
    const f = await form(q), name = (f.name ?? '').trim().slice(0, 60), kind = f.kind
    if (!name || (kind !== 'agent' && kind !== 'person')) return html(r, V.checkout(n, s.cart, s.editing, 'Enter a name and say who is placing the order.', f), 400)
    const agent = kind === 'agent' ? (f.agent ?? '').trim().slice(0, 40) || 'Unnamed agent' : name, ua = String(q.headers['user-agent'] ?? '').slice(0, 300), now = Date.now()
    // Re-price every line now, so the cart the shopper sees is the cart that counts.
    const lines = s.cart.map(l => C.makeLine({ ...l, price: "", qty: String(l.qty) })); if (lines.some(l => typeof l === 'string')) throw new Http(400, 'An item in the cart is no longer available.')
    const placedBy = { kind: kind as 'agent' | 'person', name: agent, verified: false as const }
    const prev = s.editing ? C.orderBy('id', s.editing) : undefined
    if (prev && prev.status === 'changes_requested') {
      const d = C.buildDoc(prev.id, prev.version + 1, name, placedBy, lines as C.Line[], C.docOf(prev)), t = JSON.stringify(d)
      // The old review token stops working, so the old cart can't be approved.
      const c = C.db.prepare("UPDATE orders SET status='pending', version=?, doc=?, hash=?, token=?, at=?, ua=? WHERE id=? AND status='changes_requested' AND version=?").run(d.version, t, C.sha(t).toString('hex'), C.rnd(), now, ua, prev.id, prev.version)
      if (Number(c.changes) !== 1) throw new Http(409, 'This order changed. Start again.')
      C.log(prev.id, agent, `Sent a corrected cart (v${d.version}): ${d.changes.join('; ') || 'no changes'}`)
      N.orderPaused(prev.id, ORIGIN)
      s.cart = []; s.editing = null; save(s); return go(r, `/orders/${prev.id}?k=${prev.k}`)
    }
    if (Number((C.db.prepare("SELECT count(*) c FROM orders WHERE status='pending'").get() as any).c) >= 50) throw new Http(429, 'Too many orders are waiting. Try again later.')
    let id = ''; do id = 'RDG-' + (100000 + Math.floor(Math.random() * 899999)); while (C.orderBy('id', id))
    const d = C.buildDoc(id, 1, name, placedBy, lines as C.Line[], null), t = JSON.stringify(d), k = C.rnd(12)
    C.db.prepare("INSERT INTO orders(id,k,token,status,version,doc,hash,ua,created,at) VALUES(?,?,?,'pending',1,?,?,?,?,?)").run(id, k, C.rnd(), t, C.sha(t).toString('hex'), ua, now, now)
    C.log(id, agent, `Checked out: ${d.lines.map(l => `${l.qty} × ${l.item}, ${l.colour}, ${C.sizeText(l)}`).join('; ')} for ${C.money(d.total)}`)
    C.log(id, 'Ridgeline', 'Paused the order before payment'); C.log(id, 'Receipt', 'Asked the shopper to review the final cart'); N.orderPaused(id, ORIGIN)
    s.cart = []; s.editing = null; save(s); return go(r, `/orders/${id}?k=${k}`)
  }
  if ((x = path.match(/^\/orders\/(RDG-\d{6})(\/edit)?$/))) {
    let o = C.orderBy('id', x[1])
    if (!o || !same(o.k, url.searchParams.get('k') ?? '')) throw new Http(404, 'Order not found')
    if (x[2]) { if (m !== 'POST') throw new Http(405, 'Use the button'); if (o.status !== 'changes_requested') return go(r, `/orders/${o.id}?k=${o.k}`); s.cart = C.docOf(o).lines; s.editing = o.id; save(s); return go(r, '/cart') }
    const wait = url.searchParams.get('wait') === '1'
    if (wait && waiting < 100) {
      // Hold the page until the shopper answers, at most 20 seconds so proxies and browsers don't time out.
      waiting++
      try { for (let i = 0; i < 40 && o?.status === 'pending' && !r.destroyed; i++) { await new Promise(f => setTimeout(f, 500)); o = C.orderBy('id', x[1]) } } finally { waiting-- }
      if (!o || r.destroyed) return
    }
    return html(r, V.order(n, o, wait))
  }
  throw new Http(404, 'Page not found')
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
  if (path === '/api/phone/state') return send(r, { passkey: hasKey(q), waiting: C.allOrders().filter(o => o.status === 'pending').map(o => ({ token: o.token, by: C.docOf(o).placedBy.name, total: C.docOf(o).total, id: o.id, version: o.version })) })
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
    if (x[2] === 'flag') { const t = String(b.text ?? '').trim().slice(0, 300); if (!t) throw new Http(400, 'Say what is wrong.'); if (!C.move(o, 'changes_requested', { note: t, flagged: true })) throw new Http(409, 'This order changed.'); C.log(o.id, 'Shopper', `Flagged cart v${o.version}: “${t}”`); return send(r, { ok: true }) }
    if (x[2] === 'decline') { if (!C.move(o, 'declined')) throw new Http(409, 'This order changed.'); C.log(o.id, 'Shopper', `Declined cart v${o.version}. Nothing was charged`); return send(r, { ok: true }) }
    if (x[2] === 'options') return send(r, await generateAuthenticationOptions({ rpID: RP, challenge: new Uint8Array(Buffer.from(o.hash, 'hex')), userVerification: 'required', allowCredentials: keys().map(k => ({ id: k.id, transports: ['internal'] })) }))
    const ticked: string[] = Array.isArray(b.ticked) ? b.ticked.map(String) : []
    if (!C.tickKeys(d).every(k => ticked.includes(k))) throw new Http(400, 'Confirm every line first.')
    let a: C.Approval
    if (b.simulated === true) a = { simulated: true, method: 'Passcode (simulated)', at: Date.now(), ticked: C.tickKeys(d) }
    else { const k = await checkSig(o, b.response); if (!k) throw new Http(400, 'The device signature did not match this cart.'); a = { simulated: false, method: 'Device passkey (Face ID / Touch ID)', at: Date.now(), ticked: C.tickKeys(d), response: b.response, credentialId: k.id } }
    if (!C.move(o, 'approved', { approval: JSON.stringify(a) })) throw new Http(409, 'This order changed. Nothing was approved.')
    C.log(o.id, 'Shopper', `Approved ${C.money(d.total)} (cart v${o.version}): ${a.method}`); C.log(o.id, 'Receipt', `Saved record rcpt_${o.hash.slice(0, 12)} with order ${o.id}`); C.log(o.id, 'Ridgeline', 'Released the order. Demo store: no payment taken, nothing ships')
    return send(r, { ok: true })
  }
  throw new Http(404, 'Page not found')
}

async function admin(q: IncomingMessage, r: ServerResponse, path: string) {
  if (path === '/admin/login' && q.method === 'POST') { if (!same((await form(q)).key ?? '', ADMIN)) return html(r, V.login('That key is not right.'), 401); addCookie(r, 'adm', C.sha('adm' + ADMIN).toString('base64url')); return go(r, '/admin') }
  if (!isAdmin(q)) return html(r, V.login(), 401)
  if (path === '/admin') return html(r, V.admin(C.allOrders()))
  if (path === '/admin/pair') { const link = `${ORIGIN}/pair/${phoneKey()}`; return html(r, V.pair(link, await QR.toString(link, { type: 'svg', margin: 1 }), keys().length, N.number(), N.lastStatus())) }
  if (path === '/admin/number' && q.method === 'POST') {
    const v = (await form(q)).number ?? '', n = v.trim() ? N.clean(v) : ''
    if (n === null) throw new Http(400, 'That phone number does not look right. Include the country code, like +1.')
    if (n !== N.number()) { C.setSetting('shopper', n); C.setSetting('phone', C.rnd()); C.setSetting('textstatus', '') }
    return go(r, '/admin/pair')
  }
  if (path === '/admin/number/test' && q.method === 'POST') { await N.test(); return go(r, '/admin/pair') }
  if (path === '/admin/unpair' && q.method === 'POST') { C.setSetting('phone', C.rnd()); return go(r, '/admin/pair') }
  const x = path.match(/^\/admin\/orders\/(RDG-\d{6})(\.json)?$/), o = x && C.orderBy('id', x[1])
  if (x && o) {
    const a = o.approval ? JSON.parse(o.approval) as C.Approval : null
    const hashOk = C.sha(o.doc).toString('hex') === o.hash, sigOk = a && !a.simulated ? !!(await checkSig(o, a.response)) : null
    if (x[2]) { r.setHeader('Content-Disposition', `attachment; filename="${o.id}.json"`); return send(r, { demo: true, record: 'rcpt_' + o.hash.slice(0, 12), status: o.status, cart_exact_text: o.doc, cart: C.docOf(o), cart_sha256: o.hash, fingerprint_matches: hashOk, approval: a, signature_valid: sigOk, public_key_cose_b64url: a?.credentialId ? keys().find(k => k.id === a.credentialId)?.pub : null, agent_user_agent: o.ua, events: C.events(o.id).map(e => ({ ...e, t: new Date(e.t).toISOString() })) }) }
    return html(r, V.evidence(o, a, hashOk, sigOk))
  }
  throw new Http(404, 'Page not found')
}

const FILES: Record<string, [string, string]> = {
  '/mark.svg': ['public/mark.svg', 'image/svg+xml'], '/base.css': ['src/styles.css', 'text/css'], '/live.css': ['live/live.css', 'text/css'], '/review.js': ['live/review.js', 'text/javascript'],
  '/webauthn.js': ['node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js', 'text/javascript'],
  ...Object.fromEntries(['hero', ...C.PRODUCTS.map(p => p.img)].map(i => [`/img/${i}.jpg`, [`public/img/${i}.jpg`, 'image/jpeg']])),
}
function file(r: ServerResponse, path: string) {
  const f = FILES[path] ?? (/^\/f\/(outfit|inter|barlow-condensed|jetbrains-mono)\/(\d+\.css|files\/[\w-]+\.woff2?)$/.test(path) ? ['node_modules/@fontsource/' + path.slice(3), path.endsWith('css') ? 'text/css' : 'font/woff2'] as const : null)
  if (!f) return false
  r.writeHead(200, { 'Content-Type': f[1], 'Cache-Control': 'max-age=300' }); r.end(readFileSync(f[0])); return true
}

createServer(async (q, r) => {
  r.setHeader('X-Robots-Tag', 'noindex, nofollow'); r.setHeader('X-Content-Type-Options', 'nosniff'); r.setHeader('X-Frame-Options', 'DENY'); r.setHeader('Referrer-Policy', 'same-origin'); r.setHeader('Cache-Control', 'no-store')
  r.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'; base-uri 'none'")
  try {
    const url = new URL(q.url ?? '/', 'http://x'), path = url.pathname
    if (q.method === 'GET' && file(r, path)) return
    if (q.method === 'POST') { limit(); const o = q.headers.origin; if (o && o !== ORIGIN) throw new Http(403, 'Wrong origin') }
    if (path.startsWith('/admin')) return await admin(q, r, path)
    if (/^\/(phone|pair|review|api|r)(\/|$)/.test(path)) return await phone(q, r, path)
    return await store(q, r, path, url)
  } catch (e) {
    const h = e instanceof Http ? e : new Http(500, 'Something went wrong.')
    if (!(e instanceof Http)) console.error(e)
    if (r.headersSent) return r.end()
    if ((q.url ?? '').startsWith('/api')) return send(r, { error: h.message }, h.status)
    html(r, V.error(h.message), h.status)
  }
}).listen(PORT, process.env.HOST ?? '127.0.0.1', () => console.log(`Live store  ${ORIGIN}\nConsole     ${ORIGIN}/admin   (key: ${process.env.ADMIN_KEY ? 'from ADMIN_KEY' : ADMIN})`))
