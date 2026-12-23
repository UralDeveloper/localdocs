import './style.css';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import TextAlign from '@tiptap/extension-text-align';

const $ = (s) => document.querySelector(s);
const api = (p, o) => fetch('/api/docs' + p, o).then((r) => r.json());
let cur = null, timer = null, dirty = false;

const editor = new Editor({
  element: $('#editor'),
  extensions: [StarterKit, TableKit, Image, TextAlign.configure({ types: ['heading', 'paragraph'] })],
  content: '',
  onUpdate: () => { dirty = true; $('#status').textContent = 'Изменено…'; clearTimeout(timer); timer = setTimeout(save, 800); },
  onSelectionUpdate: renderBar, onTransaction: renderBar,
});

const btns = [
  ['B', (c) => c.toggleBold(), 'bold'], ['I', (c) => c.toggleItalic(), 'italic'], ['U', (c) => c.toggleUnderline(), 'underline'], ['S', (c) => c.toggleStrike(), 'strike'],
  ['H1', (c) => c.toggleHeading({ level: 1 }), ['heading', { level: 1 }]], ['H2', (c) => c.toggleHeading({ level: 2 }), ['heading', { level: 2 }]], ['H3', (c) => c.toggleHeading({ level: 3 }), ['heading', { level: 3 }]],
  ['• Список', (c) => c.toggleBulletList(), 'bulletList'], ['1. Список', (c) => c.toggleOrderedList(), 'orderedList'],
  ['❝', (c) => c.toggleBlockquote(), 'blockquote'], ['</>', (c) => c.toggleCodeBlock(), 'codeBlock'],
  ['⇤', (c) => c.setTextAlign('left')], ['↔', (c) => c.setTextAlign('center')], ['⇥', (c) => c.setTextAlign('right')],
  ['Ссылка', (c) => { const u = prompt('URL (пусто — убрать)'); return u ? c.setLink({ href: u }) : c.unsetLink(); }, 'link'],
  ['Таблица', (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })],
  ['+строка', (c) => c.addRowAfter()], ['+столбец', (c) => c.addColumnAfter()], ['−таблица', (c) => c.deleteTable()],
  ['Картинка', () => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => { const r = new FileReader(); r.onload = () => editor.chain().focus().setImage({ src: r.result }).run(); r.readAsDataURL(i.files[0]); }; i.click(); return null; }],
  ['↶', (c) => c.undo()], ['↷', (c) => c.redo()],
];
const bar = $('#bar');
btns.forEach(([label, fn, active], i) => { const b = document.createElement('button'); b.textContent = label; b.dataset.i = i; b.onmousedown = (e) => e.preventDefault(); b.onclick = () => { const c = fn(editor.chain().focus()); if (c) c.run(); }; bar.append(b); });
function renderBar() { [...bar.children].forEach((b, i) => { const a = btns[i][2]; b.classList.toggle('on', !!a && (Array.isArray(a) ? editor.isActive(...a) : editor.isActive(a))); }); }

async function refreshList() {
  const list = await api('');
  $('#list').innerHTML = '';
  list.forEach((d) => { const e = document.createElement('div'); e.className = 'item' + (cur && cur.id === d.id ? ' cur' : ''); e.innerHTML = `<span></span><i title="Удалить">✕</i>`; e.firstChild.textContent = d.title || 'Без названия'; e.onclick = () => open(d.id); e.lastChild.onclick = async (ev) => { ev.stopPropagation(); if (confirm('Удалить документ?')) { await api('/' + d.id, { method: 'DELETE' }); if (cur?.id === d.id) { cur = null; await init(); } else refreshList(); } }; $('#list').append(e); });
  return list;
}
async function open(id) {
  if (dirty) await save();
  cur = await api('/' + id);
  $('#title').value = cur.title; editor.commands.setContent(cur.html, false); dirty = false; $('#status').textContent = 'Сохранено'; refreshList();
}
async function save() {
  if (!cur) return; clearTimeout(timer);
  cur.title = $('#title').value || 'Без названия'; cur.html = editor.getHTML();
  const r = await api('/' + cur.id, { method: 'PUT', body: JSON.stringify(cur) });
  dirty = false; $('#status').textContent = 'Сохранено ' + new Date(r.updated).toLocaleTimeString(); refreshList();
}
async function create() {
  if (dirty) await save();
  const id = Date.now().toString(36); cur = { id, title: '', html: '', driveId: null };
  await api('/' + id, { method: 'PUT', body: JSON.stringify(cur) }); await open(id); $('#title').focus();
}
async function init() { const l = await refreshList(); l.length ? open(l[0].id) : create(); }
$('#new').onclick = create;
$('#title').oninput = () => { dirty = true; clearTimeout(timer); timer = setTimeout(save, 800); };

// ---------- экспорт ----------
const download = (name, data, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
const fullHtml = () => `<!doctype html><html><head><meta charset="utf-8"><title>${$('#title').value}</title></head><body>${editor.getHTML()}</body></html>`;
function toMd(node) {
  const kids = (n) => [...n.childNodes].map(toMd).join('');
  if (node.nodeType === 3) return node.textContent;
  const t = node.tagName?.toLowerCase();
  switch (t) {
    case 'h1': case 'h2': case 'h3': return '#'.repeat(+t[1]) + ' ' + kids(node) + '\n\n';
    case 'p': return kids(node) + '\n\n';
    case 'strong': return '**' + kids(node) + '**'; case 'em': return '*' + kids(node) + '*'; case 's': return '~~' + kids(node) + '~~';
    case 'code': return '`' + kids(node) + '`'; case 'pre': return '```\n' + node.textContent + '\n```\n\n';
    case 'a': return `[${kids(node)}](${node.getAttribute('href')})`; case 'img': return `![](${node.getAttribute('src')})`;
    case 'br': return '\n'; case 'blockquote': return kids(node).trim().split('\n').map((l) => '> ' + l).join('\n') + '\n\n';
    case 'ul': return [...node.children].map((li) => '- ' + toMd(li).trim()).join('\n') + '\n\n';
    case 'ol': return [...node.children].map((li, i) => `${i + 1}. ` + toMd(li).trim()).join('\n') + '\n\n';
    case 'table': { const rows = [...node.querySelectorAll('tr')].map((r) => '| ' + [...r.children].map((c) => c.textContent.trim().replace(/\|/g, '\\|')).join(' | ') + ' |'); if (rows.length) rows.splice(1, 0, '|' + ' --- |'.repeat((node.querySelector('tr')?.children.length) || 1)); return rows.join('\n') + '\n\n'; }
    default: return kids(node);
  }
}
$('#exp').onchange = async (e) => {
  const v = e.target.value; e.target.value = ''; if (!v || !cur) return;
  const name = ($('#title').value || 'Документ').replace(/[\\/:*?"<>|]/g, '_');
  if (v === 'html') download(name + '.html', fullHtml(), 'text/html');
  if (v === 'md') { const d = document.createElement('div'); d.innerHTML = editor.getHTML(); download(name + '.md', toMd(d).trim() + '\n', 'text/markdown'); }
  if (v === 'pdf') window.print();
  if (v === 'docx') { const { default: h } = await import('html-to-docx'); download(name + '.docx', await h(fullHtml(), null, { table: { row: { cantSplit: true } }, footer: false, pageNumber: false }), ''); }
};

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
$('#drive').onclick = async () => {
  if (!cur) return;
  if (!localStorage.gClientId) { alert('Сначала укажите Client ID (⚙ Google Drive)'); return $('#settings').click(); }
  try {
    await save(); $('#status').textContent = 'Загрузка в Drive…';
    const t = await gToken(), name = cur.title || 'Без названия', b = 'ld' + Date.now();
    const meta = cur.driveId ? { name } : { name, mimeType: 'application/vnd.google-apps.document' };
    const body = `--${b}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n${fullHtml()}\r\n--${b}--`;
    const url = 'https://www.googleapis.com/upload/drive/v3/files' + (cur.driveId ? '/' + cur.driveId : '') + '?uploadType=multipart&fields=id,webViewLink';
    const r = await fetch(url, { method: cur.driveId ? 'PATCH' : 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'multipart/related; boundary=' + b }, body });
    const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
    cur.driveId = j.id; await save(); $('#status').textContent = 'В Drive ✓';
    if (confirm('Загружено в Google Drive. Открыть?')) window.open(j.webViewLink, '_blank');
  } catch (e) { $('#status').textContent = 'Ошибка Drive'; alert('Drive: ' + e.message); }
};

init();
