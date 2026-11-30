// Browser side of the editing helpers: key handling, choice lists for form inputs,
// applying form values while typing, and the shortcut window.

import { applyKey, SHORTCUTS } from './core/keys.js';

const element = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
};

/** VS Code style keys on a textarea. Attach after the autocomplete, which gets the keys first. */
export function attachKeys(textarea, { unit = '  ' } = {}) {
  let leaving = false; // Esc, then Tab, moves the focus as usual
  const state = () => ({ value: textarea.value, start: textarea.selectionStart, end: textarea.selectionEnd });

  function perform(before, after) {
    if (after.value !== before.value) {
      // Replace only what differs, so the scroll position stays.
      let head = 0;
      while (head < before.value.length && head < after.value.length && before.value[head] === after.value[head]) head++;
      let tail = 0;
      while (tail < before.value.length - head && tail < after.value.length - head
        && before.value[before.value.length - 1 - tail] === after.value[after.value.length - 1 - tail]) tail++;
      textarea.setRangeText(after.value.slice(head, after.value.length - tail), head, before.value.length - tail);
    }
    textarea.setSelectionRange(after.start, after.end);
    if (after.value !== before.value) textarea.dispatchEvent(new Event('input'));
  }

  textarea.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') { leaving = true; return; }
    const wasLeaving = leaving;
    if (e.key !== 'Shift') leaving = false;
    if (e.defaultPrevented || (e.key === 'Tab' && wasLeaving)) return;
    const mod = e.ctrlKey || e.metaKey;
    // Plain characters are handled in beforeinput, which every kind of keyboard reports.
    if (e.key.length === 1 && !mod && !e.altKey) return;
    // AltGr on Windows keyboards reports Ctrl+Alt; the character itself is what matters.
    if (e.getModifierState?.('AltGraph')) return;
    const before = state();
    const after = applyKey(before, { key: e.key, code: e.code, mod, alt: e.altKey, shift: e.shiftKey }, unit);
    if (!after) return;
    e.preventDefault();
    perform(before, after);
  });

  textarea.addEventListener('beforeinput', (e) => {
    if (e.inputType !== 'insertText' || e.isComposing || e.data?.length !== 1) return;
    const before = state();
    const after = applyKey(before, { key: e.data }, unit);
    if (!after) return;
    e.preventDefault();
    perform(before, after);
  });
}

let openList = null;
const closeList = () => { openList?.remove(); openList = null; };
/** For redraws: a removed input does not report that it lost focus. */
export const closeChoices = closeList;

/**
 * A list of choices under an input. Unlike <datalist> it shows every choice even when the input
 * already has a value; typing narrows it.
 */
export function attachChoices(input, choices) {
  let selected = -1;
  let shown = [];

  const pick = (value) => {
    input.value = value;
    closeList();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };

  function open(filter) {
    closeList();
    const all = typeof choices === 'function' ? choices() : choices;
    shown = filter ? all.filter((c) => c.toLowerCase().includes(filter.toLowerCase()) && c !== filter) : all;
    if (!shown.length) return;
    selected = -1;
    const box = element('div', 'ac');
    box.setAttribute('role', 'listbox');
    // Say whose choices these are, so neighbouring fields are not confused.
    const owner = input.getAttribute('aria-label') || input.placeholder;
    box.setAttribute('aria-label', owner);
    if (owner) box.append(element('div', 'ac-owner', owner));
    box.append(...shown.map((value) => {
      const row = element('div', `ac-item${value === input.value ? ' current' : ''}`);
      row.setAttribute('role', 'option');
      row.append(element('code', '', value));
      row.addEventListener('mousedown', (e) => { e.preventDefault(); pick(value); });
      return row;
    }));
    document.body.append(box);
    const rect = input.getBoundingClientRect();
    box.style.minWidth = `${rect.width}px`;
    box.style.left = `${Math.max(4, Math.min(rect.left, innerWidth - box.offsetWidth - 4))}px`;
    const below = rect.bottom + box.offsetHeight < innerHeight;
    box.style.top = `${below ? rect.bottom + 2 : Math.max(4, rect.top - box.offsetHeight - 2)}px`;
    openList = box;
  }

  input.setAttribute('autocomplete', 'off');
  // Not on focus: forms are redrawn after a choice and focus comes back, which would reopen the list.
  input.addEventListener('click', () => open(''));
  input.addEventListener('input', (e) => { if (e.isTrusted) open(input.value); });
  input.addEventListener('blur', closeList);
  // Moving to this field closes the list of another one.
  input.addEventListener('focus', closeList);
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (move) {
      e.preventDefault();
      if (!openList) { open(''); return; }
      selected = (selected + move + shown.length) % shown.length;
      const rows = openList.querySelectorAll('.ac-item');
      rows.forEach((row, i) => row.classList.toggle('on', i === selected));
      rows[selected].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && openList && selected >= 0) {
      e.preventDefault();
      pick(shown[selected]);
    } else if (e.key === 'Escape' || e.key === 'Tab' || e.key === 'Enter') closeList();
  });
}

/**
 * Applies a form value while it is being typed, without waiting for the field to lose focus.
 * `holder.control` marks the input that must not be rebuilt meanwhile; `release` runs when it is left.
 */
export function liveInput(input, apply, holder, release) {
  let timer;
  let composing = false;
  const run = () => {
    // Empty means "remove" in some fields, so that waits until the field is left.
    if (!input.isConnected || composing || input.value === '') return;
    holder.control = input;
    apply(input.value);
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(run, 350); };
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; later(); });
  input.addEventListener('input', later);
  input.addEventListener('change', () => clearTimeout(timer));
  input.addEventListener('blur', () => {
    clearTimeout(timer);
    if (holder.control !== input) return;
    holder.control = null;
    // Let a click on another control land before the form is rebuilt.
    setTimeout(release, 150);
  });
}

/** F1 or the button shows the shortcuts for Windows/Linux and macOS. */
export function attachShortcutHelp(button, t) {
  const dialog = element('dialog', 'shortcuts');
  document.body.append(dialog);
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);

  function show() {
    const title = element('h2', '', t('k.title'));
    const table = element('table');
    const head = element('tr');
    head.append(element('th', '', t('k.action')), element('th', mac ? '' : 'mine', 'Windows / Linux'), element('th', mac ? 'mine' : '', 'macOS'));
    table.append(head, ...SHORTCUTS.map(([action, other, apple]) => {
      const row = element('tr');
      row.append(element('td', '', t(action)), element('td', mac ? '' : 'mine', other), element('td', mac ? 'mine' : '', apple));
      return row;
    }));
    const close = element('button', 'primary', t('k.closeWindow'));
    close.addEventListener('click', () => dialog.close());
    dialog.replaceChildren(title, table, close);
    if (!dialog.open) dialog.showModal();
  }

  button.addEventListener('click', show);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'F1') return;
    e.preventDefault();
    show();
  });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
}

// ---------- collapsible sections ----------
// Sections start folded. Only what the user opened or closed is remembered.
const FOLD_KEY = 'containereditor.v2.folded';
const choices = new Map((() => {
  try {
    return Object.entries(JSON.parse(localStorage.getItem(FOLD_KEY)) ?? {});
  } catch (e) {
    console.warn('[FOLD] not readable:', e.message);
    return [];
  }
})());

function remember() {
  try {
    localStorage.setItem(FOLD_KEY, JSON.stringify(Object.fromEntries(choices)));
  } catch (e) {
    console.warn('[FOLD] not saved:', e.message);
  }
}

function setFolded(card, folded) {
  card.classList.toggle('collapsed', folded);
  const toggle = card.querySelector(':scope > :first-child > .fold');
  toggle.textContent = folded ? '▸' : '▾';
  toggle.setAttribute('aria-expanded', String(!folded));
}

/**
 * Gives a card a ▾ toggle in its first child (the header). It starts folded unless `open` is set;
 * what the user chooses survives redraws and reloads.
 */
export function collapsible(card, id, label, { open = false } = {}) {
  const header = card.firstElementChild;
  const toggle = element('button', 'fold');
  toggle.type = 'button';
  toggle.setAttribute('aria-label', label);
  card.dataset.fold = id;
  header.prepend(toggle);
  const flip = () => {
    const folded = !card.classList.contains('collapsed');
    choices.set(id, folded);
    setFolded(card, folded);
    remember();
  };
  toggle.addEventListener('click', (e) => { e.stopPropagation(); flip(); });
  // A plain title toggles too; headers with their own actions only use the button.
  if (header.tagName === 'H2') {
    header.classList.add('foldable');
    header.addEventListener('click', flip);
  }
  setFolded(card, choices.get(id) ?? !open);
  return card;
}

/** Folds or unfolds every section inside `root`. */
export function foldAll(root, folded) {
  for (const card of root.querySelectorAll('[data-fold]')) {
    choices.set(card.dataset.fold, folded);
    setFolded(card, folded);
  }
  remember();
}

export function foldButtons(root, t) {
  const row = element('div', 'fold-all');
  for (const [key, folded] of [['ui.expandAll', false], ['ui.collapseAll', true]]) {
    const button = element('button', 'link', t(key));
    button.type = 'button';
    button.addEventListener('click', () => foldAll(root, folded));
    row.append(button);
  }
  return row;
}
