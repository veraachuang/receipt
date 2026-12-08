// Texts the shopper with Sendblue or Twilio if .env has their settings (Sendblue first), otherwise through this Mac's Messages app. The number comes from the merchant console, never from checkout.
import { execFile } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import * as C from './core.ts'

C.db.exec('CREATE TABLE IF NOT EXISTS links(h TEXT PRIMARY KEY, ord TEXT NOT NULL, version INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0)')
const hash = (t: string) => C.sha('link' + t).toString('hex')
export const number = () => C.setting('shopper', () => '')
export const lastStatus = () => C.setting('textstatus', () => '')

/** US numbers may be typed without a country code. Returns +digits, or null. */
export function clean(s: string) {
  const d = s.replace(/[\s().-]/g, '')
  if (/^\+[1-9]\d{7,14}$/.test(d)) return d
  return /^1?[2-9]\d{9}$/.test(d) ? '+1' + d.slice(-10) : null
}

// Arguments are passed to AppleScript as data, so message text can't become script.
const SCRIPT = `on run {num, msg}
with timeout of 20 seconds
tell application "Messages"
set acct to first account whose service type is iMessage and enabled is true
send msg to participant num of acct
end tell
end timeout
end run`
const NAMES = ['ACCOUNT_SID', 'API_KEY_SID', 'API_KEY_SECRET', 'MESSAGING_SERVICE_SID', 'FROM'] as const
/** Read for every text, so edits to .env need no restart. Null means that service isn't set up. */
function settings<T extends string>(prefix: string, names: readonly T[]) {
  let f: Record<string, string | undefined> = {}
  try { f = parseEnv(readFileSync(process.env.TEXT_ENV_FILE ?? new URL('../.env', import.meta.url), 'utf8')) } catch { /* no file */ }
  const c = Object.fromEntries(names.map(n => [n, (f[prefix + n] ?? '').trim()])) as Record<T, string>
  return names.some(n => c[n]) ? c : null
}
const twilio = () => settings('TWILIO_', NAMES), sendblue = () => settings('SENDBLUE_', ['API_KEY_ID', 'API_SECRET_KEY', 'FROM'] as const)
export const via = () => process.env.TEXT_FILE ? 'a test file' : sendblue() ? 'Sendblue' : twilio() ? 'Twilio' : 'Messages'

interface Sent { error: string | null; note: string }
const HINT: Record<string, string> = { 30034: 'The number is not registered for US texting (A2P 10DLC) yet.', 30032: 'The toll-free number is not verified yet.', 30007: 'The carrier filtered it.', 21608: 'A trial account can only text verified numbers.', 21610: 'This phone replied STOP. Text START to undo it.', 20003: 'The Account SID or API key is wrong.' }
const why = (code: unknown, msg: unknown) => `${HINT[String(code)] ?? String(msg ?? 'Unknown reason.')}${code ? ` (Twilio ${code})` : ''}`.slice(0, 220)
async function sendTwilio(c: NonNullable<ReturnType<typeof twilio>>, to: string, msg: string): Promise<Sent> {
  const fail = (error: string): Sent => ({ error, note: '' })
  if (!/^AC\w{32}$/.test(c.ACCOUNT_SID) || !/^SK\w{32}$/.test(c.API_KEY_SID) || !c.API_KEY_SECRET) return fail('Twilio settings in .env are incomplete: check the Account SID (AC…), API key SID (SK…) and secret.')
  if (!/^MG\w{32}$/.test(c.MESSAGING_SERVICE_SID) && !/^\+\d{8,15}$/.test(c.FROM)) return fail('Add a Messaging Service SID (MG…) or a Twilio number to .env.')
  const base = `${process.env.TWILIO_API ?? 'https://api.twilio.com'}/2010-04-01/Accounts/${c.ACCOUNT_SID}/Messages`, headers = { Authorization: 'Basic ' + Buffer.from(`${c.API_KEY_SID}:${c.API_KEY_SECRET}`).toString('base64') }
  try {
    const body = new URLSearchParams({ To: to, Body: msg, ...(c.MESSAGING_SERVICE_SID ? { MessagingServiceSid: c.MESSAGING_SERVICE_SID } : { From: c.FROM }) })
    const res = await fetch(base + '.json', { method: 'POST', headers, body, signal: AbortSignal.timeout(15_000) }), m = await res.json() as any
    if (!res.ok) return fail(why(m.code, m.message))
    // Twilio accepting a text doesn't mean it arrived, so watch it for a short while.
    for (let i = 0, s = m; i < 8; i++) {
      await new Promise(f => setTimeout(f, 2000))
      try { const r = await fetch(`${base}/${m.sid}.json`, { headers, signal: AbortSignal.timeout(8_000) }); if (r.ok) s = await r.json() } catch { continue }
      if (s.status === 'delivered') return { error: null, note: 'delivered by Twilio' }
      if (s.status === 'failed' || s.status === 'undelivered') return fail(why(s.error_code, s.error_message))
    }
    return { error: null, note: 'accepted by Twilio, delivery not confirmed' }
  } catch { return fail('Twilio did not respond. The text may or may not have been sent.') }
}
async function sendSendblue(c: NonNullable<ReturnType<typeof sendblue>>, to: string, msg: string): Promise<Sent> {
  const fail = (error: string): Sent => ({ error, note: '' }), from = clean(c.FROM)
  if (!c.API_KEY_ID || !c.API_SECRET_KEY || !from) return fail('Sendblue settings in .env are incomplete: add the key ID, secret key and Sendblue number.')
  const base = process.env.SENDBLUE_API ?? 'https://api.sendblue.com', headers = { 'sb-api-key-id': c.API_KEY_ID, 'sb-api-secret-key': c.API_SECRET_KEY, 'Content-Type': 'application/json' }
  const why = (m: any, http?: number) => {
    const k = String(m?.error_key ?? '')
    if (k.startsWith('PRE_REPLY')) return `The shopper must text ${from} once from their phone first. (${k})`
    if (http === 401 || http === 403) return 'Sendblue refused the request. Check the keys, and that the shopper has been added as a contact and has texted the number.'
    return `Sendblue: ${m?.error_reason || m?.error_message || m?.message || 'unknown reason'}`.slice(0, 220)
  }
  const bad = (m: any) => ['ERROR', 'DECLINED', 'FAILED'].includes(String(m?.status).toUpperCase())
  try {
    const res = await fetch(base + '/api/send-message', { method: 'POST', headers, body: JSON.stringify({ number: to, from_number: from, content: msg }), signal: AbortSignal.timeout(15_000) })
    const m = await res.json().catch(() => ({})) as any
    if (!res.ok || bad(m)) return fail(why(m, res.status))
    let st = String(m.status ?? '').toUpperCase()
    // Sendblue can fail a text well after accepting it (e.g. 5505, preparation expired), so watch for a minute.
    for (let i = 0; m.message_handle && i < 30 && st !== 'DELIVERED'; i++) {
      await new Promise(f => setTimeout(f, 2000))
      try {
        const g = await fetch(`${base}/api/v2/messages/${encodeURIComponent(m.message_handle)}`, { headers, signal: AbortSignal.timeout(8_000) }); if (!g.ok) continue
        const j = await g.json() as any, x = [j.data ?? j].flat()[0]
        if (bad(x)) return fail(why(x) + (x?.error_code ? ` (Sendblue ${x.error_code})` : ''))
        st = String(x.status ?? '').toUpperCase()
      } catch { continue }
    }
    return { error: null, note: st === 'DELIVERED' ? 'delivered by Sendblue' : `${st === 'SENT' ? 'sent' : 'accepted'} by Sendblue, delivery not confirmed` }
  } catch { return fail('Sendblue did not respond. The text may or may not have been sent.') }
}
export async function text(to: string, msg: string): Promise<Sent> {
  // TEXT_FILE is for tests: messages go to that file and nothing is sent.
  if (process.env.TEXT_FILE) { appendFileSync(process.env.TEXT_FILE, JSON.stringify({ to, msg }) + '\n'); return { error: null, note: 'handed to Messages' } }
  const b = sendblue(), c = twilio()
  // No silent switch to another sender if one fails: the sender would be a surprise.
  if (b) return sendSendblue(b, to, msg)
  if (c) return sendTwilio(c, to, msg)
  return new Promise(f => execFile('osascript', ['-e', SCRIPT, to, msg], { timeout: 90_000 }, (e, _o, err) => f({ error: e ? (err || e.message).trim().slice(0, 200) : null, note: 'handed to Messages' })))
}
const status = (s: string) => C.setSetting('textstatus', `${new Date().toLocaleTimeString('en-US')}: ${s}`)
export async function test() {
  const n = number(); if (!n) return
  const { error: e, note } = await text(n, 'Receipt demo: this is a test text. Nothing to approve.')
  status(e ? `Test text failed. ${e}` : `Test text ${note}.`)
}

let sent: number[] = []
/** Called after an order pauses. Never throws, and never makes the agent's page wait. */
export function orderPaused(id: string, origin: string) {
  const o = C.orderBy('id', id), to = number()
  if (!o || !to) return
  sent = sent.filter(t => t > Date.now() - 600_000)
  if (sent.length >= 10) { status('Skipped: more than 10 texts in 10 minutes.'); C.log(id, 'Receipt', 'Text not sent: too many in 10 minutes'); return }
  sent.push(Date.now())
  const t = C.rnd(18), d = C.docOf(o)
  C.db.prepare('INSERT INTO links(h,ord,version) VALUES(?,?,?)').run(hash(t), id, o.version)
  // The agent typed its own name, so keep only plain characters: no links or line breaks in the shopper's text.
  const by = d.placedBy.name.replace(/[^\p{L}\p{N} '-]/gu, '').slice(0, 24).trim() || 'Someone'
  const items = d.lines.length > 1 ? `${d.lines.length} items` : d.lines[0].item
  void text(to, `${C.MERCHANT} (demo store): ${by} ${o.version > 1 ? 'sent a corrected cart' : 'wants to buy'}: ${items}, ${C.money(d.total)}. Check it before it goes through: ${origin}/r/${t}`).then(({ error: e, note }) => {
    status(e ? `Text failed. ${e}` : `Text for ${id} ${note}.`)
    C.log(id, 'Receipt', e ? 'The review text could not be sent' : `Review link for cart v${o.version} ${note} for the number ending ${to.slice(-4)}`)
  }).catch(console.error)
}
/** The order a link is for, if that exact cart is still waiting. */
export function linked(t: string) {
  const l = C.db.prepare('SELECT * FROM links WHERE h=?').get(hash(t)) as { ord: string; version: number; used: number } | undefined
  const o = l && C.orderBy('id', l.ord)
  return l && o && o.status === 'pending' && o.version === l.version ? { o, used: !!l.used } : null
}
export const claim = (t: string) => Number(C.db.prepare('UPDATE links SET used=1 WHERE h=? AND used=0').run(hash(t)).changes) === 1
