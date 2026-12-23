// Параметры страницы, линейка, колонтитулы, стили печати
const $ = (s) => document.querySelector(s);
export const SIZES = { A4: [210, 297], A5: [148, 210], A3: [297, 420], Letter: [215.9, 279.4], Legal: [215.9, 355.6] };
export const DEF = { size: 'A4', orient: 'portrait', m: { t: 2, b: 2, l: 3, r: 1.5 }, header: '', footer: '', pn: 'none' };
const CM = 96 / 2.54, MM = 96 / 25.4;
let P = pageOf(), onChange = () => {}, hd, ft, ruler;

export function pageOf(meta) { const p = meta?.page || {}; return { ...DEF, ...p, m: { ...DEF.m, ...(p.m || {}) } }; }
export const getPage = () => P;
export function dims(p) { let [w, h] = SIZES[p.size] || SIZES.A4; if (p.orient === 'landscape') [w, h] = [h, w]; return { w: w * MM, h: h * MM, wmm: w, hmm: h }; }

export function initPage(cb) {
  onChange = cb; const ed = $('#editor');
  hd = Object.assign(document.createElement('input'), { id: 'pgHead', className: 'pg-hf', placeholder: 'Верхний колонтитул' });
  ft = Object.assign(document.createElement('input'), { id: 'pgFoot', className: 'pg-hf', placeholder: 'Нижний колонтитул' });
  ed.append(hd, ft);
  hd.oninput = () => { P = { ...P, header: hd.value }; applyPage(P); onChange(P); };
  ft.oninput = () => { P = { ...P, footer: ft.value }; applyPage(P); onChange(P); };
  ruler = Object.assign(document.createElement('div'), { id: 'ruler' }); $('#scroll').prepend(ruler);
  const st = document.createElement('style'); st.id = 'pageStyle'; document.head.append(st);
  applyPage(P);
}

const q = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ') + '"';
export function applyPage(p) {
  P = p; const d = dims(p), ed = $('#editor');
  ed.style.setProperty('--pw', d.w + 'px'); ed.style.setProperty('--ph', d.h + 'px');
  ed.style.setProperty('--pt', p.m.t * CM + 'px'); ed.style.setProperty('--pb', p.m.b * CM + 'px'); ed.style.setProperty('--pl', p.m.l * CM + 'px'); ed.style.setProperty('--pr', p.m.r * CM + 'px');
  if (hd && document.activeElement !== hd) hd.value = p.header || '';
  if (ft && document.activeElement !== ft) ft.value = p.footer || '';
  let boxes = '', f = 'font:9pt sans-serif;color:#666;';
  if (p.header) boxes += `@top-center{content:${q(p.header)};${f}}`;
  if (p.footer) boxes += `@bottom-left{content:${q(p.footer)};${f}}`;
  if (p.pn !== 'none') boxes += `@bottom-${p.pn}{content:counter(page);${f}}`;
  const st = $('#pageStyle'); if (st) st.textContent = `@page{size:${d.wmm}mm ${d.hmm}mm;margin:${p.m.t}cm ${p.m.r}cm ${p.m.b}cm ${p.m.l}cm;${boxes}}`;
  drawRuler();
}

export function setRuler(on) { localStorage.ruler = on ? '1' : '0'; document.getElementById('app').classList.toggle('noruler', !on); }
export const rulerOn = () => localStorage.ruler !== '0';

function drawRuler() {
  if (!ruler) return; const d = dims(P); ruler.innerHTML = ''; ruler.style.width = d.w + 'px';
  for (let i = 0; i <= Math.floor(d.w / CM); i++) {
    const t = document.createElement('i'); t.className = 'tick'; t.style.left = i * CM + 'px'; if (i) t.dataset.n = i; ruler.append(t);
    if (i * CM + CM / 2 < d.w) { const h = document.createElement('i'); h.className = 'tick half'; h.style.left = i * CM + CM / 2 + 'px'; ruler.append(h); }
  }
  const sh = (l, w) => { const s = document.createElement('b'); s.className = 'shade'; s.style.left = l + 'px'; s.style.width = w + 'px'; ruler.append(s); };
  sh(0, P.m.l * CM); sh(d.w - P.m.r * CM, P.m.r * CM);
  ['l', 'r'].forEach((side) => {
    const h = document.createElement('span'); h.className = 'handle ' + side; h.title = (side === 'l' ? 'Левое' : 'Правое') + ' поле: ' + P.m[side] + ' см';
    h.style[side === 'l' ? 'left' : 'right'] = P.m[side] * CM - 6 + 'px'; h.onmousedown = (e) => drag(e, side, d); ruler.append(h);
  });
}
function drag(e, side, d) {
  e.preventDefault(); const z = (+$('#zoom').value || 100) / 100, x0 = e.clientX, m0 = P.m[side], other = P.m[side === 'l' ? 'r' : 'l'];
  const move = (ev) => { let v = m0 + ((side === 'l' ? 1 : -1) * (ev.clientX - x0)) / z / CM; v = Math.round(Math.max(0, Math.min(d.w / CM - other - 3, v)) * 10) / 10; applyPage({ ...P, m: { ...P.m, [side]: v } }); };
  const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); onChange(P); };
  document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
}
