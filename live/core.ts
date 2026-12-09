// Data, rules and persistence for the live store. Carts come from the merchant's server, never from the agent's browser.
import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'

const dir = process.env.DATA_DIR ?? 'data'
mkdirSync(dir, { recursive: true })
export const db = new DatabaseSync(`${dir}/live.db`)
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(sid TEXT PRIMARY KEY, cart TEXT NOT NULL, editing TEXT, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, k TEXT NOT NULL, token TEXT UNIQUE NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL, doc TEXT NOT NULL, hash TEXT NOT NULL, ua TEXT, note TEXT, flagged INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, at INTEGER NOT NULL, approval TEXT);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, ord TEXT NOT NULL, t INTEGER NOT NULL, who TEXT NOT NULL, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS releases(ord TEXT PRIMARY KEY, problem TEXT);
CREATE TABLE IF NOT EXISTS passkeys(id TEXT PRIMARY KEY, pub TEXT NOT NULL, counter INTEGER NOT NULL, transports TEXT, at INTEGER NOT NULL);`)

/** The store Receipt sits in front of. Set by the start script: Thessel (furniture, GBP) or Calame (jewelry, USD). */
export const MERCHANT = process.env.MERCHANT ?? 'Thessel'
export const CURRENCY = process.env.CURRENCY ?? (MERCHANT === 'Thessel' ? 'GBP' : 'USD')
/** Order numbers each store uses: TH123456 (Thessel), CL-123456 (Calame). */
export const ORDER_ID = /^(?:TH\d{4,9}|CL-\d{6}|SH-\d{1,9})$/
/** Shopify orders (SH-) come from the Receipt Shopify app, not the store behind the proxy. */
export const isShopify = (id: string) => id.startsWith('SH-')
export const rnd = (n = 24) => randomBytes(n).toString('base64url')
export const sha = (s: string) => createHash('sha256').update(s).digest()
export function setting(k: string, make: () => string) {
  const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k) as { v: string } | undefined
  if (r) return r.v
  const v = make(); db.prepare('INSERT INTO settings VALUES(?,?)').run(k, v); return v
}
export function setSetting(k: string, v: string) { db.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, v) }
export const money = (n: number, cur = CURRENCY) => `${n < 0 ? '−' : ''}${cur === 'GBP' ? '£' : '$'}${Math.abs(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export interface Line { sku: string; item: string; options: [string, string][]; image?: string; qty: number; price: number }
export interface PlacedBy { kind: 'agent' | 'person'; name: string; verified: false }
export interface Doc { merchant: string; order: string; version: number; nonce: string; customer: string; placedBy: PlacedBy; lines: Line[]; subtotal: number; charges: [string, number][]; total: number; currency: string; delivery: string; address: string; terms: string; payment: string; changes: string[] }
export interface Approval { simulated: boolean; method: string; at: number; ticked: string[]; response?: any; credentialId?: string }
export interface Order { id: string; k: string; token: string; status: 'pending' | 'changes_requested' | 'approved' | 'declined' | 'expired'; version: number; doc: string; hash: string; ua: string; note: string | null; flagged: number; created: number; at: number; approval: string | null }

export const optText = (l: Line) => l.options.map(o => o[1]).join(', ')
export const tickKeys = (d: Doc) => [...d.lines.flatMap((l, i) => [...l.options.map((_, j) => `${i}.o${j}`), `${i}.qty`, `${i}.price`]), 'delivery', ...(d.address ? ['address'] : []), ...d.charges.map((_, i) => `fee${i}`)]
const desc = (l: Line, c: string) => `${l.qty} × ${l.item}${l.options.length ? ', ' + optText(l) : ''}, ${money(l.price, c)}`
function diff(a: Doc | null, b: Doc) {
  if (!a) return []
  // Lines that are identical in both carts are left out. A changed line is matched to
  // its counterpart (same SKU, else same item) and only what changed on it is named.
  const gone = a.lines.filter(l => !b.lines.some(m => desc(m, b.currency) === desc(l, a.currency)))
  const fresh = b.lines.filter(l => !a.lines.some(m => desc(m, a.currency) === desc(l, b.currency)))
  const out: string[] = [], added: Line[] = []
  for (const l of fresh) {
    const i = gone.findIndex(g => g.sku === l.sku), j = i >= 0 ? i : gone.findIndex(g => g.item === l.item)
    if (j < 0) { added.push(l); continue }
    const o = gone.splice(j, 1)[0], what: string[] = []
    const keys = [...new Set([...o.options.map(x => x[0]), ...l.options.map(x => x[0])])]
    for (const k of keys) {
      const was = o.options.find(x => x[0] === k)?.[1], now = l.options.find(x => x[0] === k)?.[1]
      if (was !== now) what.push(`${k}: ${was ?? 'none'} → ${now ?? 'none'}`)
    }
    if (o.qty !== l.qty) what.push(`Quantity: ${o.qty} → ${l.qty}`)
    if (o.price !== l.price) what.push(`Price: ${money(o.price, a.currency)} → ${money(l.price, b.currency)}`)
    out.push(`${l.item}: ${what.join('; ') || 'details changed'}`)
  }
  out.push(...gone.map(l => 'Removed: ' + desc(l, a.currency)), ...added.map(l => 'Added: ' + desc(l, b.currency)))
  const fee = (d: Doc) => d.charges.map(([n, v]) => `${n} ${money(v, d.currency)}`).join(', ')
  if (a.delivery !== b.delivery) out.push('Delivery: ' + b.delivery)
  if (a.address !== b.address) out.push('Address: ' + b.address)
  if (fee(a) !== fee(b)) out.push('Charges: ' + fee(b))
  if (a.total !== b.total) out.push(`Total: ${money(a.total, a.currency)} → ${money(b.total, b.currency)}`)
  return out
}
/** Builds the exact cart the shopper will sign. Amounts arrive in pence and must add up. Returns a message if they don't. */
export function buildDoc(order: string, version: number, customer: string, by: { kind: string; name: string }, c: any, prev: Doc | null, merchant = MERCHANT): Doc | string {
  const str = (v: unknown, n = 300) => String(v ?? '').slice(0, n), int = Number.isSafeInteger
  if (!Array.isArray(c?.lines) || !c.lines.length || c.lines.length > 50 || !Array.isArray(c.charges)) return 'The cart is empty.'
  for (const l of c.lines) if (!int(l.price) || l.price < 0 || !int(l.qty) || l.qty < 1 || !Array.isArray(l.options)) return 'A line in the cart is not valid.'
  if (!c.charges.every((x: any) => int(x?.[1]))) return 'A charge is not valid.'
  const sub = c.lines.reduce((s: number, l: any) => s + l.price * l.qty, 0), total = c.charges.reduce((s: number, x: any) => s + x[1], sub)
  if (sub !== c.subtotal || total !== c.total) return 'The total does not match the cart.'
  const d: Doc = {
    merchant: str(merchant, 60) || MERCHANT, order, version, nonce: rnd(16), customer, placedBy: { kind: by.kind === 'agent' ? 'agent' : 'person', name: str(by.name, 40), verified: false },
    lines: c.lines.map((l: any) => ({ sku: str(l.sku, 80), item: str(l.item, 120), options: l.options.map((o: any) => [str(o[0], 40), str(o[1], 80)]), image: /^\/[\w][\w./-]*$|^https:\/\/cdn\.shopify\.com\/[\w./%?=&-]+$/.test(l.image) ? l.image : undefined, qty: l.qty, price: l.price / 100 })),
    subtotal: sub / 100, charges: c.charges.map((x: any) => [str(x[0], 60), x[1] / 100]), total: total / 100, currency: CURRENCY, delivery: str(c.delivery), address: str(c.address), terms: str(c.terms), payment: str(c.payment, 60), changes: [] }
  d.changes = diff(prev, d)
  return d
}
export const log = (ord: string, who: string, text: string) => { db.prepare('INSERT INTO events(ord,t,who,text) VALUES(?,?,?,?)').run(ord, Date.now(), who, text) }
export const events = (ord: string) => db.prepare('SELECT t,who,text FROM events WHERE ord=? ORDER BY id').all(ord) as { t: number; who: string; text: string }[]
export const HOLD = 30 * 60_000
export function expire() {
  const r = db.prepare("SELECT id FROM orders WHERE status='pending' AND at<?").all(Date.now() - HOLD) as { id: string }[]
  for (const o of r) if (db.prepare("UPDATE orders SET status='expired' WHERE id=? AND status='pending'").run(o.id).changes) log(o.id, 'Receipt', 'No answer in 30 minutes, so the order expired')
}
export const orderBy = (col: 'id' | 'token', v: string) => { expire(); return db.prepare(`SELECT * FROM orders WHERE ${col}=?`).get(v) as unknown as Order | undefined }
export const allOrders = () => { expire(); return db.prepare('SELECT * FROM orders ORDER BY created DESC LIMIT 200').all() as unknown as Order[] }
export function docOf(o: Order): Doc {
  const d = JSON.parse(o.doc)
  // Records from the earlier shoe store keep their original text; this only shapes them for display.
  return d.charges ? d : { ...d, charges: [['Tax', d.tax]], address: '', payment: '', lines: d.lines.map((l: any) => ({ ...l, options: [['Colour', l.colour], ['Size', `${l.fit} US ${l.size}${l.width === 'Regular' ? '' : ' · ' + l.width}`]] })) }
}
const REL = db.prepare('INSERT INTO releases VALUES(?,?) ON CONFLICT(ord) DO UPDATE SET problem=excluded.problem')
export const setProblem = (id: string, p: string | null) => { REL.run(id, p) }
export const problem = (id: string) => (db.prepare('SELECT problem FROM releases WHERE ord=?').get(id) as { problem: string | null } | undefined)?.problem ?? null
/** Every status change is guarded by the status and cart version it expects, so a stale or repeated request does nothing. */
export const move = (o: Order, to: Order['status'], extra: { note?: string; approval?: string; flagged?: boolean } = {}) =>
  Number(db.prepare("UPDATE orders SET status=?, note=COALESCE(?,note), approval=COALESCE(?,approval), flagged=flagged+? WHERE id=? AND status='pending' AND version=? AND hash=? AND at>=?").run(to, extra.note ?? null, extra.approval ?? null, extra.flagged ? 1 : 0, o.id, o.version, o.hash, Date.now() - HOLD).changes) === 1
