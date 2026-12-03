import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Approval, approve, DELIVERY, DELIVERY_SHORT, hm, money, recordId, set, shortId, tellMuse, useS } from './store'
import { deviceApprove } from './auth'
import { Icon, Logo, Spark } from './ui'

export function Review() {
  const s = useS()
  return <div className="rpage"><div className="rside">
    <small className="eyebrow">On Alex's phone</small>
    <h1>{s.phase === 'approved' ? 'Approved, and on the record' : 'The shopper checks the real cart'}</h1>
    <p className="sub">Receipt reads the order straight from Ridgeline's checkout. Alex sees what will really ship, not what the agent says.</p>
    {s.cart && <div className="versus"><div><small>What Muse told Alex</small><p>{s.cart.version === 1 ? '“Moab 3 in walnut, just like you asked.”' : '“I\'ve swapped them for men\'s US 10 wide.”'}</p></div>
      <div className="real"><small>What's in Ridgeline's cart · v{s.cart.version}</small><p>{s.cart.item}, {s.cart.colour}<br /><b>{s.cart.size}</b> · {money(s.cart.price)}</p></div></div>}
    {s.log.length > 0 && <><h3>Behind the scenes</h3><Timeline /></>}
  </div><div className="phone"><Phone /></div></div>
}
export function Timeline() { const s = useS(); return <ul className="tl">{s.log.map((l, i) => <li key={i} className={'w-' + l.who}><time>{hm(l.t)}</time><b>{l.who}</b><span>{l.text}</span></li>)}</ul> }

function Hold() {
  const s = useS(), [, tick] = useState(0)
  useEffect(() => { const i = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(i) }, [])
  const left = Math.max(0, 600 - Math.floor((Date.now() - s.cartAt) / 1000))
  return <span className="held"><Icon n="clock" s={13} />Price held <code>{String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}</code></span>
}
function Phone() {
  const s = useS(), nav = useNavigate(), [view, setView] = useState<'cart' | 'tell' | 'auth'>('cart'), [warn, setWarn] = useState(false)
  const [fix, setFix] = useState("Wrong shoe. I need men's US 10 wide, not women's 12.")
  useEffect(() => { setView('cart'); setWarn(false) }, [s.phase, s.run])
  const c = s.cart
  if (!c || s.phase === 'idle' || s.phase === 'shopping') return <div className="ph empty"><Logo /><p>No order is waiting for approval.</p><Link className="rbtn" to="/">Go to the store</Link></div>
  if (s.phase === 'approved' && s.approval) return <Done a={s.approval} />
  if (s.phase === 'fixing') return <div className="ph empty"><Spark /><h2>Muse is fixing the cart</h2><p>Nothing is charged. Receipt will show you the new version.</p></div>
  if (view === 'tell') return <div className="ph"><div className="phbody"><div className="phtop"><Logo h={18} /><button className="iconbtn" aria-label="Back" onClick={() => setView('cart')}><Icon n="x" /></button></div><h2>What's wrong?</h2><p className="sub">Your message goes to Muse. Ridgeline won't charge anything while it's fixed.</p><textarea rows={4} aria-label="What's wrong" value={fix} onChange={e => setFix(e.target.value)} /></div>
    <div className="phfoot"><button className="rbtn" disabled={!fix.trim()} onClick={() => tellMuse(fix.trim())}>Send to Muse</button><button className="sbtn" onClick={() => setView('cart')}>Back to cart</button></div></div>
  const rows: [string, string, React.ReactNode][] = [['colour', 'Colour', <><i className="sw" />{c.colour}</>], ['size', 'Size', c.version > 1 ? <><s>Women's US 12</s><br />{c.size}</> : c.size], ['qty', 'Quantity', '1 pair'], ['price', 'Price', c.version > 1 ? <><s>$109.95</s> <code>{money(c.price)}</code></> : <code>{money(c.price)}</code>]]
  const all = rows.every(r => s.checked[r[0]])
  const tap = (k: string) => { if (c.version === 1 && k === 'size') return setWarn(true); set({ checked: { ...s.checked, [k]: !s.checked[k] } }) }
  return <div className="ph"><div className="phbody"><div className="phtop"><Logo h={18} /><button className="iconbtn" aria-label="Close review" onClick={() => nav('/checkout')}><Icon n="x" /></button></div>
    <div className="who"><span className="av">M</span><div><b>Muse wants to buy</b><small>from Ridgeline Outfitters</small></div><Hold /></div>
    <h2>Is this what you want?</h2><p className="sub">Muse is about to place this order. Tap each detail to confirm it, then approve with Face ID. Nothing is charged until you do.</p>
    <div className="cartcard"><div className="ch"><b>Muse's cart · v{c.version}</b><span>Updated {hm(s.cartAt)}</span></div>
      <div className="prod"><img src="/img/moab3.jpg" alt="" /><div><b>{c.item}</b><small>{c.line}</small></div></div>
      {rows.map(([k, l, v]) => <div key={k}><button className={'row' + (warn && k === 'size' ? ' bad' : '')} role="checkbox" aria-checked={!!s.checked[k]} aria-label={`Confirm ${l}`} onClick={() => tap(k)}><span>{l}</span><span>{v}</span><span className="chk">{s.checked[k] && <Icon n="check" s={14} w={3} />}</span></button>
        {warn && k === 'size' && <div className="flag red" role="alert">Alex asked for men's US 10 wide, so this one stays unticked. Tell Muse to fix it.</div>}
        {k === 'price' && c.version > 1 && <div className="flag">Price went up $10 since Muse added it to the cart at {hm(s.firstCartAt)}.</div>}</div>)}
      <div className="row plain"><span>Delivery</span><span>{DELIVERY} · Free</span></div><div className="row plain"><span>Returns</span><span>Free for 30 days</span></div><div className="row plain"><span>Tax</span><code>{money(c.tax)}</code></div><div className="gt"><span>Total</span><code>{money(c.total)}</code></div></div></div>
    <div className="phfoot"><button className="rbtn" disabled={!all} onClick={() => setView('auth')}><Icon n="face" />Confirm {money(c.total)} with Face ID</button><button className={'sbtn' + (warn ? ' nudge' : '')} onClick={() => setView('tell')}>Something's wrong. Tell Muse</button>
      <small>{all ? <>Your approval is saved to record <code>{shortId(recordId())}</code>, so Ridgeline knows it was really you.</> : 'Confirm every line to unlock approval.'}</small></div>
    {view === 'auth' && <Auth close={() => setView('cart')} />}</div>
}
function Auth({ close }: { close: () => void }) {
  const s = useS(), c = s.cart!, [msg, setMsg] = useState('Waiting for your device…'), [failed, setFailed] = useState(false), [code, setCode] = useState<string | null>(null), ab = useRef<AbortController>(null)
  const go = async () => {
    ab.current?.abort(); const a = ab.current = new AbortController(); setFailed(false); setMsg('Waiting for your device…')
    try { const r = await deviceApprove(c, a.signal); if (!a.signal.aborted) approve(r) }
    catch (e) { if (a.signal.aborted) return; const x = e as Error; setFailed(true); setMsg(x.name === 'NotAllowedError' ? 'Device check was cancelled or timed out.' : x.message) }
  }
  useEffect(() => { go(); return () => ab.current?.abort() }, [])
  const sim = (n: string) => {
    const v = (code ?? '') + n; if (v.length > 6) return; setCode(v)
    if (v.length === 6) setTimeout(() => approve({ method: 'Passcode (simulated in this demo)', simulated: true, at: Date.now(), credentialId: 'simulated', verified: false }), 500)
  }
  return <div className="sheetwrap"><div className="sheet" role="dialog" aria-label="Confirm it's you"><div className="grab" />
    {code !== null ? <><h2>Enter passcode</h2><p className="sub">Simulated for the demo. Tap any 6 digits.</p><div className="dots">{[...Array(6)].map((_, i) => <i key={i} className={i < code.length ? 'on' : ''} />)}</div><div className="pad9">{['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((n, i) => n ? <button key={i} aria-label={n === '⌫' ? 'Delete' : n} onClick={() => n === '⌫' ? setCode(code.slice(0, -1)) : sim(n)}>{n}</button> : <span key={i} />)}</div><button className="tbtn" onClick={close}>Cancel</button></> : <>
      <h2>Confirm it's you</h2><p className="sub">Use Face ID or Touch ID to approve this purchase.</p>
      <div className="ring"><svg viewBox="0 0 150 150"><circle cx="75" cy="75" r="70" fill="none" stroke="#E2DDD6" strokeWidth="5" /><circle className={failed ? '' : 'spinarc'} cx="75" cy="75" r="70" fill="none" stroke="#D65E30" strokeWidth="5" strokeLinecap="round" strokeDasharray="165 440" transform="rotate(-90 75 75)" /></svg><div><Icon n="face" s={56} w={1.8} /></div></div>
      <div className="scan" role="status">{msg}{failed && <button className="tbtn" onClick={go}>Try again</button>}</div>
      <div className="cartcard"><div className="ch"><b>You're approving</b></div><div className="ap"><img src="/img/moab3.jpg" alt="" /><b>{c.item}</b><code>{money(c.total)}</code></div><div className="pills"><span>{c.colour}</span><span>US 10 Wide</span><span>1 pair</span><span>Arrives {DELIVERY_SHORT}</span></div><small>To Ridgeline Outfitters · bought by Muse for Alex M.</small></div>
      <p className="priv"><Icon n="phone" s={18} />Your face never leaves this device. Receipt only gets a signed “approved” with the time, added to your record.</p>
      <div className="two"><button className="sbtn" onClick={() => { ab.current?.abort(); setCode('') }}>Use passcode</button><button className="tbtn" onClick={close}>Cancel</button></div></>}
  </div></div>
}
function Done({ a }: { a: Approval }) {
  const s = useS(), c = s.cart!
  return <div className="ph"><div className="phbody"><div className="phtop"><Logo h={18} /></div><div className="tick"><Icon n="check" s={34} w={2.6} /></div><h2 className="ctr">Approved. Muse's order is placed</h2><p className="sub ctr">Ridgeline Outfitters received your confirmation with the order.</p>
    <div className="cartcard torn"><div className="ch"><b>Confirmation</b><span className={'st ' + (a.simulated ? 's-exp' : 's-ok')}>{a.simulated ? 'Simulated' : 'Verified'}</span></div><div className="kvr"><b>{c.item} · {c.colour}</b><code>× 1</code></div><div className="kvr"><span>{c.size} · arrives {DELIVERY_SHORT}</span></div><div className="kvr dash"><b>Total</b><code><b>{money(c.total)}</b></code></div><div className="kvr"><span>Approved with</span><span>{a.simulated ? 'Passcode (simulated)' : 'Face ID / Touch ID'}</span></div><div className="kvr"><span>Approved at</span><code>{new Date(a.at).toLocaleTimeString('en-US')}</code></div><code className="sig">{shortId(recordId())} · {a.simulated ? 'no signature (simulated)' : 'signature ' + a.signature!.slice(0, 8) + '…'}<br />The order details and your approval are in this record.</code></div></div>
    <div className="phfoot"><div className="two"><Link className="sbtn" to="/checkout">View order</Link><Link className="rbtn" to="/admin">See merchant record</Link></div></div></div>
}
