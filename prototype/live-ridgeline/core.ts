// Data, rules and persistence for the live store. Prices and options always come from here, never from the request.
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
CREATE TABLE IF NOT EXISTS passkeys(id TEXT PRIMARY KEY, pub TEXT NOT NULL, counter INTEGER NOT NULL, transports TEXT, at INTEGER NOT NULL);`)

export const rnd = (n = 24) => randomBytes(n).toString('base64url')
export const sha = (s: string) => createHash('sha256').update(s).digest()
export function setting(k: string, make: () => string) {
  const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k) as { v: string } | undefined
  if (r) return r.v
  const v = make(); db.prepare('INSERT INTO settings VALUES(?,?)').run(k, v); return v
}
export function setSetting(k: string, v: string) { db.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, v) }
export const money = (n: number) => '$' + n.toFixed(2)

export interface Product { id: string; img: string; brand: string; name: string; colours: string[]; price: number; blurb: string; widths: string[] }
export const PRODUCTS: Product[] = [
  { id: 'merrell-moab-3', img: 'moab3', brand: 'Merrell', name: 'Moab 3', colours: ['Walnut', 'Granite', 'Olive', 'Black'], price: 119.95, widths: ['Regular', 'Wide (2E)'], blurb: 'Hiking shoe with a grippy Vibram sole, protective toe cap and out-of-the-box comfort for long days on rocky trail.' },
  { id: 'new-balance-530', img: 'nb530', brand: 'New Balance', name: '530', colours: ['White / Navy', 'Silver', 'Black'], price: 99.99, widths: ['Regular'], blurb: 'Running shoe with breathable mesh and soft cushioning for easy miles and town days.' },
  { id: 'on-cushioned-runner', img: 'on-cloud', brand: 'On', name: 'Cushioned road runner', colours: ['Ivory / Black', 'Rock', 'Moss'], price: 159.99, widths: ['Regular'], blurb: 'Springy cushioning with a secure heel for roads and smooth trail.' },
  { id: 'keen-mid-hiker', img: 'keen', brand: 'Keen', name: 'Mid trail boot', colours: ['Bison / Gum', 'Grey'], price: 149.95, widths: ['Regular', 'Wide (2E)'], blurb: 'Hiking boot with ankle-high support and a roomy toe box for loaded hikes.' },
]
export const MENS = ['8', '8.5', '9', '9.5', '10', '10.5', '11', '12'], WOMENS = ['6', '7', '8', '9', '10', '11', '12']
export interface Line { sku: string; item: string; colour: string; fit: string; size: string; width: string; qty: number; price: number }
export interface Doc { merchant: string; order: string; version: number; nonce: string; customer: string; placedBy: { kind: 'agent' | 'person'; name: string; verified: false }; lines: Line[]; subtotal: number; tax: number; total: number; currency: 'USD'; delivery: string; terms: string; changes: string[] }
export interface Approval { simulated: boolean; method: string; at: number; ticked: string[]; response?: any; credentialId?: string }
export interface Order { id: string; k: string; token: string; status: 'pending' | 'changes_requested' | 'approved' | 'declined' | 'expired'; version: number; doc: string; hash: string; ua: string; note: string | null; flagged: number; created: number; at: number; approval: string | null }

/** Returns a clean line, or a message saying what is wrong. */
export function makeLine(b: Record<string, string>): Line | string {
  const p = PRODUCTS.find(x => x.id === b.sku)
  if (!p) return 'Unknown product.'
  if (!p.colours.includes(b.colour)) return 'Choose a colour.'
  if (b.fit !== "Men's" && b.fit !== "Women's") return 'Choose a fit.'
  if (!(b.fit === "Men's" ? MENS : WOMENS).includes(b.size)) return `US ${b.size || '(none)'} isn't available in ${b.fit}. Choose another size.`
  if (!p.widths.includes(b.width)) return 'Choose a width.'
  const qty = Number(b.qty ?? 1)
  if (!Number.isInteger(qty) || qty < 1 || qty > 5) return 'Quantity must be 1 to 5.'
  return { sku: p.id, item: `${p.brand} ${p.name}`, colour: b.colour, fit: b.fit, size: b.size, width: b.width, qty, price: p.price }
}
export const sizeText = (l: Line) => `${l.fit} US ${l.size}${l.width === 'Regular' ? '' : ' · ' + l.width}`
export const tickKeys = (d: Doc) => d.lines.flatMap((_, i) => ['colour', 'size', 'qty', 'price'].map(k => `${i}.${k}`))
const desc = (l: Line) => `${l.qty} × ${l.item}, ${l.colour}, ${sizeText(l)}, ${money(l.price)}`
function diff(a: Doc | null, lines: Line[]) {
  if (!a) return []
  const before = a.lines.map(desc), after = lines.map(desc)
  return [...before.filter(x => !after.includes(x)).map(x => 'Removed: ' + x), ...after.filter(x => !before.includes(x)).map(x => 'Added: ' + x)]
}
export function buildDoc(order: string, version: number, customer: string, placedBy: Doc['placedBy'], lines: Line[], prev: Doc | null): Doc {
  const cents = lines.reduce((s, l) => s + Math.round(l.price * 100) * l.qty, 0), tax = Math.round(cents * 0.0875)
  const delivery = new Date(Date.now() + 8 * 864e5).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' })
  return { merchant: 'Ridgeline Outfitters', order, version, nonce: rnd(16), customer, placedBy, lines, subtotal: cents / 100, tax: tax / 100, total: (cents + tax) / 100, currency: 'USD', delivery: `${delivery}, free`, terms: 'Free 30-day returns', changes: diff(prev, lines) }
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
export const docOf = (o: Order) => JSON.parse(o.doc) as Doc
/** Every status change is guarded by the status and cart version it expects, so a stale or repeated request does nothing. */
export const move = (o: Order, to: Order['status'], extra: { note?: string; approval?: string; flagged?: boolean } = {}) =>
  Number(db.prepare("UPDATE orders SET status=?, note=COALESCE(?,note), approval=COALESCE(?,approval), flagged=flagged+? WHERE id=? AND status='pending' AND version=? AND hash=? AND at>=?").run(to, extra.note ?? null, extra.approval ?? null, extra.flagged ? 1 : 0, o.id, o.version, o.hash, Date.now() - HOLD).changes) === 1
