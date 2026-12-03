import { useEffect, useRef, useState } from 'react'
import { digest, hex, hm, money, recordId, shortId, useS } from './store'
import { verifyApproval } from './auth'
import { Icon, Logo } from './ui'
import { Timeline } from './Review'

let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const raw = [...Array(30)].map((_, i) => { const b = 26 + i * .95 + rnd() * 8; return { c: b, d: b * .06 + rnd() * 2, e: b * .035 + rnd() * 2 } })
const days = raw.map(x => ({ ...x }))
for (const [k, t] of [['c', 1208], ['d', 83], ['e', 47]] as const) { const sum = raw.reduce((a, x) => a + x[k], 0); let acc = 0; raw.forEach((x, i) => { days[i][k] = i < 29 ? Math.round(x[k] / sum * t) : t - acc; acc += days[i][k] }) }

const ROWS: string[][] = [
  ['rcpt_6c91…4b02', 'Nov 30, 6:58 PM', 'Priya S.', 'ShopPilot', 'Summit 3L Rain Shell · M · ×1', '249.04', 'Face ID', 'Verified'],
  ['rcpt_6b1e…a77f', 'Nov 30, 6:12 PM', 'Jordan K.', 'Cartly', 'On road runner · US 9 · ×2', '346.38', '—', 'Declined'],
  ['rcpt_69f0…12cd', 'Nov 30, 5:40 PM', 'Sam R.', 'Muse', 'Switchback 28L Daypack · ×1', '129.12', 'Passcode', 'Verified'],
  ['rcpt_68aa…e3b9', 'Nov 30, 4:03 PM', 'Mei L.', 'Other agent', 'Basecamp 2P Tent · ×1', '379.54', '—', 'Expired'],
  ['rcpt_5e27…90d1', 'Nov 18, 2:15 PM', 'Chris D.', 'ShopPilot', 'New Balance 530 · US 11 · ×1', '108.74', 'Face ID', 'Disputed']]
const CLS: Record<string, string> = { Verified: 's-ok', Approved: 's-ok', Declined: 's-dec', Expired: 's-exp', Disputed: 's-dis', 'Mismatch caught': 's-mm' }
const WHY: [string, number][] = [['Wrong size', 32], ['Price changed after carting', 20], ['Wrong colour', 14], ['Wrong quantity', 10], ['Customer changed mind', 7]]

export function Admin() {
  const s = useS(), [q, setQ] = useState(''), [open, setOpen] = useState(false), x = s.approval ? 1 : 0
  useEffect(() => { if (!s.approval) setOpen(false) }, [s.approval])
  const live: string[][] = []
  if (s.approval && s.cart) live.push([shortId(recordId()), 'Today, ' + hm(s.approval.at), 'Alex M.', 'Muse', 'Merrell Moab 3 · US 10W · ×1', s.cart.total.toFixed(2), s.approval.simulated ? 'Passcode (sim.)' : 'Passkey', s.approval.simulated ? 'Approved' : 'Verified'])
  if (s.flaggedAt) live.push([s.order + ' v1', 'Today, ' + hm(s.flaggedAt), 'Alex M.', 'Muse', "Merrell Moab 3 · Women's US 12 · ×1", '120.45', '—', 'Mismatch caught'])
  const all = [...live, ...ROWS], rows = all.filter(r => (r.join(' ') + (r === live[0] && x ? s.order + recordId() : '')).toLowerCase().includes(q.toLowerCase()))
  const exp = () => { const csv = [['Record', 'Time', 'Customer', 'Agent', 'Items', 'Amount', 'Approved with', 'Status'], ...all].map(r => r.map(v => `"${v.replace(/"/g, '""')}"`).join(',')).join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'receipt-records-sample.csv'; a.click() }
  const kpis = [['Agent orders', (1338 + x).toLocaleString(), x ? '+1 just now' : '+18% vs October', 1], ['Confirmed by customers', ((1208 + x) / (1338 + x) * 100).toFixed(1) + '%', `${(1208 + x).toLocaleString()} orders approved with Face ID or passcode`], ['Mismatches caught', String(76 + (s.flaggedAt ? 1 : 0)), 'Wrong size, colour, quantity or price, stopped before charging'], ['Median time to confirm', '41s', 'From checkout pause to approval'], ['Disputes with a record', '4 of 4', 'All had signed approval on file']] as const
  return <div className="admin"><aside className="aside"><Logo h={22} /><div className="storebox"><small>Store</small><b>Ridgeline Outfitters</b></div>
    {[['grid', 'Overview'], ['bag', 'Agent orders'], ['face', 'Confirmations'], ['alert', 'Disputes'], ['bot', 'Agents'], ['plug', 'Integrations'], ['gear', 'Settings']].map(([i, t], n) => <div key={t} className={'anav' + (n ? '' : ' cur')} title={n ? 'Not part of this demo' : undefined}><Icon n={i} s={17} />{t}</div>)}
    <div className="plug"><b>● Checkout plugin connected</b><small>Simulated connection</small></div></aside>
    <main className="amain"><div className="ahead"><h1>Overview</h1><span className="chip">Sample data</span><label className="asearch"><Icon n="search" s={16} /><input placeholder="Search record ID, customer, order" aria-label="Search records" value={q} onChange={e => setQ(e.target.value)} /></label><span className="sbtn date">Nov 1 – today</span><button className="rbtn" onClick={exp}>Export records</button></div>
      <div className="kpis">{kpis.map(k => <div className="card" key={k[0]}><small>{k[0]}</small><b>{k[1]}</b><small className={k[3] ? 'up' : ''}>{k[2]}</small></div>)}</div>
      <div className="g21"><div className="card"><div className="chead"><h3>Agent traffic</h3><div className="legend"><span><i style={{ background: '#D65E30' }} />Confirmed <code>{(1208 + x).toLocaleString()}</code></span><span><i style={{ background: '#3B78DB' }} />Declined <code>83</code></span><span><i style={{ background: '#E8A93A' }} />Expired <code>47</code></span></div></div><small>Agent orders per day in November, by what the customer did</small><Chart /></div>
        <div className="card"><h3>Agents sending orders</h3><small>Orders, and how often customers confirmed</small>{([['Muse', 615 + x, 96], ['ShopPilot', 375, 93], ['Cartly', 227, 81], ['Other agents', 121, 90]] as [string, number, number][]).map(([n, c, p]) => <div className="ag" key={n}><div><b>{n}</b>{n === 'Cartly' && <span className="st s-mm">Needs review</span>}<code>{c}</code></div><div><i><u style={{ width: c / 616 * 100 + '%' }} /></i><small>{p}% confirmed</small></div></div>)}</div></div>
      <div className="card tbl"><h3>Confirmation records</h3><small>{x ? "Click Alex's order to open its evidence" : 'Every agent order with the customer\'s signed approval'}</small><div className="scroll"><table><thead><tr>{['Record', 'Time', 'Customer', 'Agent', 'Items', 'Amount', 'Approved with', 'Status'].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>
        {rows.map(r => { const me = !!x && r === live[0]; return <tr key={r[0]} className={live.includes(r) ? 'new' : ''} onClick={me ? () => setOpen(true) : undefined}><td>{me ? <button className="rec">{r[0]}</button> : <code>{r[0]}</code>}</td><td>{r[1]}</td><td>{r[2]}</td><td>{r[3]}</td><td>{r[4]}</td><td className="num"><code>${r[5]}</code></td><td>{r[6]}</td><td><span className={'st ' + CLS[r[7]]}>● {r[7]}</span></td></tr> })}
        {!rows.length && <tr><td colSpan={8}>No records match “{q}”.</td></tr>}</tbody></table></div></div>
      {open && s.approval && <Evidence close={() => setOpen(false)} />}
      <div className="g2"><div className="card"><h3>Needs attention</h3><div className="al dis"><Icon n="info" /><span><b>Chargeback on rcpt_5e27…90d1.</b> The signed Face ID approval is ready to send.</span></div><div className="al amb"><Icon n="info" /><span><b>Cartly orders are declined more often.</b> Most declines are wrong sizes. Check your size data feed.</span></div></div>
        <div className="card"><h3>Why customers declined</h3><small>83 declined orders in November</small>{WHY.map(([t, n]) => <div className="why" key={t}><span>{t}</span><i><u style={{ width: n / 32 * 100 + '%' }} /></i><code>{n}</code></div>)}</div></div>
    </main></div>
}
function Chart() {
  const W = 640, H = 220, l = 28, b = 22, max = 64, w = (W - l) / 30, y = (v: number) => (H - b) * (1 - v / max) + 4
  return <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Agent orders per day in November, rising from about 30 to about 60">{[0, 20, 40, 60].map(v => <g key={v}><line x1={l} x2={W} y1={y(v)} y2={y(v)} stroke="#E9E4DC" /><text x={l - 6} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
    {days.map((d, i) => { let acc = 0; return <g key={i}><title>{`Nov ${i + 1}: ${d.c} confirmed, ${d.d} declined, ${d.e} expired`}</title>{([[d.c, '#D65E30'], [d.d, '#3B78DB'], [d.e, '#E8A93A']] as [number, string][]).map(([v, f], j) => { acc += v; return <rect key={j} x={l + i * w + w * .12} width={w * .76} y={y(acc) + (j ? 0 : 0)} height={Math.max(0, y(acc - v) - y(acc) - (j < 2 ? 0 : 0))} fill={f} stroke="#fff" strokeWidth=".8" /> })}{i % 7 === 0 && <text x={l + i * w + w / 2} y={H - 2} textAnchor="middle">Nov {i + 1}</text>}</g> })}</svg>
}
function Evidence({ close }: { close: () => void }) {
  const s = useS(), a = s.approval!, c = s.cart!, [toast, setToast] = useState(''), [cb, setCb] = useState(false), [chk, setChk] = useState<string[] | null>(null), ref = useRef<HTMLDivElement>(null), cbr = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [])
  useEffect(() => { if (cb) cbr.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, [cb])
  const rec = { record: recordId(), merchant_order: s.order, agent: 'Muse', customer: 'Alex M.', demo: true, cart: c, cart_sha256: s.hash, approval: { ...a, at: new Date(a.at).toISOString() }, events: s.log.map(l => ({ at: new Date(l.t).toISOString(), by: l.who, event: l.text })) }
  const copy = async () => { try { await navigator.clipboard.writeText(JSON.stringify(rec, null, 2)); setToast('Copied') } catch { setToast('Copy was blocked by the browser') } setTimeout(() => setToast(''), 2500) }
  const verify = async () => { const h = hex(await digest(c)) === s.hash; setChk([(h ? '✓' : '✗') + ' Cart still matches its saved fingerprint', a.simulated ? '– No device signature: the passcode was simulated' : ((await verifyApproval(a, c)) ? '✓ Device signature is valid and was made for this exact cart' : '✗ Device signature does not match this cart')]) }
  const kv: [string, React.ReactNode][] = [['Order details', `${c.item}, ${c.colour}, ${c.size}, 1 pair`], ['Amount approved', `${money(c.total)} total (${money(c.price)} + ${money(c.tax)} tax)`], ['Terms shown', `Delivery ${c.delivery} · ${c.terms} · ${c.changes.join(' · ')}`], ['Approval linkage', <>Cart v{c.version} · <code>sha256 {s.hash.slice(0, 20)}…</code><br />{a.method} · {new Date(a.at).toLocaleString('en-US')}</>], ['Order linkage', <>Ridgeline order <code>{s.order}</code> · {a.simulated ? 'result: simulated' : <>signature <code>{a.signature!.slice(0, 16)}…</code></>}</>]]
  return <div className="card evi" ref={ref}><div className="chead"><div><h2>Approval record</h2><code>{recordId()}</code></div><div className="ebtns"><button className="sbtn" onClick={verify}>Verify record</button><button className="sbtn" onClick={copy}>{toast || 'Copy evidence JSON'}</button><button className="rbtn" onClick={() => setCb(true)}>Simulate a chargeback</button><button className="iconbtn" aria-label="Close record" onClick={close}><Icon n="x" /></button></div></div>
    {chk && <div className="chkbox" role="status">{chk.map(t => <div key={t}>{t}</div>)}</div>}
    <dl>{kv.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><h3>What happened</h3><Timeline />
    {cb && <div className="cb" ref={cbr}><div className="chead"><h3>Chargeback opened: “Item not as described”</h3><span className="st s-ok">Evidence ready</span></div><p>Alex's bank says the order wasn't what they authorised. Ridgeline attaches this record:</p><ul><li>Alex ticked colour, size, quantity and price on Ridgeline's real cart.</li><li>The $10 price change was shown before approval.</li><li>Alex approved {money(c.total)} {a.simulated ? 'with a passcode (simulated here)' : 'on their own device, signed for cart v2 only'}.</li><li>The women's US 12 cart was flagged and never charged.</li></ul></div>}</div>
}
