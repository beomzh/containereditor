// Suggestion popup for the code editors.
// ↑↓ choose · Enter/Tab insert · Esc close · Ctrl+Space or Alt+/ open.
// Where any value is allowed, Enter only inserts after choosing with the arrows or opening on purpose.

const MAX_ITEMS = 60;

/**
 * @param complete (text, cursor) => { from, items: [{label, insert, detail}], tagQuery? }
 * @param t        translator for `detail` keys
 * @param indent   keep indentation on Enter (YAML)
 */
export function attachAutocomplete({ textarea, complete, t, indent = false, also = null }) {
  const box = document.createElement('div');
  box.className = 'ac suggest';
  box.hidden = true;
  // Only the list scrolls; the hint below it never covers a suggestion.
  const list = document.createElement('div');
  list.className = 'ac-list';
  list.setAttribute('role', 'listbox');
  const title = document.createElement('div');
  title.className = 'ac-title';
  box.append(list, title);
  document.body.append(box);

  let current = null; // { from, items, selected }
  let inserting = false;
  let sequence = 0;
  let timer;
  const tagCache = new Map();
  const measure = document.createElement('canvas').getContext('2d');

  function close() {
    sequence++;
    current = null;
    box.hidden = true;
    clearTimeout(timer);
  }

  function place() {
    const style = getComputedStyle(textarea);
    const lines = textarea.value.slice(0, current.from).split('\n');
    const lineHeight = parseFloat(style.lineHeight) || 20;
    measure.font = style.font;
    const rect = textarea.getBoundingClientRect();
    const x = rect.left + parseFloat(style.paddingLeft) + measure.measureText(lines.at(-1).replace(/\t/g, '    ')).width - textarea.scrollLeft;
    const y = rect.top + parseFloat(style.paddingTop) + lines.length * lineHeight - textarea.scrollTop;
    box.hidden = false;
    box.style.left = `${Math.max(4, Math.min(x, innerWidth - box.offsetWidth - 4))}px`;
    // Open above the line when there is no room below.
    const below = y + box.offsetHeight < innerHeight;
    box.style.top = `${below ? y : Math.max(4, y - lineHeight - box.offsetHeight)}px`;
  }

  function render() {
    title.textContent = t('c.title');
    list.replaceChildren(...current.items.map((entry, index) => {
      const row = document.createElement('div');
      row.className = `ac-item${index === current.selected ? ' on' : ''}`;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(index === current.selected));
      const label = document.createElement('code');
      label.textContent = entry.label;
      const detail = document.createElement('span');
      detail.textContent = t(entry.detail, entry.params);
      row.append(label, detail);
      // mousedown, so the textarea keeps its focus and cursor
      row.addEventListener('mousedown', (e) => { e.preventDefault(); accept(index); });
      return row;
    }));
    place();
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }

  function show(result, explicit) {
    if (!result.items.length) { current = null; box.hidden = true; return; }
    // Something typed in a free-value position is kept unless a suggestion is chosen on purpose.
    const keepTyped = Boolean(result.free) && !explicit && result.from < textarea.selectionStart;
    current = { from: result.from, items: result.items.slice(0, MAX_ITEMS), selected: 0, keepTyped };
    render();
    list.scrollTop = 0;
  }

  async function tags({ repository, prefix }) {
    const key = `${repository}\n${prefix}`;
    if (!tagCache.has(key)) {
      const res = await fetch(`/api/tags?${new URLSearchParams({ repository, prefix })}`);
      tagCache.set(key, res.ok ? (await res.json()).tags ?? [] : []);
    }
    return tagCache.get(key);
  }

  function open(explicit = false) {
    clearTimeout(timer);
    const seq = ++sequence;
    const text = textarea.value;
    const cursor = textarea.selectionStart;
    let result;
    try {
      result = complete(text, cursor);
    } catch (e) {
      console.warn('[COMPLETE] failed:', e);
      close();
      return;
    }
    show(result, explicit);
    if (!result.tagQuery) return;
    // Real tags arrive a moment later and replace the static list.
    timer = setTimeout(async () => {
      try {
        const found = await tags(result.tagQuery);
        if (seq !== sequence || !found.length) return;
        const word = text.slice(result.from, cursor);
        const items = found.map((tag) => ({ label: `${result.tagQuery.repository}:${tag}`, insert: `${result.tagQuery.repository}:${tag}`, detail: 'c.tag' }))
          .filter((i) => i.insert !== word);
        show({ from: result.from, items, free: true }, explicit);
      } catch (e) {
        console.warn('[COMPLETE] tag lookup failed:', e);
      }
    }, 350);
  }

  function replace(from, to, text, cursorAt) {
    inserting = true;
    textarea.setRangeText(text, from, to, 'end');
    if (cursorAt !== null) textarea.setSelectionRange(from + cursorAt, from + cursorAt);
    textarea.dispatchEvent(new Event('input'));
    inserting = false;
  }

  function accept(index) {
    const entry = current.items[index];
    const from = current.from;
    const marker = entry.insert.indexOf('$0');
    const text = entry.insert.replace('$0', '');
    close();
    replace(from, textarea.selectionStart, text, marker < 0 ? null : marker);
    textarea.focus();
    // Continue with the next choice, for example the image after "FROM ".
    const before = textarea.value.slice(0, textarea.selectionStart);
    if (/[ =]$/.test(before) && !/\n\s*$/.test(before)) open();
  }

  textarea.addEventListener('input', () => {
    if (inserting) return;
    const before = textarea.value.slice(0, textarea.selectionStart);
    const line = before.slice(before.lastIndexOf('\n') + 1);
    // Not on an empty line, so Enter there still just makes a new line.
    if (/[\w$"\-./{]$/.test(line) || /[:=] $|^[A-Z]+ $|--[a-z-]+=$/.test(line) || (current && /\S/.test(line)) || also?.test(line)) open();
    else close();
  });

  textarea.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if ((e.ctrlKey && e.code === 'Space') || (e.altKey && e.code === 'Slash')) {
      e.preventDefault();
      open(true);
      return;
    }
    if (current) {
      const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (move) {
        e.preventDefault();
        current.keepTyped = false;
        current.selected = (current.selected + move + current.items.length) % current.items.length;
        render();
      } else if (e.key === 'Enter' && current.keepTyped) {
        close();
        newLine(e);
      } else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        accept(current.selected);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) close();
      return;
    }
    if (e.key === 'Enter') newLine(e);
  });

  // Keeps the indentation on Enter (YAML).
  function newLine(e) {
    if (indent && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      const start = textarea.selectionStart;
      const before = textarea.value.slice(0, start);
      const line = before.slice(before.lastIndexOf('\n') + 1);
      const spaces = /^ */.exec(line)[0].length + (/^ *- /.test(line) ? 2 : 0) + (/:\s*$/.test(line) ? 2 : 0);
      replace(start, textarea.selectionEnd, `\n${' '.repeat(spaces)}`, null);
    }
  }
  textarea.addEventListener('blur', close);
  textarea.addEventListener('mousedown', close);
  textarea.addEventListener('scroll', close);

  return { open: () => { textarea.focus(); open(true); }, close };
}
