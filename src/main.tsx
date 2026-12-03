import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useEffect } from 'react'
import '@fontsource/outfit/400.css'; import '@fontsource/outfit/500.css'; import '@fontsource/outfit/600.css'; import '@fontsource/outfit/700.css'
import '@fontsource/jetbrains-mono/400.css'; import '@fontsource/jetbrains-mono/500.css'
import '@fontsource/barlow-condensed/600.css'; import '@fontsource/barlow-condensed/700.css'
import '@fontsource/inter/400.css'; import '@fontsource/inter/500.css'; import '@fontsource/inter/600.css'
import './styles.css'
import { Shop, Home, Collection, Product, Checkout } from './Shop'
import { Review } from './Review'
import { Admin } from './Admin'
import { About } from './About'
import { reset, useS } from './store'

function Bar() {
  const s = useS(), nav = useNavigate(), { pathname: p } = useLocation()
  const at = p.startsWith('/about') ? 0 : p.startsWith('/receipt') ? 2 : p.startsWith('/admin') ? 3 : 1
  const hint = at === 0 ? 'Start the demo with step 1' : at === 3 ? (s.approval ? 'Click the new order to open its evidence' : 'Approve the order in step 2 to see it arrive here') : {
    idle: 'Send Muse the message', shopping: 'Watch Muse shop the store', paused: at === 2 ? 'Tick the details. The size is wrong, so tell Muse' : 'Open the review link',
    fixing: 'Muse is fixing the cart', review: at === 2 ? 'Tick every line, then approve' : 'Open the review link', approved: 'See what the merchant keeps',
  }[s.phase]
  const tabs: [string, string][] = [['/about', 'What is Receipt?'], ['/', '1 · Muse shops'], ['/receipt/' + s.order, '2 · Shopper reviews'], ['/admin', '3 · Merchant record']]
  return <nav className="demobar" aria-label="Demo controls">
    <img src="/mark.svg" alt="" height={22} /><b>Demo</b>
    <div className="tabs">{tabs.map(([to, t], i) => <Link key={t} to={to} aria-current={i === at ? 'page' : undefined}>{t}</Link>)}</div>
    <span className="hint">Next: {hint}</span>
    <button onClick={() => { reset(); nav('/') }}>Reset demo</button>
  </nav>
}
function Scroll() { const { pathname } = useLocation(); useEffect(() => { window.scrollTo(0, 0); document.title = pathname.startsWith('/receipt') || pathname === '/about' ? 'Receipt' : pathname === '/admin' ? 'Receipt · Ridgeline Outfitters' : 'Ridgeline Outfitters' }, [pathname]); return null }
function App() {
  return <BrowserRouter><Scroll />
    <Routes>
      <Route path="/about" element={<About />} />
      <Route path="/receipt/:id" element={<Review />} />
      <Route path="/admin" element={<Admin />} />
      <Route element={<Shop />}>
        <Route path="/products/:id" element={<Product />} />
        <Route path="/collections/:id" element={<Collection />} />
        <Route path="/checkout" element={<Checkout />} />
        <Route path="*" element={<Home />} />
      </Route>
    </Routes><Bar /></BrowserRouter>
}
createRoot(document.getElementById('root')!).render(<App />)
