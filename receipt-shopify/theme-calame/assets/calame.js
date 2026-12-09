// Add to bag: the piece with its engraving, plus the $45 engraving line when "Engrave it" is ticked.
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('#atc');
  if (!f) return;
  e.preventDefault();
  const fd = new FormData(f), msg = f.querySelector('[data-atc-msg]');
  const engrave = f.querySelector('#engrave')?.checked;
  const props = {};
  for (const [k, v] of fd) { const m = k.match(/^properties\[(.+)\]$/); if (m && v) props[m[1]] = v; }
  if (!engrave) { delete props['Engraving']; delete props['Engraving line 2']; }
  else if (!props['Engraving']) { msg.innerHTML = '<p class="field__error">Write the engraving, or untick “Engrave it”.</p>'; f.querySelector('#engr1').focus(); return; }
  // Shopify lists the last-added item first, so the engraving goes in first and shows under its piece.
  const items = [{ id: Number(fd.get('id')), quantity: 1, properties: props }];
  if (engrave && f.dataset.engravingId) items.unshift({ id: Number(f.dataset.engravingId), quantity: 1, properties: { _for: String(fd.get('id')) } });
  const r = await fetch('/cart/add.js', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ items }) });
  if (r.ok) location.href = '/cart';
  else msg.innerHTML = `<p class="field__error">${(await r.json()).description || 'Could not add it to the bag.'}</p>`;
});
