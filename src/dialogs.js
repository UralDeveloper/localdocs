import { SIZES } from './page.js';
const $ = (s) => document.querySelector(s);
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); kids.forEach((k) => e.append(k)); return e; };

export function modal(title, body, buttons = [['Закрыть', null, '']], wide) {
  const d = $('#mdlg'); d.querySelector('.mh').textContent = title; const mb = d.querySelector('.mb'); mb.textContent = ''; mb.append(body);
  d.style.width = wide ? '640px' : '460px'; const mf = d.querySelector('.mf'); mf.textContent = '';
  buttons.forEach(([t, fn, cls]) => mf.append(h('button', { className: 'btn ' + (cls || ''), textContent: t, onclick: () => { if (fn && fn() === false) return; d.close(); } })));
  d.showModal(); return d;
}

export function pageDialog(P, apply) {
  const sz = h('select'); Object.keys(SIZES).forEach((k) => sz.add(new Option(`${k} (${SIZES[k][0]}×${SIZES[k][1]} мм)`, k))); sz.value = P.size;
  const or = h('select'); or.add(new Option('Книжная', 'portrait')); or.add(new Option('Альбомная', 'landscape')); or.value = P.orient;
  const num = (v) => h('input', { type: 'number', step: '0.1', min: '0', max: '10', value: v });
  const mt = num(P.m.t), mb = num(P.m.b), ml = num(P.m.l), mr = num(P.m.r);
  const pn = h('select'); [['none', 'Без нумерации'], ['right', 'Внизу справа'], ['center', 'Внизу по центру']].forEach(([v, t]) => pn.add(new Option(t, v))); pn.value = P.pn;
  const hdr = h('input', { value: P.header || '', placeholder: 'Текст сверху на каждой странице' }), ftr = h('input', { value: P.footer || '', placeholder: 'Текст снизу на каждой странице' });
  const row = (l, ...c) => h('label', { className: 'frow' }, h('span', { textContent: l }), ...c);
  const body = h('div', { className: 'form' }, row('Размер бумаги', sz), row('Ориентация', or), h('div', { className: 'fhead', textContent: 'Поля, см' }),
    h('div', { className: 'fgrid' }, row('Верхнее', mt), row('Нижнее', mb), row('Левое', ml), row('Правое', mr)),
    h('div', { className: 'fhead', textContent: 'Колонтитулы' }), row('Верхний', hdr), row('Нижний', ftr), row('Номера страниц', pn),
    h('div', { className: 'hint', textContent: 'Колонтитулы и номера страниц видны в печати и PDF.' }));
  modal('Параметры страницы', body, [['Отмена', null, ''], ['ОК', () => apply({ size: sz.value, orient: or.value, m: { t: +mt.value || 0, b: +mb.value || 0, l: +ml.value || 0, r: +mr.value || 0 }, header: hdr.value, footer: ftr.value, pn: pn.value }), 'primary']]);
}

export function statsDialog(editor, pageH) {
  const doc = editor.state.doc, sel = editor.state.selection, sels = !sel.empty;
  const txt = (sels ? doc.textBetween(sel.from, sel.to, '\n') : doc.textBetween(0, doc.content.size, '\n')) || '';
  const words = (txt.match(/[\p{L}\p{N}'’-]+/gu) || []).length, chars = txt.replace(/\n/g, '').length, nosp = txt.replace(/\s/g, '').length;
  const paras = txt.split('\n').filter((s) => s.trim()).length, sents = (txt.match(/[^.!?…]+[.!?…]+/g) || []).length;
  const pages = Math.max(1, Math.ceil(document.querySelector('.ProseMirror').scrollHeight / pageH));
  const rows = [['Страниц (примерно)', sels ? '—' : pages], ['Слов', words], ['Знаков с пробелами', chars], ['Знаков без пробелов', nosp], ['Абзацев', paras], ['Предложений', sents], ['Время чтения', Math.max(1, Math.round(words / 200)) + ' мин']];
  const t = h('table', { className: 'stat' }); rows.forEach(([a, b]) => t.append(h('tr', {}, h('td', { textContent: a }), h('td', { textContent: b }))));
  modal(sels ? 'Статистика выделенного' : 'Статистика документа', t);
}

export function shortcutsDialog() {
  const mac = /Mac/.test(navigator.platform), M = mac ? '⌘' : 'Ctrl';
  const L = [['Команды (поиск по всем действиям)', M + '+K'], ['Найти и заменить', M + '+F'], ['Сохранить', M + '+S'], ['Печать', M + '+P'], ['Жирный / Курсив / Подчёркнутый', `${M}+B / I / U`], ['Ссылка', M + '+L'], ['Отменить / Вернуть', `${M}+Z / ${M}+Shift+Z`],
    ['Заголовок 1–3', `${M}+Alt+1…3`], ['Нумерованный список', M + '+Shift+7'], ['Маркированный список', M + '+Shift+8'], ['Режим фокуса', M + '+Shift+F'], ['Статистика', M + '+Shift+C'], ['Боковая панель', M + '+\\'], ['Новая строка в абзаце', 'Shift+Enter'], ['Вложить пункт списка', 'Tab'], ['Разрыв страницы', M + '+Enter']];
  const t = h('table', { className: 'stat' }); L.forEach(([a, b]) => t.append(h('tr', {}, h('td', { textContent: a }), h('td', { textContent: b }))));
  modal('Горячие клавиши', t);
}

const CHARS = { 'Знаки': '©®™§¶†‡•…‰′″№«»„“”‘’‹›–—‑±×÷≠≈≤≥∞°µ∑∏√∫∂∆∇', 'Стрелки': '←↑→↓↔↕⇐⇑⇒⇓⇔↩↪➜➤', 'Валюты': '$€£¥₽₸₴₹₩¢₿', 'Греческие': 'αβγδεζηθικλμνξοπρστυφχψωΑΒΓΔΘΛΞΠΣΦΨΩ', 'Дроби и индексы': '½⅓⅔¼¾⅛⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉', 'Символы': '✓✔✗✘★☆♥♦♣♠☀☁☂☎✉✎✂⚠⚡☑☐' };
export function charsDialog(insert) {
  const box = h('div', { className: 'chars' });
  Object.entries(CHARS).forEach(([g, s]) => { box.append(h('div', { className: 'fhead', textContent: g })); const row = h('div', { className: 'crow' }); [...s].forEach((c) => row.append(h('button', { className: 'ch', textContent: c, onclick: () => insert(c) }))); box.append(row); });
  modal('Специальные символы', box, [['Закрыть', null, '']], true);
}

export function tableDialog(insert) {
  const r = h('input', { type: 'number', min: 1, max: 50, value: 3 }), c = h('input', { type: 'number', min: 1, max: 20, value: 3 }), hdr = h('input', { type: 'checkbox', checked: true });
  const row = (l, ...x) => h('label', { className: 'frow' }, h('span', { textContent: l }), ...x);
  modal('Вставить таблицу', h('div', { className: 'form' }, row('Строк', r), row('Столбцов', c), row('Строка заголовка', hdr)), [['Отмена', null, ''], ['Вставить', () => insert(+r.value || 3, +c.value || 3, hdr.checked), 'primary']]);
}
