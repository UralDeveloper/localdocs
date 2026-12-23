import { Extension, Node } from '@tiptap/core';

// Отступы абзацев (как в Word): левый отступ и отступ первой строки
export const Indent = Extension.create({
  name: 'indent',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading'],
      attributes: {
        indent: { default: 0, parseHTML: (el) => parseInt(el.getAttribute('data-indent')) || 0, renderHTML: (a) => (a.indent ? { 'data-indent': a.indent, style: `margin-left:${a.indent * 36}pt` } : {}) },
        firstLine: { default: false, parseHTML: (el) => el.getAttribute('data-first') === '1', renderHTML: (a) => (a.firstLine ? { 'data-first': '1', style: 'text-indent:36pt' } : {}) },
      },
    }];
  },
  addCommands() {
    const each = (fn) => ({ tr, state, dispatch }) => {
      const { from, to } = state.selection;
      state.doc.nodesBetween(from, to, (n, pos) => { if (n.type.name === 'paragraph' || n.type.name === 'heading') tr.setNodeMarkup(pos, undefined, fn(n.attrs)); });
      if (dispatch) dispatch(tr); return true;
    };
    return {
      changeIndent: (d) => each((a) => ({ ...a, indent: Math.max(0, Math.min(10, (a.indent || 0) + d)) })),
      toggleFirstLine: () => each((a) => ({ ...a, firstLine: !a.firstLine })),
    };
  },
});

// Разрыв страницы
export const PageBreak = Node.create({
  name: 'pageBreak', group: 'block', atom: true, selectable: true, priority: 1000,
  addKeyboardShortcuts() { return { 'Mod-Enter': () => this.editor.commands.insertPageBreak() }; },
  parseHTML() { return [{ tag: 'div[data-type="page-break"]' }]; },
  renderHTML() { return ['div', { 'data-type': 'page-break', class: 'page-break' }]; },
  addCommands() { return { insertPageBreak: () => ({ commands }) => commands.insertContent({ type: 'pageBreak' }) }; },
});
