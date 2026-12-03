import { useEffect, useRef, useState } from 'react'
import { Link, Outlet, useNavigate, useParams } from 'react-router-dom'
import { currentPrice, DELIVERY, HumanLine, money, runMuse, S, set, TAX, useS } from './store'
import { Icon, Spark } from './ui'

const PRODUCTS = [
  { id: 'new-balance-530', img: 'nb530', brand: 'New Balance', name: '530', colours: ['White / Navy', 'Silver', 'Black', 'Sand', 'Grey'], price: 99.99, kind: 'Running shoe', blurb: 'Breathable mesh and soft cushioning for easy miles and town days.' },
  { id: 'merrell-moab-3', img: 'moab3', brand: 'Merrell', name: 'Moab 3 hiking shoe', colours: ['Walnut', 'Granite', 'Olive', 'Black'], price: 0, kind: 'Hiking shoe', blurb: 'Grippy Vibram sole, protective toe cap and out-of-the-box comfort for long days on rocky trail.' },
  { id: 'on-cushioned-runner', img: 'on-cloud', brand: 'On', name: 'Cushioned road runner', colours: ['Ivory / Black', 'Rock', 'Moss'], price: 159.99, kind: 'Running shoe', blurb: 'Springy cushioning with a secure heel for roads and smooth trail.' },
  { id: 'keen-mid-hiker', img: 'keen', brand: 'Keen', name: 'Mid trail boot', colours: ['Bison / Gum', 'Grey'], price: 149.95, kind: 'Hiking boot', blurb: 'Ankle-high support and a roomy toe box for loaded hikes.' },
]
const HEX: Record<string, string> = { Walnut: '#7A6A57', Granite: '#7d8287', Olive: '#5f6446', Black: '#222' }
const useProducts = () => { const s = useS(); return PRODUCTS.map(p => p.price ? p : { ...p, price: currentPrice(s) }) }
const agentLines = (s: S): HumanLine[] => s.cart ? [{ id: 'merrell-moab-3', name: s.cart.item, opts: `${s.cart.size} · ${s.cart.colour}`, price: s.cart.price, qty: 1 }] : []
const imgOf = (id: string) => `/img/${PRODUCTS.find(p => p.id === id)?.img}.jpg`
const sum = (l: HumanLine[]) => l.reduce((a, x) => a + x.price * x.qty, 0)

export function Shop() {
  const s = useS()
  return <div className={'shopwrap' + (s.museOpen ? ' open' : '')}>
    {s.museOpen ? <Muse /> : <button className="musefab" onClick={() => set({ museOpen: true })}><span className="av">M</span>Ask Muse</button>}
    <div className="shop"><Header /><main><Outlet /></main><Footer /></div>
    {s.drawer && <Drawer />}
  </div>
}

function Muse() {
  const s = useS(), nav = useNavigate(), end = useRef<HTMLDivElement>(null)
  const [q, setQ] = useState("I'm hiking the Dolomites next month. Get me Merrell Moab 3s, men's US 10 wide, in walnut.")
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [s.chat.length, s.thinking])
  const lastLink = s.chat.findLastIndex(c => c.link)
  return <aside className="muse" aria-label="Muse shopping agent">
    <div className="mhead"><span className="av">M</span><div><b>Muse</b><small>Alex's AI shopping agent</small></div><button className="iconbtn" aria-label="Close Muse" onClick={() => set({ museOpen: false })}><Icon n="x" /></button></div>
    <div className="mchat" role="log">
      {!s.chat.length && <p className="mnote">You're Alex. Ask Muse to shop for you, then watch it use Ridgeline's store.</p>}
      {s.chat.map((c, i) => <div key={i} className={'msg ' + c.from}>{c.text}
        {c.link && i === lastLink && s.phase !== 'approved' && s.phase !== 'fixing' && <Link className="rbtn" to={'/receipt/' + s.order}>Open the review link</Link>}</div>)}
      {s.thinking && <div className="think"><Spark />{s.thinking}…</div>}
      <div ref={end} />
    </div>
    <form className="composer" onSubmit={e => { e.preventDefault(); if (q.trim()) runMuse(q.trim(), nav) }}>
      <textarea aria-label="Message to Muse" rows={s.phase === 'idle' ? 4 : 1} value={s.phase === 'idle' ? q : ''} placeholder="Reset the demo to ask again" disabled={s.phase !== 'idle'} onChange={e => setQ(e.target.value)} />
      <button className="rbtn" disabled={s.phase !== 'idle'}>Send</button>
    </form>
  </aside>
}

const CATS: [string, string][] = [['footwear', 'Footwear'], ['packs', 'Packs'], ['shells', 'Shells'], ['camp', 'Camp'], ['sale', 'Sale']]
const Mtn = () => <svg width="30" height="16" viewBox="0 0 30 16" aria-hidden><path d="M0 16L9 3l5 6 5-7 11 14z" fill="currentColor" /></svg>
function Header() {
  const s = useS(), n = (s.cart && s.phase !== 'approved' ? 1 : 0) || s.human.reduce((a, l) => a + l.qty, 0)
  return <header>
    <div className="annc"><span>Free shipping and free 30-day returns on everything</span><Link to="/about"><i><img src="/mark.svg" alt="" /></i>Agent orders protected by Receipt</Link></div>
    <div className="hdr"><Link to="/" className="rlogo"><Mtn /><b>RIDGELINE</b> OUTFITTERS</Link>
      <nav>{CATS.map(([id, t]) => <Link key={id} className={id} to={'/collections/' + id}>{t}</Link>)}</nav>
      <div className="ricons"><button aria-label="Cart" onClick={() => set({ drawer: true })}><Icon n="bag" />{n > 0 && <em>{n}</em>}</button></div>
    </div></header>
}
function Footer() {
  return <footer><div className="fcols"><div><b className="barlow">RIDGELINE OUTFITTERS</b><p>Gear for the long way up.</p></div>
    <div><b>Shop</b>{CATS.slice(0, 4).map(([id, t]) => <Link key={id} to={'/collections/' + id}>{t}</Link>)}</div>
    <div><b>Help</b><span>Shipping</span><span>Returns</span><span>Size guides</span></div><div><b>Company</b><span>About</span><span>Stores</span><span>Careers</span></div></div>
    <div className="fend"><span>© 2026 Ridgeline Outfitters · fictional demo store</span><span>We accept Visa, Mastercard, Amex <Link to="/about" className="rbadge"><img src="/mark.svg" alt="" />Agent orders confirmed by Receipt</Link></span></div></footer>
}
function Cards() {
  return <div className="cards">{useProducts().map(p => <Link key={p.id} className="pcard" to={'/products/' + p.id}><img src={`/img/${p.img}.jpg`} alt={p.name} />
    <div><small>{p.brand}</small><b>{p.name}</b><span>{p.colours[0]} · {p.colours.length} colours</span><b>{money(p.price)}</b></div></Link>)}</div>
}
export function Home() {
  return <><section className="hero pad"><div><small className="eyebrow">Winter trail collection</small><h1>Built for the<br />long way up</h1><p>Waterproof trail shoes, shells and packs tested on real ridgelines. Free shipping and free 30-day returns.</p>
    <div className="btns"><Link className="gbtn" to="/collections/footwear">Shop trail footwear</Link><a className="gbtn ghost" href="#new">New arrivals</a></div></div><img src="/img/hero.jpg" alt="Two runners crossing a rocky ridge" /></section>
    <section className="pad"><h2>Shop by category</h2><div className="cats">{[['footwear', 'Trail footwear'], ['packs', 'Packs'], ['shells', 'Rain shells'], ['camp', 'Camp']].map(([id, t]) => <Link key={id} className={'cat ' + id} to={'/collections/' + id}>{t}<span>→</span></Link>)}</div></section>
    <section className="pad" id="new"><div className="sechead"><h2>New in footwear</h2><Link to="/collections/footwear">View all footwear</Link></div><Cards /></section>
    <section className="pad perks"><div><b>Free shipping</b><p>On every order, agent-placed or not.</p></div><div><b>Free 30-day returns</b><p>Worn it on a trail? Still fine.</p></div><div><b>Fit help from people</b><p>Chat with our gear team, 7 days a week.</p></div></section></>
}
export function Collection() {
  const { id } = useParams(), t = CATS.find(c => c[0] === id)?.[1] ?? 'Shop'
  return <section className="pad col"><h1>{t}</h1>{id !== 'footwear' && <p className="soon">The {t.toLowerCase()} range isn't stocked in this demo store. Here's footwear instead.</p>}<Cards /></section>
}
function Pick({ label, opts, v, on }: { label: string; opts: string[]; v: string; on: (x: string) => void }) {
  return <fieldset className="pick"><legend>{label}{v && <span>{v}</span>}</legend>{opts.map(o => <button key={o} type="button" aria-pressed={v === o} className={o === v ? 'sel' : ''} onClick={() => on(o)}>{label === 'Colour' && HEX[o] && <i style={{ background: HEX[o] }} />}{o}</button>)}</fieldset>
}
export function Product() {
  const { id } = useParams(), s = useS(), p = useProducts().find(x => x.id === id), [err, setErr] = useState('')
  useEffect(() => { if (s.phase === 'idle') set({ pick: { fit: "Men's", size: '', width: 'Regular', colour: p?.colours[0] ?? '' } }) }, [id])
  if (!p) return <section className="pad col"><h1>Not found</h1><Link to="/">Back to the store</Link></section>
  const k = s.pick, up = (x: Partial<S['pick']>) => { setErr(''); set({ pick: { ...k, ...x } }) }, agent = s.phase === 'shopping'
  const add = () => {
    if (!k.size) return setErr('Pick a size first.')
    const opts = `${k.fit} US ${k.size}${k.width === 'Wide' ? ' Wide' : ''} · ${k.colour}`, i = s.human.findIndex(l => l.id === p.id && l.opts === opts)
    set({ human: i < 0 ? [...s.human, { id: p.id, name: `${p.brand} ${p.name}`, opts, price: p.price, qty: 1 }] : s.human.map((l, j) => j === i ? { ...l, qty: l.qty + 1 } : l), drawer: true })
  }
  return <section className={'pad pdp' + (agent ? ' agent' : '')}><div className="pimg"><img src={`/img/${p.img}.jpg`} alt={p.name} /></div><div>
    <small className="eyebrow">{p.brand}</small><h1>{p.name}</h1><div className="price">{money(p.price)}</div><p className="blurb">{p.blurb}</p>
    <Pick label="Colour" opts={p.colours} v={k.colour} on={colour => up({ colour })} /><Pick label="Fit" opts={["Men's", "Women's"]} v={k.fit} on={fit => up({ fit, size: '' })} />
    <Pick label="US size" opts={k.fit === "Men's" ? ['8', '9', '9.5', '10', '10.5', '11', '12'] : ['6', '7', '8', '9', '10', '11', '12']} v={k.size} on={size => up({ size })} /><Pick label="Width" opts={['Regular', 'Wide']} v={k.width} on={width => up({ width })} />
    {err && <p className="err" role="alert">{err}</p>}<button className="gbtn big" onClick={add} disabled={agent}>{agent ? 'Muse is choosing…' : `Add to cart · ${money(p.price)}`}</button>
    <ul className="plist"><li>Free delivery by {DELIVERY}</li><li>Free 30-day returns</li></ul></div></section>
}
function Lines({ l }: { l: HumanLine[] }) {
  return <>{l.map(x => <div className="cline" key={x.id + x.opts}><img src={imgOf(x.id)} alt="" /><div><b>{x.name}</b><span>{x.opts}</span><span>Qty {x.qty}</span></div><b>{money(x.price * x.qty)}</b></div>)}</>
}
function Drawer() {
  const s = useS(), nav = useNavigate(), agent = !!s.cart && s.phase !== 'approved', l = agent ? agentLines(s) : s.human, close = () => set({ drawer: false })
  useEffect(() => { const f = (e: KeyboardEvent) => e.key === 'Escape' && close(); addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])
  return <div className="scrim" onClick={close}><div className="drawer" role="dialog" aria-label="Cart" onClick={e => e.stopPropagation()}>
    <div className="sechead"><h2>Your cart</h2><button className="iconbtn" aria-label="Close cart" onClick={close}><Icon n="x" /></button></div>
    {agent && <div className="agenttag"><Icon n="bot" s={16} />Added by an AI agent (Muse)</div>}
    <div className="dl">{l.length ? <Lines l={l} /> : <p>Your cart is empty.</p>}</div>
    {l.length > 0 && <><div className="tot"><span>Subtotal</span><b>{money(sum(l))}</b></div><button className="gbtn big" disabled={s.phase === 'shopping'} onClick={() => { close(); nav('/checkout') }}>Check out</button></>}
  </div></div>
}
export function Checkout() {
  const s = useS(), [placed, setPlaced] = useState(false), agent = !!s.cart && (s.phase !== 'approved' || !s.human.length), l = agent ? agentLines(s) : s.human
  useEffect(() => { if (s.phase === 'approved') setPlaced(false) }, [s.phase])
  if (placed) return <section className="pad col"><h1>Thanks for your order</h1><p className="soon">A person placed this order directly, so Receipt didn't step in. It only checks orders from AI agents.</p><Link className="gbtn" to="/">Keep shopping</Link></section>
  if (!l.length) return <section className="pad col"><h1>Checkout</h1><p className="soon">Your cart is empty.</p><Link className="gbtn" to="/collections/footwear">Shop footwear</Link></section>
  const tax = agent ? TAX : +(sum(l) * 0.0875).toFixed(2), paused = agent && ['paused', 'fixing', 'review'].includes(s.phase)
  return <section className="pad checkout"><div><h1>{s.phase === 'approved' && agent ? 'Order confirmed' : 'Checkout'}</h1>
    {paused && <div className="rcard"><div className="rctop"><img src="/mark.svg" alt="" /><b>Order paused for approval</b><span className="st s-exp">Waiting on Alex</span></div>
      <p>This order came from an AI agent. Ridgeline uses Receipt to show Alex the real cart before anything is charged.</p>
      <ol className="rsteps"><li className="done">Agent spotted at checkout</li><li className="done">Cart v{s.cart!.version} locked <code>{s.hash.slice(0, 10)}…</code></li><li className="done">Review link sent to Alex's phone</li><li className="now">{s.phase === 'fixing' ? 'Muse is changing the cart' : 'Alex checks and approves'}</li><li>Ridgeline takes payment</li></ol>
      <Link className="rbtn" to={'/receipt/' + s.order}>Open Alex's review link</Link></div>}
    {s.phase === 'approved' && agent && <div className="rcard ok"><div className="rctop"><img src="/mark.svg" alt="" /><b>Approved by Alex</b><span className="st s-ok">Covered by Receipt</span></div><p>Order <code>{s.order}</code> is released. The signed approval is saved with it.</p><Link className="rbtn" to="/admin">See Ridgeline's record</Link></div>}
    <div className={'ckform' + (paused ? ' dim' : '')}><h3>Contact</h3><p>Alex M.</p><h3>Deliver to</h3><p>Alex M. · saved address</p><h3>Delivery</h3><p>Free · arrives {DELIVERY}</p><h3>Payment</h3><p>Demo card on file. No real payment is taken.</p>
      {!agent && <button className="gbtn big" onClick={() => { set({ human: [] }); setPlaced(true) }}>Place demo order</button>}{s.phase === 'shopping' && <button className="gbtn big" disabled>Muse is checking out…</button>}</div></div>
    <aside className="cksum"><Lines l={l} /><div className="tot"><span>Subtotal</span><span>{money(sum(l))}</span></div><div className="tot"><span>Shipping</span><span>Free</span></div><div className="tot"><span>Tax</span><span>{money(tax)}</span></div><div className="tot grand"><b>Total</b><b>{money(sum(l) + tax)}</b></div></aside></section>
}
