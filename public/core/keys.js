// VS Code style editing as pure functions: (state, key) -> new state, or null to let the browser act.
// state = { value, start, end }

const PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
const CLOSERS = new Set(Object.values(PAIRS));
const QUOTES = new Set(['"', "'", '`']);

const lineStart = (value, at) => value.lastIndexOf('\n', at - 1) + 1;
const lineEnd = (value, at) => { const i = value.indexOf('\n', at); return i < 0 ? value.length : i; };
const put = (value, from, to, text) => value.slice(0, from) + text + value.slice(to);

/** The whole lines touched by the selection. */
function block({ value, start, end }) {
  const from = lineStart(value, start);
  const last = end > start && value[end - 1] === '\n' ? end - 1 : end;
  const to = lineEnd(value, last);
  return { from, to, lines: value.slice(from, to).split('\n') };
}

function replaceLines(state, from, to, lines) {
  const text = lines.join('\n');
  const value = put(state.value, from, to, text);
  if (state.start === state.end) {
    // Keep the cursor at the same place relative to the end of its line.
    const delta = text.length - (to - from);
    const at = Math.max(from, state.start + delta);
    return { value, start: at, end: at };
  }
  return { value, start: from, end: from + text.length };
}

function typeCharacter(state, key) {
  const { value, start, end } = state;
  const next = value[end] ?? '';
  if (start !== end && PAIRS[key]) {
    // Surround the selection.
    const inner = value.slice(start, end);
    return { value: put(value, start, end, key + inner + PAIRS[key]), start: start + 1, end: end + 1 };
  }
  if (start !== end) return null;
  // Typing a closer that is already there just moves past it.
  if (CLOSERS.has(key) && next === key) return { value, start: start + 1, end: start + 1 };
  if (!PAIRS[key]) return null;
  const previous = value[start - 1] ?? '';
  // No pair in the middle of a word (don't) or right before one.
  if (/[\w$]/.test(next)) return null;
  if (QUOTES.has(key) && /[\w\\]/.test(previous)) return null;
  return { value: put(value, start, end, key + PAIRS[key]), start: start + 1, end: start + 1 };
}

function backspace({ value, start, end }) {
  if (start !== end || start === 0 || !PAIRS[value[start - 1]] || value[start] !== PAIRS[value[start - 1]]) return null;
  return { value: put(value, start - 1, start + 1, ''), start: start - 1, end: start - 1 };
}

function enter({ value, start, end }, unit) {
  const head = value.slice(lineStart(value, start), start);
  const indent = /^[ \t]*/.exec(head)[0];
  const open = value[start - 1];
  if (start === end && (open === '[' || open === '{') && value[start] === PAIRS[open]) {
    const inner = `\n${indent}${unit}`;
    return { value: put(value, start, end, `${inner}\n${indent}`), start: start + inner.length, end: start + inner.length };
  }
  // After a trailing "\" the next line is a continuation, indented one step.
  const extra = /\\\s*$/.test(head) && !indent ? unit : indent;
  if (!extra) return null;
  return { value: put(value, start, end, `\n${extra}`), start: start + 1 + extra.length, end: start + 1 + extra.length };
}

function tab(state, unit, outdent) {
  const { value, start, end } = state;
  if (!outdent && !value.slice(start, end).includes('\n')) {
    return { value: put(value, start, end, unit), start: start + unit.length, end: start + unit.length };
  }
  const { from, to, lines } = block(state);
  const changed = lines.map((l) => (outdent ? l.replace(new RegExp(`^( {1,${unit.length}}|\\t)`), '') : l ? unit + l : l));
  return replaceLines(state, from, to, changed);
}

function toggleComment(state) {
  const { from, to, lines } = block(state);
  const filled = lines.filter((l) => l.trim());
  const commented = filled.length > 0 && filled.every((l) => /^\s*#/.test(l));
  const indent = Math.min(...(filled.length ? filled.map((l) => /^\s*/.exec(l)[0].length) : [0]));
  const changed = lines.map((l) => {
    if (commented) return l.replace(/^(\s*)# ?/, '$1');
    return l.trim() || lines.length === 1 ? `${l.slice(0, indent)}# ${l.slice(indent)}` : l;
  });
  return replaceLines(state, from, to, changed);
}

function moveLines(state, direction) {
  const { value } = state;
  const { from, to } = block(state);
  if (direction < 0 ? from === 0 : to === value.length) return { ...state };
  const otherFrom = direction < 0 ? lineStart(value, from - 1) : to + 1;
  const otherTo = direction < 0 ? from - 1 : lineEnd(value, to + 1);
  const other = value.slice(otherFrom, otherTo);
  const own = value.slice(from, to);
  const shift = direction < 0 ? -(other.length + 1) : other.length + 1;
  const next = direction < 0 ? put(value, otherFrom, to, `${own}\n${other}`) : put(value, from, otherTo, `${other}\n${own}`);
  return { value: next, start: state.start + shift, end: state.end + shift };
}

function copyLines(state, direction) {
  const { from, to, lines } = block(state);
  const text = lines.join('\n');
  const value = put(state.value, to, to, `\n${text}`);
  const shift = direction > 0 ? text.length + 1 : 0;
  return { value, start: state.start + shift, end: state.end + shift, from };
}

function deleteLines(state) {
  const { value } = state;
  const { from, to } = block(state);
  if (to < value.length) return { value: put(value, from, to + 1, ''), start: from, end: from };
  const at = Math.max(0, from - 1);
  return { value: value.slice(0, at), start: at, end: at };
}

function insertBelow(state) {
  const { value, start } = state;
  const to = lineEnd(value, start);
  const indent = /^[ \t]*/.exec(value.slice(lineStart(value, start), to))[0];
  const at = to + 1 + indent.length;
  return { value: put(value, to, to, `\n${indent}`), start: at, end: at };
}

/**
 * @param key  { key, code, mod (Ctrl or Cmd), alt, shift }
 * @param unit one indentation step
 */
export function applyKey(state, { key, code, mod = false, alt = false, shift = false }, unit = '  ') {
  if (mod && !alt) {
    if (!shift && (code === 'Slash' || key === '/')) return toggleComment(state);
    if (shift && (code === 'KeyK' || key.toLowerCase() === 'k')) return deleteLines(state);
    if (!shift && key === 'Enter') return insertBelow(state);
    return null;
  }
  if (alt && !mod && (key === 'ArrowUp' || key === 'ArrowDown')) {
    const direction = key === 'ArrowUp' ? -1 : 1;
    return shift ? copyLines(state, direction) : moveLines(state, direction);
  }
  if (mod || alt) return null;
  if (key === 'Tab') return tab(state, unit, shift);
  if (key === 'Backspace') return backspace(state);
  if (key === 'Enter' && !shift) return enter(state, unit);
  if (key.length === 1) return typeCharacter(state, key);
  return null;
}

/** [action message key, Windows/Linux, macOS] for the help window. */
export const SHORTCUTS = [
  ['k.suggest', 'Ctrl+Space / Alt+/', 'Option+/ / Ctrl+Space'],
  ['k.accept', 'Enter / Tab', 'Enter / Tab'],
  ['k.close', 'Esc', 'Esc'],
  ['k.pair', '" \' ` ( [ {', '" \' ` ( [ {'],
  ['k.wrap', '" ( [ {', '" ( [ {'],
  ['k.indent', 'Tab / Shift+Tab', 'Tab / Shift+Tab'],
  ['k.leave', 'Esc → Tab', 'Esc → Tab'],
  ['k.comment', 'Ctrl+/', 'Cmd+/'],
  ['k.move', 'Alt+↑ / ↓', 'Option+↑ / ↓'],
  ['k.copyLine', 'Shift+Alt+↑ / ↓', 'Shift+Option+↑ / ↓'],
  ['k.deleteLine', 'Ctrl+Shift+K', 'Cmd+Shift+K'],
  ['k.lineBelow', 'Ctrl+Enter', 'Cmd+Enter'],
  ['k.undo', 'Ctrl+Z / Ctrl+Y', 'Cmd+Z / Cmd+Shift+Z'],
  ['k.save', 'Ctrl+S', 'Cmd+S'],
  ['k.help', 'F1', 'F1 (Fn+F1)'],
];
