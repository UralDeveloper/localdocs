// Строка меню в стиле Word / Google Docs
export function buildMenubar(nav, menus) {
  let openEl = null, openBtn = null;
  const close = () => { openEl?.remove(); openBtn?.classList.remove('open'); openEl = openBtn = null; };
  const show = (btn, items) => {
    close(); const box = document.createElement('div'); box.className = 'mpop';
    const hasChk = items.some((i) => i !== '-' && i.chk);
    items.forEach((it) => {
      if (it === '-') { const s = document.createElement('div'); s.className = 'msep'; return box.append(s); }
      const row = document.createElement('div'); row.className = 'mi'; const on = it.chk?.();
      const l = document.createElement('span'); l.className = 'ml'; l.textContent = (hasChk ? (on ? '\u2713\u2002' : '\u2003\u2002') : '') + it.t; row.append(l);
      if (it.k) { const k = document.createElement('small'); k.textContent = it.k; row.append(k); }
      if (it.off?.()) row.classList.add('dis');
      row.onmousedown = (e) => e.preventDefault(); row.onclick = () => { if (row.classList.contains('dis')) return; close(); setTimeout(it.run, 0); }; box.append(row);
    });
    document.body.append(box); const r = btn.getBoundingClientRect(); box.style.left = Math.min(r.left, innerWidth - box.offsetWidth - 8) + 'px'; box.style.top = r.bottom + 2 + 'px';
    box.style.maxHeight = innerHeight - r.bottom - 16 + 'px'; btn.classList.add('open'); openEl = box; openBtn = btn;
  };
  menus.forEach(([name, items]) => {
    const b = document.createElement('button'); b.className = 'mbtn'; b.textContent = name; b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => (openBtn === b ? close() : show(b, typeof items === 'function' ? items() : items));
    b.onmouseenter = () => { if (openEl && openBtn !== b) show(b, typeof items === 'function' ? items() : items); };
    nav.append(b);
  });
  document.addEventListener('mousedown', (e) => { if (openEl && !openEl.contains(e.target) && !nav.contains(e.target)) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
}
