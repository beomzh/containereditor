// Enter after {{ if }}, {{ range }}, {{ with }}, {{ define }} or {{ block }} adds the matching
// {{ end }}. (Braces are already paired by the shared editor keys.)

import { needsEnd } from './core/helm-blocks.js';

export function attachActionClosing(textarea) {
  // Captured, so that it runs before the indentation of the suggestion popup.
  textarea.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const pos = textarea.selectionStart;
    if (pos !== textarea.selectionEnd || document.querySelector('.ac.suggest:not([hidden])')) return;
    const text = textarea.value;
    const line = text.slice(text.lastIndexOf('\n', pos - 1) + 1, pos);
    if (!/^[ \t]*$/.test(text.slice(pos).split('\n')[0]) || !needsEnd(text, line)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const indent = /^[ \t]*/.exec(line)[0];
    // execCommand keeps the browser's undo history.
    document.execCommand('insertText', false, `\n${indent}\n${indent}{{- end }}`);
    const middle = pos + 1 + indent.length;
    textarea.setSelectionRange(middle, middle);
  }, true);
}
