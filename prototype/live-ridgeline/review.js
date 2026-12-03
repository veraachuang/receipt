const root = document.querySelector('.lphone'), $ = id => document.getElementById(id)
const say = t => { const m = $('msg'); if (m) m.textContent = t }
async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j
}
const friendly = e => e.name === 'NotAllowedError' ? 'Face ID was cancelled or timed out. Try again.' : e.message
const setup = done => { $('reg').onclick = async () => { say(''); try { await api('/api/phone/reg', await SimpleWebAuthnBrowser.startRegistration({ optionsJSON: await api('/api/phone/reg') })); $('setup').hidden = true; root.dataset.has = 'true'; done() } catch (e) { say(friendly(e)) } } }
if (root.dataset.view === 'inbox') {
  setup(() => {})
  let last = ''
  const poll = async () => { try {
    const s = await api('/api/phone/state'), sig = JSON.stringify(s.waiting)
    if (sig !== last) { last = sig; const l = $('list'); l.replaceChildren(...s.waiting.map(o => { const a = document.createElement('a'); a.className = 'witem'; a.href = '/review/' + o.token; const b = document.createElement('b'), t = document.createElement('span'); b.textContent = `${o.by} wants to buy`; t.textContent = `$${o.total.toFixed(2)} · ${o.id} · cart v${o.version}`; a.append(b, t); return a })); if (!s.waiting.length) l.textContent = 'Nothing yet. New orders appear here.' }
  } catch { /* keep polling */ } setTimeout(poll, 2500) }
  poll()
}
if (root.dataset.view === 'review') {
  const t = '/api/review/' + root.dataset.token, rows = [...document.querySelectorAll('[data-k]')]
  const ticked = () => rows.filter(r => r.getAttribute('aria-checked') === 'true').map(r => r.dataset.k)
  const sync = () => { const all = ticked().length === rows.length; $('ok').disabled = !all || root.dataset.has !== 'true'; $('sim').disabled = !all; say(all && root.dataset.has !== 'true' ? 'Set up Face ID first, or use the simulated passcode.' : '') }
  rows.forEach(r => r.onclick = () => { const on = r.getAttribute('aria-checked') !== 'true'; r.setAttribute('aria-checked', on); r.querySelector('.chk').textContent = on ? '✓' : ''; sync() })
  setup(sync)
  const run = async f => { say(''); try { await f(); location.reload() } catch (e) { say(friendly(e)) } }
  $('ok').onclick = () => run(async () => { const response = await SimpleWebAuthnBrowser.startAuthentication({ optionsJSON: await api(t + '/options', {}) }); await api(t + '/approve', { ticked: ticked(), response }) })
  $('sim').onclick = () => run(() => api(t + '/approve', { ticked: ticked(), simulated: true }))
  $('no').onclick = () => { if (confirm('Decline this order?')) run(() => api(t + '/decline', {})) }
  $('wrong').onclick = () => { $('tell').hidden = !$('tell').hidden; $('txt').focus() }
  $('sendfix').onclick = () => run(() => api(t + '/flag', { text: $('txt').value }))
}
