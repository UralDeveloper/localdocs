import './style.css';
import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { TextStyleKit } from '@tiptap/extension-text-style';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { CharacterCount, Placeholder } from '@tiptap/extensions';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { marked } from 'marked';
import * as L from 'lucide';
import { Indent, PageBreak } from './extensions.js';
import { initPage, applyPage, getPage, pageOf, dims, setRuler, rulerOn } from './page.js';
import { modal, pageDialog, statsDialog, shortcutsDialog, charsDialog, tableDialog } from './dialogs.js';
import { buildMenubar } from './menubar.js';

const $ = (s) => document.querySelector(s);
// Хранилище: сервер (npm start) или, если его нет (GitHub Pages), IndexedDB браузера
let STATIC = false;
const idb = (() => {
  let db; const open = () => db ||= new Promise((ok, no) => { const r = indexedDB.open('localdocs', 1); r.onupgradeneeded = () => { r.result.createObjectStore('docs', { keyPath: 'id' }); r.result.createObjectStore('vers', { keyPath: 'k' }); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const tx = async (s, m, f) => { const d = await open(); return new Promise((ok, no) => { const t = d.transaction(s, m); const r = f(t.objectStore(s)); t.oncomplete = () => ok(r.result); t.onerror = () => no(t.error); }); };
  return { all: (s) => tx(s, 'readonly', (o) => o.getAll()), get: (s, k) => tx(s, 'readonly', (o) => o.get(k)), put: (s, v) => tx(s, 'readwrite', (o) => o.put(v)), del: (s, k) => tx(s, 'readwrite', (o) => o.delete(k)) };
})();
async function snapStatic(id, force) {
  const d = await idb.get('docs', id); if (!d) return;
  const vs = (await idb.all('vers')).filter((v) => v.id === id).sort((a, b) => a.ts - b.ts);
  if (!force && vs.length && Date.now() - vs[vs.length - 1].ts < 5 * 60e3) return;
  const ts = Date.now(); await idb.put('vers', { k: id + ':' + ts, id, ts, ...d }); vs.push({ k: id + ':' + ts });
  while (vs.length > 60) await idb.del('vers', vs.shift().k);
}
async function sApi(p, o = {}) {
  const id = p.slice(1), m = o.method || 'GET';
  if (!id) return (await idb.all('docs')).map((d) => { const txt = String(d.html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim(); return { id: d.id, title: d.title, updated: d.updated, preview: txt.slice(0, 240), words: txt ? txt.split(' ').length : 0, driveId: d.driveId || null }; }).sort((a, b) => b.updated - a.updated);
  if (m === 'GET') return (await idb.get('docs', id)) || { error: 'not found' };
  if (m === 'DELETE') { await idb.del('docs', id); (await idb.all('vers')).filter((v) => v.id === id).forEach((v) => idb.del('vers', v.k)); return { ok: true }; }
  const d = JSON.parse(o.body); await snapStatic(id, false);
  const doc = { id, title: String(d.title || 'Без названия'), html: String(d.html || ''), updated: Date.now(), driveId: d.driveId || null }; await idb.put('docs', doc); return { ok: true, updated: doc.updated };
}
async function sVer(p, o = {}) {
  const [, id, ts] = p.split('/'), m = o.method || 'GET';
  if (m === 'POST') { await snapStatic(id, true); return { ok: true }; }
  const vs = (await idb.all('vers')).filter((v) => v.id === id);
  if (ts) return vs.find((v) => v.ts === +ts) || { error: 'not found' };
  return vs.sort((a, b) => b.ts - a.ts).map((v) => ({ ts: v.ts, title: v.title, size: v.html.length }));
}
const api = (p, o) => STATIC ? sApi(p, o) : fetch('/api/docs' + p, o).then((r) => r.json());
const ver = (p, o) => STATIC ? sVer(p, o) : fetch('/api/versions' + p, o).then((r) => r.json());
async function detect() { try { const r = await fetch('/api/docs'); STATIC = !(r.ok && (r.headers.get('content-type') || '').includes('json')); } catch { STATIC = true; } }
const icon = (n) => { const e = L.createElement(L[n]); return e; };
const setIcon = (el, n, text) => { el.textContent = ''; el.append(icon(n)); if (text) el.append(' ' + text); };
const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); };
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
let cur = null, timer = null, dirty = false;

// ---------- поиск и замена ----------
const fkey = new PluginKey('find');
function findAll(doc, q, cs) {
  const res = []; if (!q) return res; const needle = cs ? q : q.toLowerCase();
  doc.descendants((n, pos) => { if (!n.isText) return; const t = cs ? n.text : n.text.toLowerCase(); let i = 0; while ((i = t.indexOf(needle, i)) !== -1) { res.push({ from: pos + i, to: pos + i + q.length }); i += q.length || 1; } });
  return res;
}
const Find = Extension.create({
  name: 'find',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: fkey,
      state: { init: () => ({ q: '', cs: false, cur: 0 }), apply: (tr, v) => { const m = tr.getMeta(fkey); return m ? { ...v, ...m } : v; } },
      props: { decorations(state) { const { q, cs, cur } = fkey.getState(state); if (!q) return DecorationSet.empty; const r = findAll(state.doc, q, cs); return DecorationSet.create(state.doc, r.map((x, i) => Decoration.inline(x.from, x.to, { class: i === cur ? 'find cur' : 'find' }))); } },
    })];
  },
});

// ---------- редактор ----------
const insertImageFiles = (files, view) => {
  const imgs = [...files].filter((f) => f.type.startsWith('image/')); if (!imgs.length) return false;
  imgs.forEach((f) => { const r = new FileReader(); r.onload = () => editor.chain().focus().setImage({ src: r.result }).run(); r.readAsDataURL(f); });
  return true;
};
const editor = new Editor({
  element: $('#editor'),
  extensions: [StarterKit, TableKit, Image, TextAlign.configure({ types: ['heading', 'paragraph'] }), Highlight.configure({ multicolor: true }), Subscript, Superscript, TextStyleKit, TaskList, TaskItem.configure({ nested: true }), CharacterCount, Placeholder.configure({ placeholder: 'Начните писать… (Ctrl+K — все команды)' }), Find, Indent, PageBreak],
  content: '',
  editorProps: { handlePaste: (v, e) => insertImageFiles(e.clipboardData?.files || []), handleDrop: (v, e) => insertImageFiles(e.dataTransfer?.files || []) },
  onUpdate: () => { dirty = true; $('#status').textContent = 'Изменено…'; clearTimeout(timer); timer = setTimeout(save, 800); stats(); outlineSoon(); },
  onTransaction: () => syncUI(),
});

const commitPage = (p) => { applyPage(p); if (!cur) return; cur.meta = { ...(cur.meta || {}), page: p }; dirty = true; $('#status').textContent = 'Изменено…'; clearTimeout(timer); timer = setTimeout(save, 800); };
initPage((p) => commitPage(p));

// ---------- панель инструментов ----------
const tb = $('#tb'), tb2 = $('#tb2'), items = [];
const ch = () => editor.chain().focus();
function add(box, name, title, run, active) {
  const b = document.createElement('button'); b.className = 'ib'; b.title = title; b.append(icon(name)); b.onmousedown = (e) => e.preventDefault(); b.onclick = () => run(ch());
  box.append(b); items.push({ b, active }); return b;
}
const sep = (box = tb) => { const s = document.createElement('i'); s.className = 'sep'; box.append(s); };
function sel(id, opts, change, title) {
  const s = document.createElement('select'); s.id = id; s.title = title; opts.forEach(([v, t]) => s.add(new Option(t, v))); s.onchange = () => { change(s.value, ch()); }; tb.append(s); return s;
}
function colorBtn(name, title, apply, def) {
  const w = document.createElement('span'); w.className = 'cl'; w.title = title; w.append(icon(name)); const bar = document.createElement('i'); bar.style.background = def; w.append(bar);
  const inp = document.createElement('input'); inp.type = 'color'; inp.value = def; inp.oninput = () => { bar.style.background = inp.value; apply(ch(), inp.value); }; w.append(inp); tb.append(w);
}
const setBlock = (v, c) => { if (v === 'p') c.setParagraph().run(); else c.setHeading({ level: +v }).run(); };
const blockSel = sel('sBlock', [['p', 'Обычный текст'], ['1', 'Заголовок 1'], ['2', 'Заголовок 2'], ['3', 'Заголовок 3'], ['4', 'Заголовок 4']], setBlock, 'Стиль абзаца');
const fonts = [['', 'Шрифт'], ['Inter, system-ui, sans-serif', 'Системный'], ['Georgia, serif', 'Georgia'], ['"Times New Roman", serif', 'Times New Roman'], ['Arial, Helvetica, sans-serif', 'Arial'], ['"Courier New", monospace', 'Courier New'], ['"Comic Sans MS", cursive', 'Comic Sans']];
const fontSel = sel('sFont', fonts, (v, c) => (v ? c.setFontFamily(v) : c.unsetFontFamily()).run(), 'Шрифт');
const sizeSel = sel('sSize', [['', 'Размер'], ...[10, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72].map((n) => [n + 'px', n])], (v, c) => (v ? c.setFontSize(v) : c.unsetFontSize()).run(), 'Размер шрифта');
const lhSel = sel('sLh', [['', 'Интервал'], ['1', '1.0'], ['1.25', '1.25'], ['1.5', '1.5'], ['2', '2.0'], ['2.5', '2.5']], (v, c) => (v ? c.setLineHeight(v) : c.unsetLineHeight()).run(), 'Межстрочный интервал');

// ---------- стилизованные выпадающие списки ----------
const dds = [];
function makeDD(select, { preview } = {}) {
  select.hidden = true;
  const w = document.createElement('div'); w.className = 'dd'; w.title = select.title;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'dd-btn'; b.onmousedown = (e) => e.preventDefault();
  const lab = document.createElement('span'); b.append(lab, icon('ChevronDown')); w.append(b); select.after(w);
  let pop = null;
  const close = () => { pop?.remove(); pop = null; b.classList.remove('open'); document.removeEventListener('mousedown', outside, true); };
  const outside = (e) => { if (!w.contains(e.target) && !pop?.contains(e.target)) close(); };
  const refresh = () => { const o = select.options[select.selectedIndex]; lab.textContent = o ? o.text : ''; lab.classList.toggle('ph', !select.value && select.options[0]?.value === ''); };
  b.onclick = () => {
    if (pop) return close();
    pop = document.createElement('div'); pop.className = 'dd-pop';
    [...select.options].forEach((o) => {
      const i = document.createElement('div'); i.className = 'dd-i' + (o.value === select.value ? ' sel' : ''); i.textContent = o.text;
      if (preview === 'font' && o.value) i.style.fontFamily = o.value; if (preview === 'block' && /^[1-4]$/.test(o.value)) { i.style.fontWeight = 700; i.style.fontSize = 19 - o.value * 1.5 + 'px'; }
      i.onmousedown = (e) => e.preventDefault(); i.onclick = () => { select.value = o.value; select.dispatchEvent(new Event('change')); refresh(); close(); }; pop.append(i);
    });
    document.body.append(pop); const r = b.getBoundingClientRect(); pop.style.minWidth = r.width + 'px';
    const h = pop.offsetHeight, below = innerHeight - r.bottom - 8;
    pop.style.left = Math.min(r.left, innerWidth - pop.offsetWidth - 8) + 'px';
    if (below >= h || below >= r.top) { pop.style.top = r.bottom + 4 + 'px'; pop.style.maxHeight = Math.max(160, below) + 'px'; } else { pop.style.bottom = innerHeight - r.top + 4 + 'px'; pop.style.maxHeight = r.top - 12 + 'px'; }
    pop.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }); b.classList.add('open'); document.addEventListener('mousedown', outside, true);
  };
  select.addEventListener('keydown', () => {}); refresh(); const d = { refresh }; dds.push(d); return d;
}
makeDD(blockSel, { preview: 'block' }); makeDD(fontSel, { preview: 'font' }); makeDD(sizeSel); makeDD(lhSel);
sep();
let painter = null;
const painterBtn = add(tb, 'Paintbrush', 'Формат по образцу: выделите пример, нажмите, затем выделите текст', () => {
  if (painter) { painter = null; painterBtn.classList.remove('on'); $('#editor').classList.remove('painting'); return; }
  const a = editor.getAttributes('textStyle'), hl = editor.getAttributes('highlight');
  painter = { bold: editor.isActive('bold'), italic: editor.isActive('italic'), underline: editor.isActive('underline'), strike: editor.isActive('strike'), color: a.color, fontFamily: a.fontFamily, fontSize: a.fontSize, hl: editor.isActive('highlight') ? hl.color : null };
  painterBtn.classList.add('on'); $('#editor').classList.add('painting'); toast('Выделите текст, к которому применить формат');
});
document.addEventListener('mouseup', () => {
  if (!painter || editor.state.selection.empty) return; setTimeout(() => {
    if (!painter || editor.state.selection.empty) return; const p = painter; let c = ch().unsetAllMarks();
    if (p.bold) c = c.setBold(); if (p.italic) c = c.setItalic(); if (p.underline) c = c.setUnderline(); if (p.strike) c = c.setStrike();
    if (p.color) c = c.setColor(p.color); if (p.fontFamily) c = c.setFontFamily(p.fontFamily); if (p.fontSize) c = c.setFontSize(p.fontSize); if (p.hl) c = c.setHighlight({ color: p.hl });
    c.run(); painter = null; painterBtn.classList.remove('on'); $('#editor').classList.remove('painting');
  }, 0);
});
add(tb, 'Undo2', 'Отменить (Ctrl+Z)', (c) => c.undo().run()); add(tb, 'Redo2', 'Вернуть (Ctrl+Shift+Z)', (c) => c.redo().run()); sep();
add(tb, 'Bold', 'Жирный (Ctrl+B)', (c) => c.toggleBold().run(), 'bold'); add(tb, 'Italic', 'Курсив (Ctrl+I)', (c) => c.toggleItalic().run(), 'italic');
add(tb, 'Underline', 'Подчёркнутый (Ctrl+U)', (c) => c.toggleUnderline().run(), 'underline'); add(tb, 'Strikethrough', 'Зачёркнутый', (c) => c.toggleStrike().run(), 'strike');
add(tb, 'Subscript', 'Нижний индекс', (c) => c.toggleSubscript().run(), 'subscript'); add(tb, 'Superscript', 'Верхний индекс', (c) => c.toggleSuperscript().run(), 'superscript');
colorBtn('Baseline', 'Цвет текста', (c, v) => c.setColor(v).run(), '#e03131'); colorBtn('Highlighter', 'Выделение цветом', (c, v) => c.setHighlight({ color: v }).run(), '#ffe45c');
add(tb, 'RemoveFormatting', 'Сбросить форматирование', (c) => c.unsetAllMarks().clearNodes().run()); sep();
add(tb, 'AlignLeft', 'По левому краю', (c) => c.setTextAlign('left').run(), ['textAlign', { textAlign: 'left' }]); add(tb, 'AlignCenter', 'По центру', (c) => c.setTextAlign('center').run(), ['textAlign', { textAlign: 'center' }]);
add(tb, 'AlignRight', 'По правому краю', (c) => c.setTextAlign('right').run(), ['textAlign', { textAlign: 'right' }]); add(tb, 'AlignJustify', 'По ширине', (c) => c.setTextAlign('justify').run(), ['textAlign', { textAlign: 'justify' }]); sep();
add(tb, 'List', 'Маркированный список', (c) => c.toggleBulletList().run(), 'bulletList'); add(tb, 'ListOrdered', 'Нумерованный список', (c) => c.toggleOrderedList().run(), 'orderedList');
add(tb, 'ListChecks', 'Список задач', (c) => c.toggleTaskList().run(), 'taskList');
const inList = () => editor.isActive('listItem') || editor.isActive('taskItem');
const indentMore = () => { if (inList()) (editor.isActive('taskItem') ? ch().sinkListItem('taskItem') : ch().sinkListItem('listItem')).run(); else ch().changeIndent(1).run(); };
const indentLess = () => { if (inList()) (editor.isActive('taskItem') ? ch().liftListItem('taskItem') : ch().liftListItem('listItem')).run(); else ch().changeIndent(-1).run(); };
add(tb, 'IndentIncrease', 'Увеличить отступ', indentMore); add(tb, 'IndentDecrease', 'Уменьшить отступ', indentLess); sep();
add(tb, 'Quote', 'Цитата', (c) => c.toggleBlockquote().run(), 'blockquote'); add(tb, 'Code', 'Код (строка)', (c) => c.toggleCode().run(), 'code'); add(tb, 'SquareCode', 'Блок кода', (c) => c.toggleCodeBlock().run(), 'codeBlock');
add(tb, 'Minus', 'Разделитель', (c) => c.setHorizontalRule().run()); add(tb, 'SeparatorHorizontal', 'Разрыв страницы (Ctrl+Enter)', (c) => c.insertPageBreak().run()); sep();
const addLink = () => { const prev = editor.getAttributes('link').href || ''; const u = prompt('Адрес ссылки (пусто — убрать)', prev); if (u === null) return; u ? ch().extendMarkRange('link').setLink({ href: u }).run() : ch().extendMarkRange('link').unsetLink().run(); };
add(tb, 'Link', 'Ссылка (Ctrl+L)', addLink, 'link');
const pickImage = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => insertImageFiles(i.files); i.click(); };
add(tb, 'Image', 'Картинка (можно перетащить или вставить)', pickImage);
const addImgUrl = () => { const u = prompt('Адрес картинки'); if (u) ch().setImage({ src: u }).run(); };
add(tb, 'ImagePlus', 'Картинка по ссылке', addImgUrl);
add(tb, 'Table', 'Вставить таблицу', (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), 'table');
// таблица
const T = (n, t, f) => { add(tb2, n, t, f); };
T('BetweenHorizontalStart', 'Строка выше', (c) => c.addRowBefore().run()); T('BetweenHorizontalEnd', 'Строка ниже', (c) => c.addRowAfter().run()); T('Trash2', 'Удалить строку', (c) => c.deleteRow().run()); sep(tb2);
T('BetweenVerticalStart', 'Столбец слева', (c) => c.addColumnBefore().run()); T('BetweenVerticalEnd', 'Столбец справа', (c) => c.addColumnAfter().run()); T('Delete', 'Удалить столбец', (c) => c.deleteColumn().run()); sep(tb2);
T('Merge', 'Объединить ячейки', (c) => c.mergeCells().run()); T('Split', 'Разделить ячейку', (c) => c.splitCell().run()); T('PanelTop', 'Строка-заголовок', (c) => c.toggleHeaderRow().run()); T('XSquare', 'Удалить таблицу', (c) => c.deleteTable().run());
const tl = document.createElement('span'); tl.textContent = 'Таблица'; tl.style.cssText = 'color:var(--mute);font-size:12px;margin-right:8px'; tb2.prepend(tl);

function syncUI() {
  items.forEach(({ b, active }) => { if (!active) return; b.classList.toggle('on', Array.isArray(active) ? editor.isActive(...active) : editor.isActive(active)); });
  const h = [1, 2, 3, 4].find((l) => editor.isActive('heading', { level: l })); blockSel.value = h ? String(h) : 'p';
  const ts = editor.getAttributes('textStyle'); fontSel.value = fonts.some((f) => f[0] === ts.fontFamily) ? ts.fontFamily || '' : ''; sizeSel.value = [...sizeSel.options].some((o) => o.value === ts.fontSize) ? ts.fontSize || '' : '';
  tb2.hidden = !editor.isActive('table');
  dds.forEach((d) => d.refresh());
}
function stats() {
  const w = editor.storage.characterCount.words(), c = editor.storage.characterCount.characters();
  $('#stats').textContent = `${w} сл. · ${c} симв. · ~${Math.max(1, Math.round(w / 200))} мин чтения`;
}
// структура
let otimer; const outlineSoon = () => { clearTimeout(otimer); otimer = setTimeout(outline, 300); };
function outline() {
  const box = $('#outline'); box.innerHTML = ''; let n = 0;
  editor.state.doc.descendants((node, pos) => { if (node.type.name !== 'heading' || !node.textContent.trim()) return; n++; const d = document.createElement('div'); d.className = 'ol l' + Math.min(node.attrs.level, 3); d.textContent = node.textContent; d.onclick = () => { editor.chain().focus().setTextSelection(pos + 1).scrollIntoView().run(); }; box.append(d); });
  if (!n) box.innerHTML = '<div class="empty">Добавьте заголовки — здесь появится оглавление</div>';
}

// ---------- документы ----------
let docsCache = [];
async function refreshList() {
  docsCache = await api(''); renderList(); return docsCache;
}
function renderList() {
  const q = $('#q').value.trim().toLowerCase(), box = $('#list'); box.innerHTML = '';
  const list = docsCache.filter((d) => !q || (d.title || 'без названия').toLowerCase().includes(q));
  if (!list.length) box.innerHTML = '<div class="empty">Ничего нет</div>';
  list.forEach((d) => {
    const e = document.createElement('div'); e.className = 'item' + (cur && cur.id === d.id ? ' cur' : '');
    e.innerHTML = '<div class="t"><b></b><small></small></div>'; e.querySelector('b').textContent = d.title || 'Без названия'; e.querySelector('small').textContent = new Date(d.updated).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const dup = document.createElement('button'); dup.className = 'ib'; dup.title = 'Дублировать'; dup.append(icon('Copy')); dup.onclick = (ev) => { ev.stopPropagation(); duplicate(d.id); };
    const del = document.createElement('button'); del.className = 'ib'; del.title = 'Удалить'; del.append(icon('Trash2')); del.onclick = async (ev) => { ev.stopPropagation(); if (!confirm('Удалить «' + (d.title || 'Без названия') + '»?')) return; await api('/' + d.id, { method: 'DELETE' }); if (cur?.id === d.id) { cur = null; dirty = false; location.hash = '#/'; } else refreshList(); };
    e.append(dup, del); e.onclick = () => go(d.id); box.append(e);
  });
}
async function open(id) {
  if (dirty) await save();
  cur = await api('/' + id); applyPage(pageOf(cur.meta)); $('#title').value = cur.title; editor.commands.setContent(cur.html, { emitUpdate: false }); dirty = false;
  $('#status').textContent = 'Сохранено'; document.title = (cur.title || 'Без названия') + ' — LocalDocs'; stats(); outline(); renderList(); loadVersions();
}
async function save() {
  if (!cur) return; clearTimeout(timer);
  cur.title = $('#title').value || 'Без названия'; cur.html = editor.getHTML(); document.title = cur.title + ' — LocalDocs';
  const r = await api('/' + cur.id, { method: 'PUT', body: JSON.stringify(cur) });
  dirty = false; $('#status').textContent = 'Сохранено ' + new Date(r.updated).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  const d = docsCache.find((x) => x.id === cur.id); if (d) { d.title = cur.title; d.updated = r.updated; docsCache.sort((a, b) => b.updated - a.updated); renderList(); } else refreshList();
}
async function create(title = '', html = '', nav = true) {
  if (dirty) await save();
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  await api('/' + id, { method: 'PUT', body: JSON.stringify({ title, html, driveId: null }) }); await refreshList(); if (nav) { go(id); if (!title) setTimeout(() => $('#title').focus(), 150); } return id;
}
async function duplicate(id) { const d = await api('/' + id); await create((d.title || 'Без названия') + ' (копия)', d.html, false); renderHome(); toast('Копия создана'); }
const go = (id) => { location.hash = id ? '#/doc/' + id : '#/'; };
async function route() {
  const m = location.hash.match(/^#\/doc\/([\w-]+)/);
  if (m) { if (!cur || cur.id !== m[1]) { const d = await api('/' + m[1]); if (d.error) { location.hash = '#/'; return; } await open(m[1]); } app.classList.remove('home'); $('#home').hidden = true; document.title = (cur.title || 'Без названия') + ' — LocalDocs'; }
  else { if (dirty) await save(); cur = null; app.classList.add('home'); $('#home').hidden = false; document.title = 'LocalDocs'; await refreshList(); renderHome(); }
}
function renderHome() {
  const q = $('#hq').value.trim().toLowerCase(), sort = $('#hsort').value, box = $('#hgrid'); box.innerHTML = '';
  let list = docsCache.filter((d) => !q || (d.title || 'без названия').toLowerCase().includes(q) || (d.preview || '').toLowerCase().includes(q));
  list = [...list].sort((a, b) => sort === 'name' ? (a.title || '').localeCompare(b.title || '', 'ru') : sort === 'old' ? a.updated - b.updated : b.updated - a.updated);
  if (!q) { const a = document.createElement('div'); a.className = 'card add'; a.innerHTML = '<div class="pg"><div></div></div><div><b>&nbsp;</b></div>'; a.querySelector('.pg div').append(icon('FilePlus'), 'Новый документ'); a.onclick = () => create(); box.append(a); }
  if (!list.length && q) box.innerHTML = '<div class="home-empty">Ничего не найдено</div>';
  list.forEach((d) => {
    const e = document.createElement('div'); e.className = 'card';
    e.innerHTML = '<div class="pg"></div><div><b></b><small></small></div><div class="acts"></div>';
    e.querySelector('.pg').textContent = d.preview || 'Пустой документ'; e.querySelector('b').textContent = d.title || 'Без названия';
    const sm = e.querySelector('small'); if (d.driveId) sm.append(icon('Cloud')); sm.append(new Date(d.updated).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' · ' + (d.words || 0) + ' сл.');
    const dup = document.createElement('button'); dup.className = 'ib'; dup.title = 'Дублировать'; dup.append(icon('Copy')); dup.onclick = (ev) => { ev.stopPropagation(); duplicate(d.id); };
    const del = document.createElement('button'); del.className = 'ib'; del.title = 'Удалить'; del.append(icon('Trash2')); del.onclick = async (ev) => { ev.stopPropagation(); if (!confirm('Удалить «' + (d.title || 'Без названия') + '»?')) return; await api('/' + d.id, { method: 'DELETE' }); await refreshList(); renderHome(); };
    e.querySelector('.acts').append(dup, del); e.onclick = () => go(d.id); box.append(e);
  });
}
async function init() { await detect(); if (STATIC) toast('Облачный режим: документы хранятся в этом браузере'); await route(); }
window.addEventListener('hashchange', route);
$('#new').onclick = () => create(); $('#q').oninput = renderList;
$('#logo').onclick = () => go(); $('#hnew').onclick = () => create(); $('#himp').onclick = () => $('#file').click(); $('#hq').oninput = renderHome;
$('#title').oninput = () => { dirty = true; clearTimeout(timer); timer = setTimeout(save, 800); };
$('#title').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); editor.commands.focus('start'); } };
document.querySelectorAll('.tabs button').forEach((b) => b.onclick = () => { document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b)); $('#pDocs').hidden = b.dataset.t !== 'docs'; $('#pOutline').hidden = b.dataset.t !== 'outline'; if (b.dataset.t === 'outline') outline(); });

// ---------- версии ----------
async function loadVersions() {
  if ($('#hist').hidden || !cur) return; const v = await ver('/' + cur.id), box = $('#vlist'); box.innerHTML = '';
  if (!v.length) box.innerHTML = '<div class="empty">Версий пока нет. Они создаются автоматически раз в 5 минут правок.</div>';
  v.forEach((x) => { const e = document.createElement('div'); e.className = 'item'; e.innerHTML = '<div class="t"><b></b><small></small></div>'; e.querySelector('b').textContent = new Date(x.ts).toLocaleString('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); e.querySelector('small').textContent = x.title + ' · ' + Math.round(x.size / 100) / 10 + ' КБ'; e.onclick = () => restore(x.ts); box.append(e); });
}
async function restore(ts) {
  if (!confirm('Восстановить эту версию? Текущая будет сохранена в истории.')) return;
  await save(); await ver('/' + cur.id, { method: 'POST' }); const d = await ver('/' + cur.id + '/' + ts);
  editor.commands.setContent(d.html, { emitUpdate: true }); $('#title').value = d.title; await save(); loadVersions(); toast('Версия восстановлена');
}
$('#saveVer').onclick = async () => { if (!cur) return; await save(); await ver('/' + cur.id, { method: 'POST' }); await loadVersions(); toast('Версия сохранена'); };
const toggleHist = () => { $('#hist').hidden = !$('#hist').hidden; $('#bHist').classList.toggle('on', !$('#hist').hidden); loadVersions(); };

// ---------- найти/заменить ----------
const fq = $('#fq');
const fstate = () => fkey.getState(editor.state);
const fset = (m) => { editor.view.dispatch(editor.state.tr.setMeta(fkey, m)); const r = findAll(editor.state.doc, fstate().q, fstate().cs); $('#fc').textContent = r.length ? `${Math.min(fstate().cur, r.length - 1) + 1}/${r.length}` : '0/0'; return r; };
function fgo(d) { let r = fset({}); if (!r.length) return; const c = (fstate().cur + d + r.length) % r.length; r = fset({ cur: c }); const m = r[c]; editor.chain().setTextSelection({ from: m.from, to: m.to }).scrollIntoView().run(); }
const fupdate = () => { fset({ q: fq.value, cs: $('#fcs').checked, cur: 0 }); const r = findAll(editor.state.doc, fq.value, $('#fcs').checked); if (r.length) { const m = r[0]; editor.chain().setTextSelection({ from: m.from, to: m.to }).scrollIntoView().run(); fq.focus(); } };
function openFind() { const s = editor.state.selection; if (!s.empty) fq.value = editor.state.doc.textBetween(s.from, s.to); $('#find').hidden = false; fq.focus(); fq.select(); if (fq.value) fupdate(); }
function closeFind() { $('#find').hidden = true; fset({ q: '' }); editor.commands.focus(); }
fq.oninput = fupdate; $('#fcs').onchange = fupdate; $('#fnext').onclick = () => fgo(1); $('#fprev').onclick = () => fgo(-1); $('#fclose').onclick = closeFind;
fq.onkeydown = (e) => { if (e.key === 'Enter') fgo(e.shiftKey ? -1 : 1); if (e.key === 'Escape') closeFind(); };
$('#frep').onclick = () => { const r = findAll(editor.state.doc, fstate().q, fstate().cs); if (!r.length) return; const m = r[Math.min(fstate().cur, r.length - 1)]; editor.view.dispatch(editor.state.tr.insertText($('#fr').value, m.from, m.to)); fset({}); };
$('#frall').onclick = () => { const r = findAll(editor.state.doc, fstate().q, fstate().cs); if (!r.length) return; const tr = editor.state.tr; r.reverse().forEach((m) => tr.insertText($('#fr').value, m.from, m.to)); editor.view.dispatch(tr); fset({ cur: 0 }); toast(`Заменено: ${r.length}`); };

// ---------- экспорт / импорт ----------
const download = (name, data, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
const fname = () => ($('#title').value || 'Документ').replace(/[\\/:*?"<>|]/g, '_');
const fullHtml = () => `<!doctype html><html><head><meta charset="utf-8"><title>${esc($('#title').value)}</title></head><body>${editor.getHTML()}</body></html>`;
function toMd(node) {
  const kids = (n) => [...n.childNodes].map(toMd).join('');
  if (node.nodeType === 3) return node.textContent;
  const t = node.tagName?.toLowerCase();
  switch (t) {
    case 'h1': case 'h2': case 'h3': case 'h4': return '#'.repeat(+t[1]) + ' ' + kids(node) + '\n\n';
    case 'p': return kids(node) + '\n\n';
    case 'strong': return '**' + kids(node) + '**'; case 'em': return '*' + kids(node) + '*'; case 's': return '~~' + kids(node) + '~~';
    case 'code': return '`' + kids(node) + '`'; case 'pre': return '```\n' + node.textContent + '\n```\n\n'; case 'hr': return '---\n\n';
    case 'a': return `[${kids(node)}](${node.getAttribute('href')})`; case 'img': return `![](${node.getAttribute('src')})`;
    case 'br': return '\n'; case 'blockquote': return kids(node).trim().split('\n').map((l) => '> ' + l).join('\n') + '\n\n';
    case 'ul': if (node.dataset.type === 'taskList') return [...node.children].map((li) => `- [${li.dataset.checked === 'true' ? 'x' : ' '}] ` + li.textContent.trim()).join('\n') + '\n\n'; return [...node.children].map((li) => '- ' + toMd(li).trim().replace(/\n+/g, '\n  ')).join('\n') + '\n\n';
    case 'ol': return [...node.children].map((li, i) => `${i + 1}. ` + toMd(li).trim().replace(/\n+/g, '\n   ')).join('\n') + '\n\n';
    case 'table': { const rows = [...node.querySelectorAll('tr')].map((r) => '| ' + [...r.children].map((c) => c.textContent.trim().replace(/\|/g, '\\|')).join(' | ') + ' |'); if (rows.length) rows.splice(1, 0, '|' + ' --- |'.repeat(node.querySelector('tr')?.children.length || 1)); return rows.join('\n') + '\n\n'; }
    default: return kids(node);
  }
}
const exporters = [
  ['FileText', 'DOCX (Word)', async () => { toast('Готовлю DOCX…'); const { default: h } = await import('html-to-docx'); download(fname() + '.docx', await h(fullHtml(), null, { table: { row: { cantSplit: true } }, footer: false, pageNumber: false }), ''); }],
  ['FileType', 'PDF (печать)', () => window.print()],
  ['Hash', 'Markdown', () => { const d = document.createElement('div'); d.innerHTML = editor.getHTML(); download(fname() + '.md', toMd(d).trim() + '\n', 'text/markdown'); }],
  ['Code', 'HTML', () => download(fname() + '.html', fullHtml(), 'text/html')],
  ['AlignLeft', 'Простой текст', () => download(fname() + '.txt', editor.getText({ blockSeparator: '\n\n' }), 'text/plain')],
  ['Braces', 'Резервная копия (JSON)', () => download(fname() + '.json', JSON.stringify(cur), 'application/json')],
];
const em = $('#expMenu'); exporters.forEach(([ic, t, fn]) => { const b = document.createElement('button'); b.append(icon(ic), t); b.onclick = () => { em.classList.remove('open'); fn(); }; em.append(b); });
$('#bExp').onclick = (e) => { e.stopPropagation(); em.classList.toggle('open'); }; document.addEventListener('click', () => em.classList.remove('open'));
$('#imp').onclick = () => $('#file').click();
$('#file').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; const ext = f.name.split('.').pop().toLowerCase(), title = f.name.replace(/\.[^.]+$/, ''); let html;
  try {
    if (ext === 'docx') { const m = await import('mammoth/mammoth.browser'); html = (await (m.default || m).convertToHtml({ arrayBuffer: await f.arrayBuffer() })).value; }
    else { const t = await f.text(); html = ext === 'md' || ext === 'markdown' ? marked.parse(t) : ext === 'txt' ? t.split(/\n{2,}/).map((p) => '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>').join('') : new DOMParser().parseFromString(t, 'text/html').body.innerHTML; }
    await create(title, html); toast('Импортировано: ' + f.name);
  } catch (err) { toast('Не удалось импортировать: ' + err.message); }
};
document.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
document.addEventListener('drop', async (e) => { const f = e.dataTransfer?.files?.[0]; if (f && !f.type.startsWith('image/') && /\.(md|markdown|txt|html?|docx)$/i.test(f.name)) { e.preventDefault(); $('#file').onchange({ target: { files: [f], value: '' } }); } });

// ---------- Google Drive ----------
$('#origin').textContent = location.origin;
$('#settings').onclick = () => { $('#cid').value = localStorage.gClientId || ''; $('#dlg').showModal(); };
$('#save').onclick = () => { localStorage.gClientId = $('#cid').value.trim(); };
let token = null, tokenExp = 0;
function gToken() {
  return new Promise((ok, no) => {
    if (token && Date.now() < tokenExp) return ok(token);
    const go = () => google.accounts.oauth2.initTokenClient({ client_id: localStorage.gClientId, scope: 'https://www.googleapis.com/auth/drive.file', callback: (r) => r.error ? no(new Error(r.error)) : (token = r.access_token, tokenExp = Date.now() + (r.expires_in - 60) * 1000, ok(token)) }).requestAccessToken();
    if (window.google?.accounts) return go();
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = go; s.onerror = () => no(new Error('Не загрузился Google-скрипт (нет сети?)')); document.head.append(s);
  });
}
async function toDrive() {
  if (!cur) return;
  if (!localStorage.gClientId) { toast('Сначала укажите Client ID'); return $('#settings').click(); }
  try {
    await save(); $('#status').textContent = 'Загрузка в Drive…';
    const t = await gToken(), name = cur.title || 'Без названия', b = 'ld' + Date.now();
    const meta = cur.driveId ? { name } : { name, mimeType: 'application/vnd.google-apps.document' };
    const body = `--${b}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n${fullHtml()}\r\n--${b}--`;
    const url = 'https://www.googleapis.com/upload/drive/v3/files' + (cur.driveId ? '/' + cur.driveId : '') + '?uploadType=multipart&fields=id,webViewLink';
    const r = await fetch(url, { method: cur.driveId ? 'PATCH' : 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'multipart/related; boundary=' + b }, body });
    const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
    cur.driveId = j.id; await save(); $('#status').textContent = 'В Drive ✓'; if (confirm('Загружено в Google Drive. Открыть?')) window.open(j.webViewLink, '_blank');
  } catch (e) { $('#status').textContent = 'Ошибка Drive'; toast('Drive: ' + e.message); }
}
$('#drive').onclick = toDrive;

// ---------- вид ----------
const app = $('#app');
const themes = ['light', 'dark', 'sepia'], tIcons = { light: 'Sun', dark: 'Moon', sepia: 'Coffee' }, tNames = { light: 'Светлая', dark: 'Тёмная', sepia: 'Сепия' };
function setTheme(t) { localStorage.theme = t; document.documentElement.dataset.theme = t; setIcon($('#bTheme'), tIcons[t]); $('#bTheme').title = 'Тема: ' + tNames[t]; }
const nextTheme = () => { setTheme(themes[(themes.indexOf(localStorage.theme || 'light') + 1) % 3]); toast('Тема: ' + tNames[localStorage.theme]); };
const toggleSide = () => { app.classList.toggle('nosid'); localStorage.nosid = app.classList.contains('nosid') ? '1' : ''; };
const toggleFocus = () => { app.classList.toggle('focus'); $('#bFocus').classList.toggle('on', app.classList.contains('focus')); if (app.classList.contains('focus')) toast('Режим фокуса. Esc или Ctrl+Shift+F — выйти'); };
function setZoom(v) { v = Math.max(60, Math.min(160, v)); $('#zoom').value = v; $('#zv').textContent = v + '%'; $('#editor').style.zoom = v / 100; if ($('#ruler')) $('#ruler').style.zoom = v / 100; localStorage.zoom = v; }
function setMode(m) { app.classList.toggle('wide', m === 'wide'); $('#mode').value = m; localStorage.mode = m; modeDD?.refresh(); }
const modeDD = makeDD($('#mode')); const sortDD = makeDD($('#hsort')); $('#hsort').onchange = renderHome;
modeDD.refresh();
$('#zoom').oninput = (e) => setZoom(+e.target.value); $('#mode').onchange = (e) => setMode(e.target.value);
$('#bTheme').onclick = nextTheme; $('#toggleSide').onclick = toggleSide; $('#bFocus').onclick = toggleFocus; $('#bHist').onclick = toggleHist; $('#bFind').onclick = openFind;
setIcon($('#toggleSide'), 'PanelLeft'); setIcon($('#bFind'), 'Search'); setIcon($('#bHist'), 'History'); setIcon($('#bFocus'), 'Maximize2'); setIcon($('#bPal'), 'Command'); setIcon($('#bExp'), 'Download', 'Экспорт'); setIcon($('#drive'), 'Cloud', 'В Google Drive');
setIcon($('#hnew'), 'FilePlus', 'Новый документ'); setIcon($('#himp'), 'Upload', 'Импорт'); setIcon($('#imp'), 'Upload', 'Импорт'); setIcon($('#settings'), 'Settings', 'Drive'); setIcon($('#fprev'), 'ChevronUp'); setIcon($('#fnext'), 'ChevronDown'); setIcon($('#fclose'), 'X');
setTheme(localStorage.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')); setZoom(+localStorage.zoom || 100); setMode(localStorage.mode || 'page'); if (localStorage.nosid) app.classList.add('nosid');

// ---------- палитра команд ----------
const cmds = [
  ['Главная (список документов)', '', () => go()], ['Новый документ', '', () => create()], ['Найти и заменить', 'Ctrl+F', openFind], ['История версий', '', toggleHist], ['Сохранить версию', '', () => $('#saveVer').click()],
  ['Режим фокуса', 'Ctrl+Shift+F', toggleFocus], ['Сменить тему', '', nextTheme], ['Скрыть/показать боковую панель', 'Ctrl+\\', toggleSide],
  ['Широкий режим / страница', '', () => setMode(app.classList.contains('wide') ? 'page' : 'wide')], ['Увеличить масштаб', '', () => setZoom(+$('#zoom').value + 10)], ['Уменьшить масштаб', '', () => setZoom(+$('#zoom').value - 10)],
  ['Импорт файла (.docx .md .html .txt)', '', () => $('#file').click()], ['Загрузить в Google Drive', '', toDrive], ['Настройки Google Drive', '', () => $('#settings').click()], ['Дублировать документ', '', () => cur && duplicate(cur.id)],
  ...exporters.map(([, t, fn]) => ['Экспорт: ' + t, '', fn]),
  ['Заголовок 1', '', () => ch().setHeading({ level: 1 }).run()], ['Заголовок 2', '', () => ch().setHeading({ level: 2 }).run()], ['Заголовок 3', '', () => ch().setHeading({ level: 3 }).run()], ['Обычный текст', '', () => ch().setParagraph().run()],
  ['Маркированный список', '', () => ch().toggleBulletList().run()], ['Нумерованный список', '', () => ch().toggleOrderedList().run()], ['Список задач', '', () => ch().toggleTaskList().run()],
  ['Таблица 3×3', '', () => ch().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()], ['Таблица 5×5', '', () => ch().insertTable({ rows: 5, cols: 5, withHeaderRow: true }).run()],
  ['Цитата', '', () => ch().toggleBlockquote().run()], ['Блок кода', '', () => ch().toggleCodeBlock().run()], ['Разделитель', '', () => ch().setHorizontalRule().run()],
  ['Вставить картинку', '', pickImage], ['Вставить ссылку', 'Ctrl+L', addLink], ['Вставить дату', '', () => ch().insertContent(new Date().toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' })).run()],
  ['Вставить оглавление', '', () => { const li = []; editor.state.doc.descendants((n) => { if (n.type.name === 'heading') li.push('<li>' + esc(n.textContent) + '</li>'); }); ch().insertContent('<h2>Оглавление</h2><ul>' + li.join('') + '</ul>').run(); }],
  ['Выровнять по центру', '', () => ch().setTextAlign('center').run()], ['Выровнять по ширине', '', () => ch().setTextAlign('justify').run()], ['Сбросить форматирование', '', () => ch().unsetAllMarks().clearNodes().run()],
  ['Выделить всё', '', () => ch().selectAll().run()], ['Напечатать', 'Ctrl+P', () => window.print()],
];
let psel = 0, pvis = [];
function renderPal() {
  const q = $('#pi').value.toLowerCase(); pvis = cmds.filter((c) => c[0].toLowerCase().includes(q)); psel = Math.min(psel, Math.max(0, pvis.length - 1)); const box = $('#pl'); box.innerHTML = '';
  pvis.forEach((c, i) => { const d = document.createElement('div'); if (i === psel) d.className = 'sel'; d.innerHTML = '<span></span><small></small>'; d.firstChild.textContent = c[0]; d.lastChild.textContent = c[1]; d.onclick = () => runPal(i); box.append(d); });
  box.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
}
function runPal(i) { const c = pvis[i]; closePal(); if (c) setTimeout(c[2], 0); }
function openPal() { $('#pal').hidden = false; $('#pi').value = ''; psel = 0; renderPal(); $('#pi').focus(); }
function closePal() { $('#pal').hidden = true; editor.commands.focus(); }
$('#bPal').onclick = openPal; $('#pi').oninput = () => { psel = 0; renderPal(); };
$('#pi').onkeydown = (e) => { if (e.key === 'ArrowDown') { psel = (psel + 1) % pvis.length; renderPal(); e.preventDefault(); } else if (e.key === 'ArrowUp') { psel = (psel - 1 + pvis.length) % pvis.length; renderPal(); e.preventDefault(); } else if (e.key === 'Enter') runPal(psel); else if (e.key === 'Escape') closePal(); };
$('#pal').onmousedown = (e) => { if (e.target.id === 'pal') closePal(); };

// ---------- горячие клавиши ----------
document.addEventListener('keydown', (e) => {
  const m = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if (m && k === 'k') { e.preventDefault(); openPal(); }
  else if (m && k === 'f' && !e.shiftKey) { e.preventDefault(); openFind(); }
  else if (m && e.shiftKey && k === 'f') { e.preventDefault(); toggleFocus(); }
  else if (m && k === 's') { e.preventDefault(); save().then(() => toast('Сохранено')); }
  else if (m && k === 'l') { e.preventDefault(); addLink(); }
  else if (m && k === 'n' && !e.shiftKey && e.altKey) { e.preventDefault(); create(); }
  else if (m && k === '\\') { e.preventDefault(); toggleSide(); }
  else if (e.key === 'Escape' && app.classList.contains('focus')) toggleFocus();
});
window.addEventListener('beforeunload', () => { if (dirty && cur && !STATIC) { cur.title = $('#title').value; cur.html = editor.getHTML(); fetch('/api/docs/' + cur.id, { method: 'PUT', body: JSON.stringify(cur), keepalive: true }); } });

// ---------- строка меню ----------
function changeCase(kind) {
  const { from, to, empty } = editor.state.selection; if (empty) return toast('Сначала выделите текст');
  const tr = editor.state.tr, parts = [];
  editor.state.doc.nodesBetween(from, to, (n, pos) => { if (!n.isText) return; const a = Math.max(from, pos), b = Math.min(to, pos + n.nodeSize); parts.push([a, b, n.text.slice(a - pos, b - pos)]); });
  parts.reverse().forEach(([a, b, t]) => tr.insertText(kind === 'up' ? t.toUpperCase() : kind === 'low' ? t.toLowerCase() : t.toLowerCase().replace(/(^|[\s\-"«(])(\p{L})/gu, (x, p, c) => p + c.toUpperCase()), a, b));
  editor.view.dispatch(tr);
}
const pasteText = () => navigator.clipboard.readText().then((t) => ch().insertContent(t.split(/\n{2,}/).map((p) => '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>').join('')).run()).catch(() => toast('Нет доступа к буферу обмена'));
const inTable = () => editor.isActive('table');
const delDoc = async () => { if (!cur || !confirm('Удалить «' + (cur.title || 'Без названия') + '»?')) return; const id = cur.id; dirty = false; await api('/' + id, { method: 'DELETE' }); cur = null; location.hash = '#/'; };
const spell = () => localStorage.spell !== '0';
const setSpell = (on) => { localStorage.spell = on ? '1' : '0'; editor.view.dom.setAttribute('spellcheck', on ? 'true' : 'false'); };
setSpell(spell());
const toggleMarks = () => app.classList.toggle('marks');
const showOutline = () => { app.classList.remove('nosid'); document.querySelector('.tabs button[data-t=outline]').click(); };
const lh = (v) => () => ch().setLineHeight(v).run();
const run = (f) => () => f(ch());
const tbl = (f) => ({ off: () => !inTable(), run: () => f(ch()) });
buildMenubar($('#menubar'), [
  ['Файл', () => [
    { t: 'Новый документ', run: () => create() }, { t: 'Все документы', run: () => go() }, { t: 'Импорт файла…', run: () => $('#file').click() }, { t: 'Создать копию', run: () => cur && duplicate(cur.id) }, '-',
    ...exporters.map(([, t, fn]) => ({ t: 'Скачать: ' + t, run: fn })), '-',
    { t: 'Загрузить в Google Drive', run: toDrive }, { t: 'Настройки Google Drive…', run: () => $('#settings').click() }, '-',
    { t: 'История версий', run: toggleHist }, { t: 'Сохранить версию', run: () => $('#saveVer').click() }, '-',
    { t: 'Параметры страницы…', run: () => pageDialog(getPage(), commitPage) }, { t: 'Печать', k: 'Ctrl+P', run: () => window.print() }, '-',
    { t: 'Удалить документ', run: delDoc }] ],
  ['Правка', () => [
    { t: 'Отменить', k: 'Ctrl+Z', run: run((c) => c.undo().run()) }, { t: 'Повторить', k: 'Ctrl+Shift+Z', run: run((c) => c.redo().run()) }, '-',
    { t: 'Вырезать', k: 'Ctrl+X', run: () => { editor.commands.focus(); document.execCommand('cut'); } }, { t: 'Копировать', k: 'Ctrl+C', run: () => { editor.commands.focus(); document.execCommand('copy'); } },
    { t: 'Вставить как простой текст', run: pasteText }, { t: 'Выделить всё', k: 'Ctrl+A', run: run((c) => c.selectAll().run()) }, '-',
    { t: 'Найти и заменить…', k: 'Ctrl+F', run: openFind }] ],
  ['Вид', () => [
    { t: 'Линейка', chk: rulerOn, run: () => setRuler(!rulerOn()) }, { t: 'Непечатаемые символы', chk: () => app.classList.contains('marks'), run: toggleMarks },
    { t: 'Режим фокуса', k: 'Ctrl+Shift+F', run: toggleFocus }, { t: 'Широкий режим (без страниц)', chk: () => app.classList.contains('wide'), run: () => setMode(app.classList.contains('wide') ? 'page' : 'wide') }, '-',
    { t: 'Структура документа', run: showOutline }, { t: 'Боковая панель', k: 'Ctrl+\\', run: toggleSide }, '-',
    { t: 'Масштаб +', run: () => setZoom(+$('#zoom').value + 10) }, { t: 'Масштаб −', run: () => setZoom(+$('#zoom').value - 10) }, { t: 'Масштаб 100%', run: () => setZoom(100) }, '-',
    ...themes.map((t) => ({ t: 'Тема: ' + tNames[t], chk: () => (localStorage.theme || 'light') === t, run: () => setTheme(t) }))] ],
  ['Вставка', () => [
    { t: 'Картинка с компьютера…', run: pickImage }, { t: 'Картинка по ссылке…', run: addImgUrl }, { t: 'Таблица…', run: () => tableDialog((r, c, hh) => ch().insertTable({ rows: r, cols: c, withHeaderRow: hh }).run()) }, '-',
    { t: 'Ссылка…', k: 'Ctrl+L', run: addLink }, { t: 'Горизонтальная линия', run: run((c) => c.setHorizontalRule().run()) }, { t: 'Разрыв страницы', k: 'Ctrl+Enter', run: run((c) => c.insertPageBreak().run()) }, '-',
    { t: 'Специальные символы…', run: () => charsDialog((c) => ch().insertContent(c).run()) }, { t: 'Сегодняшняя дата', run: () => ch().insertContent(new Date().toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' })).run() },
    { t: 'Список задач', run: run((c) => c.toggleTaskList().run()) }, { t: 'Блок кода', run: run((c) => c.toggleCodeBlock().run()) }, { t: 'Цитата', run: run((c) => c.toggleBlockquote().run()) }, '-',
    { t: 'Номера страниц: внизу справа', chk: () => getPage().pn === 'right', run: () => commitPage({ ...getPage(), pn: 'right' }) }, { t: 'Номера страниц: внизу по центру', chk: () => getPage().pn === 'center', run: () => commitPage({ ...getPage(), pn: 'center' }) }, { t: 'Без номеров страниц', chk: () => getPage().pn === 'none', run: () => commitPage({ ...getPage(), pn: 'none' }) },
    { t: 'Колонтитулы…', run: () => pageDialog(getPage(), commitPage) }, { t: 'Оглавление', run: () => cmds.find((c) => c[0] === 'Вставить оглавление')[2]() }] ],
  ['Формат', () => [
    { t: 'Жирный', k: 'Ctrl+B', chk: () => editor.isActive('bold'), run: run((c) => c.toggleBold().run()) }, { t: 'Курсив', k: 'Ctrl+I', chk: () => editor.isActive('italic'), run: run((c) => c.toggleItalic().run()) },
    { t: 'Подчёркнутый', k: 'Ctrl+U', chk: () => editor.isActive('underline'), run: run((c) => c.toggleUnderline().run()) }, { t: 'Зачёркнутый', chk: () => editor.isActive('strike'), run: run((c) => c.toggleStrike().run()) },
    { t: 'Верхний индекс', run: run((c) => c.toggleSuperscript().run()) }, { t: 'Нижний индекс', run: run((c) => c.toggleSubscript().run()) }, '-',
    { t: 'Обычный текст', run: run((c) => c.setParagraph().run()) }, ...[1, 2, 3, 4].map((n) => ({ t: 'Заголовок ' + n, k: 'Ctrl+Alt+' + n, run: run((c) => c.setHeading({ level: n }).run()) })), '-',
    { t: 'По левому краю', run: run((c) => c.setTextAlign('left').run()) }, { t: 'По центру', run: run((c) => c.setTextAlign('center').run()) }, { t: 'По правому краю', run: run((c) => c.setTextAlign('right').run()) }, { t: 'По ширине', run: run((c) => c.setTextAlign('justify').run()) }, '-',
    { t: 'Интервал 1.0', run: lh('1') }, { t: 'Интервал 1.15', run: lh('1.15') }, { t: 'Интервал 1.5', run: lh('1.5') }, { t: 'Интервал 2.0', run: lh('2') }, '-',
    { t: 'Увеличить отступ', run: indentMore }, { t: 'Уменьшить отступ', run: indentLess }, { t: 'Отступ первой строки', run: run((c) => c.toggleFirstLine().run()) }, '-',
    { t: 'Маркированный список', run: run((c) => c.toggleBulletList().run()) }, { t: 'Нумерованный список', run: run((c) => c.toggleOrderedList().run()) }, '-',
    { t: 'ВСЕ ПРОПИСНЫЕ', run: () => changeCase('up') }, { t: 'все строчные', run: () => changeCase('low') }, { t: 'Каждое Слово С Заглавной', run: () => changeCase('title') }, '-',
    { t: 'Очистить форматирование', run: run((c) => c.unsetAllMarks().clearNodes().run()) }] ],
  ['Таблица', () => [
    { t: 'Вставить таблицу…', run: () => tableDialog((r, c, hh) => ch().insertTable({ rows: r, cols: c, withHeaderRow: hh }).run()) }, '-',
    { t: 'Строка выше', ...tbl((c) => c.addRowBefore().run()) }, { t: 'Строка ниже', ...tbl((c) => c.addRowAfter().run()) }, { t: 'Столбец слева', ...tbl((c) => c.addColumnBefore().run()) }, { t: 'Столбец справа', ...tbl((c) => c.addColumnAfter().run()) }, '-',
    { t: 'Удалить строку', ...tbl((c) => c.deleteRow().run()) }, { t: 'Удалить столбец', ...tbl((c) => c.deleteColumn().run()) }, { t: 'Удалить таблицу', ...tbl((c) => c.deleteTable().run()) }, '-',
    { t: 'Объединить ячейки', ...tbl((c) => c.mergeCells().run()) }, { t: 'Разделить ячейку', ...tbl((c) => c.splitCell().run()) }, { t: 'Строка-заголовок', ...tbl((c) => c.toggleHeaderRow().run()) }] ],
  ['Инструменты', () => [
    { t: 'Статистика…', k: 'Ctrl+Shift+C', run: () => statsDialog(editor, dims(getPage()).h) }, { t: 'Проверка орфографии', chk: spell, run: () => setSpell(!spell()) }, '-',
    { t: 'Панель команд…', k: 'Ctrl+K', run: openPal }, { t: 'Параметры страницы…', run: () => pageDialog(getPage(), commitPage) }] ],
  ['Справка', () => [{ t: 'Горячие клавиши', run: shortcutsDialog }, { t: 'О программе', run: () => modal('LocalDocs', Object.assign(document.createElement('p'), { textContent: 'Локальный редактор документов. Файлы хранятся на вашем компьютере (или в браузере в облачном режиме), экспорт в DOCX/PDF/MD, выгрузка в Google Drive.' })) }]],
]);
document.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey; if (!mod) return;
  if (e.shiftKey && e.key.toLowerCase() === 'c') { e.preventDefault(); statsDialog(editor, dims(getPage()).h); }
});
setRuler(rulerOn());
stats(); syncUI(); init();
