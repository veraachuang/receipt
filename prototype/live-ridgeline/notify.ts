// Texts the shopper through this Mac's Messages app. The number comes from the merchant console, never from checkout.
import { execFile } from 'node:child_process'
import { appendFileSync } from 'node:fs'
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
export function text(to: string, msg: string): Promise<string | null> {
  // TEXT_FILE is for tests: messages go to that file and nothing is sent.
  if (process.env.TEXT_FILE) { appendFileSync(process.env.TEXT_FILE, JSON.stringify({ to, msg }) + '\n'); return Promise.resolve(null) }
  return new Promise(f => execFile('osascript', ['-e', SCRIPT, to, msg], { timeout: 90_000 }, (e, _o, err) => f(e ? (err || e.message).trim().slice(0, 200) : null)))
}
const status = (s: string) => C.setSetting('textstatus', `${new Date().toLocaleTimeString('en-US')}: ${s}`)
export async function test() {
  const n = number(); if (!n) return
  const e = await text(n, 'Receipt demo: this is a test text. Nothing to approve.')
  status(e ? `Test text failed. ${e}` : 'Test text handed to Messages.')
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
  void text(to, `Ridgeline (demo store): ${by} ${o.version > 1 ? 'sent a corrected cart' : 'wants to buy'}: ${items}, ${C.money(d.total)}. Check it before it goes through: ${origin}/r/${t}`).then(e => {
    status(e ? `Text failed. ${e}` : `Text for ${id} handed to Messages.`)
    C.log(id, 'Receipt', e ? 'The review text could not be sent' : `Review link for cart v${o.version} handed to Messages for the number ending ${to.slice(-4)}`)
  }).catch(console.error)
}
/** The order a link is for, if that exact cart is still waiting. */
export function linked(t: string) {
  const l = C.db.prepare('SELECT * FROM links WHERE h=?').get(hash(t)) as { ord: string; version: number; used: number } | undefined
  const o = l && C.orderBy('id', l.ord)
  return l && o && o.status === 'pending' && o.version === l.version ? { o, used: !!l.used } : null
}
export const claim = (t: string) => Number(C.db.prepare('UPDATE links SET used=1 WHERE h=? AND used=0').run(hash(t)).changes) === 1
