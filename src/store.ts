import { useSyncExternalStore } from 'react'

export const PRODUCT = 'Merrell Moab 3'
export const TAX = 10.5
const day = new Date(Date.now() + 8 * 864e5)
export const DELIVERY = day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
export const DELIVERY_SHORT = day.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
export const money = (n: number) => '$' + n.toFixed(2)
export const hm = (t: number) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
export const shortId = (id: string) => id.slice(0, 9) + '…' + id.slice(-4)

/** The exact document the shopper approves. Its SHA-256 is the passkey challenge. */
export interface CartDoc {
  merchant: string; order: string; version: number; agent: string
  item: string; line: string; colour: string; size: string; qty: number
  price: number; tax: number; total: number; currency: string; delivery: string
  terms: string; changes: string[]
}
export interface Approval {
  method: string; simulated: boolean; at: number; credentialId: string
  signature?: string; authenticatorData?: string; clientDataJSON?: string; publicKey?: string; alg?: number
  verified: boolean
}
export interface Ev { t: number; who: 'Shopper' | 'Muse' | 'Ridgeline' | 'Receipt'; text: string }
export interface Chat { from: 'me' | 'muse'; text: string; link?: 'review' }
export interface HumanLine { id: string; name: string; opts: string; price: number; qty: number }
export interface S {
  phase: 'idle' | 'shopping' | 'paused' | 'fixing' | 'review' | 'approved'
  run: number; chat: Chat[]; thinking: string; log: Ev[]
  cart: CartDoc | null; cartAt: number; firstCartAt: number; hash: string; order: string
  checked: Record<string, boolean>; flaggedAt: number
  approval: Approval | null; drawer: boolean; human: HumanLine[]; museOpen: boolean
  pick: { fit: string; size: string; width: string; colour: string }
}
const fresh = (run = 0): S => ({
  phase: 'idle', run, chat: [], thinking: '', log: [], cart: null, cartAt: 0, firstCartAt: 0, hash: '',
  order: 'RDG-' + (48210 + Math.floor(Math.random() * 700)), checked: {}, flaggedAt: 0,
  approval: null, drawer: false, human: [], museOpen: true,
  pick: { fit: "Men's", size: '', width: 'Regular', colour: 'Walnut' },
})
const KEY = 'receipt-demo-v2'
const read = (): S | null => { try { return JSON.parse(localStorage.getItem(KEY) || 'null') } catch { return null } }
let state: S = read() ?? fresh()
// a reload kills in-flight agent timers, so step back to a stable point
if (state.phase === 'shopping') state = fresh(state.run + 1)
if (state.phase === 'fixing') state = { ...state, phase: 'paused', thinking: '' }
const subs = new Set<() => void>()
export const get = () => state
export function set(p: Partial<S>) {
  state = { ...state, ...p }
  try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* private mode */ }
  subs.forEach(f => f())
}
window.addEventListener('storage', e => { if (e.key === KEY) { const s = read(); if (s) { state = s; subs.forEach(f => f()) } } })
export const useS = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, get)
export const reset = () => { set(fresh(state.run + 1)) }
export const log = (who: Ev['who'], text: string) => set({ log: [...state.log, { t: Date.now(), who, text }] })
export const say = (from: Chat['from'], text: string, link?: 'review') => set({ chat: [...state.chat, { from, text, link }], thinking: '' })

export const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
export const digest = (c: CartDoc) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(c)))
export const recordId = () => 'rcpt_' + state.hash.slice(0, 12)
export const currentPrice = (s: S) => (s.cart && s.cart.version > 1 ? 119.95 : 109.95)

async function setCart(version: 1 | 2) {
  const price = version === 1 ? 109.95 : 119.95
  const cart: CartDoc = {
    merchant: 'Ridgeline Outfitters', order: state.order, version, agent: 'Muse', item: PRODUCT,
    line: version === 1 ? "Women's hiking shoe" : "Men's hiking shoe", colour: 'Walnut',
    size: version === 1 ? "Women's US 12" : "Men's US 10 · Wide (2E)", qty: 1,
    price, tax: TAX, total: +(price + TAX).toFixed(2), currency: 'USD', delivery: `${DELIVERY}, free`,
    terms: 'Free 30-day returns', changes: version === 1 ? [] : ["Size Women's US 12 → Men's US 10 Wide", 'Price $109.95 → $119.95'],
  }
  const hash = hex(await digest(cart)), now = Date.now()
  set({ cart, hash, cartAt: now, firstCartAt: version === 1 ? now : state.firstCartAt, checked: {} })
}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
let busy = false

/** Muse drives the real storefront pages: home → product → variant → cart → checkout. */
export async function runMuse(q: string, nav: (p: string) => void) {
  if (busy || state.phase !== 'idle') return
  busy = true
  const run = state.run
  const step = async (ms: number, f: () => unknown) => { await wait(ms); if (state.run !== run) throw 0; await f() }
  try {
    set({ phase: 'shopping', human: [] }); say('me', q); log('Shopper', `Alex asked Muse: “${q}”`)
    set({ thinking: 'Topsy-turvying' }); nav('/')
    await step(1600, () => { set({ thinking: 'Browsing Ridgeline Outfitters' }); document.getElementById('new')?.scrollIntoView({ behavior: 'smooth' }) })
    await step(1800, () => { nav('/products/merrell-moab-3'); log('Muse', 'Opened Merrell Moab 3 at Ridgeline') })
    await step(1200, () => set({ thinking: 'Picking options', pick: { ...state.pick, colour: 'Walnut' } }))
    await step(900, () => set({ pick: { ...state.pick, fit: "Women's" } }))
    await step(900, () => set({ pick: { ...state.pick, size: '12' } }))
    await step(1100, async () => { await setCart(1); set({ drawer: true }); log('Muse', "Added Merrell Moab 3, Women's US 12, Walnut at $109.95 (cart v1)") })
    await step(1900, () => { set({ drawer: false, thinking: '' }); say('muse', 'Found them! Merrell Moab 3 in walnut, just like you asked. $109.95. Checking out now.'); set({ thinking: 'Checking out' }); nav('/checkout') })
    await step(1800, () => {
      set({ phase: 'paused' }); log('Ridgeline', 'Saw an AI agent at checkout and paused the order')
      log('Receipt', 'Read the final cart from Ridgeline and sent Alex a review link')
      say('muse', 'Ridgeline paused checkout until you approve the order yourself. They sent a review link to your phone.', 'review')
    })
  } catch (e) { if (e !== 0) throw e } finally { busy = false }
}
export async function tellMuse(text: string) {
  const run = state.run
  set({ phase: 'fixing', flaggedAt: Date.now() })
  log('Shopper', `Alex flagged cart v1: “${text}”`); say('me', text); set({ thinking: 'Fixing the cart' })
  await wait(2400); if (state.run !== run) return
  await setCart(2)
  log('Muse', "Replaced Women's US 12 with Men's US 10 Wide (cart v2)")
  log('Receipt', 'Showed Alex the new size and the $10 price change before approval')
  say('muse', "Sorry about that! I've swapped them for men's US 10 wide. Please check the new cart.", 'review')
  set({ phase: 'review' })
}
export function approve(a: Approval) {
  set({ approval: a, phase: 'approved' })
  log('Shopper', `Alex approved ${money(state.cart!.total)}: ${a.method}`)
  log('Receipt', `Saved record ${recordId()}, tied to cart v${state.cart!.version} and order ${state.order}`)
  log('Ridgeline', `Released order ${state.order} for payment`)
  say('muse', 'Your order is confirmed. Enjoy the Dolomites!')
}
