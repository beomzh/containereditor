import { attachRegistryAdmin } from './registry-admin.js';
import { attachHelp } from './help.js';
import { attachServerFiles } from './files.js';
import { attachPanels } from './panels.js';
import { attachVersion } from './version.js';
import { createK8s, KINDS, LABEL_NAMES } from './core/k8s.js';
import { ANNOTATIONS, annotationKeysFor, labelFits, isKindSpecificLabel } from './core/annotations.js';
import { completeK8s } from './core/complete-k8s.js';
import { makeView, mergeView, splitDocuments } from './core/docview.js';
import { COMMON_IMAGES } from './core/complete-dockerfile.js';
import { attachAutocomplete } from './autocomplete.js';
import { VERBS, READ_VERBS, WRITE_VERBS, RESOURCE_GROUPS, DEFAULT_CLUSTER_ROLES } from './core/rbac.js';
import { attachKeys, attachChoices, attachShortcutHelp, liveInput, collapsible, foldButtons, closeChoices } from './editing.js';
import { K8S_MESSAGES } from './core/k8s-i18n.js';
import { K8S_UI_MESSAGES } from './k8s-ui-i18n.js';
import { simulate } from './core/simulator.js';
import { createHelm } from './core/helm.js';
import { createHelmCard } from './helm-ui.js';
import { LANGUAGES, translate, normalizeLang } from './core/i18n.js';

const $ = (id) => document.getElementById(id);
const source = $('source');
const STORE = 'containereditor.k8s.v1';
const DOCKER_STORE = 'containereditor.v1'; // written by the Dockerfile page
const LANG_STORE = 'containereditor.v1.lang';
const LINK_STORE = `${STORE}.link`;
const PLATFORM = 'linux/amd64';
const MAX_FILE = 512 * 1024;
// Errs on the side of "this is a Secret", also while the YAML does not parse.
const SECRET_KIND = /(^|[\s{,-])["']?kind["']?\s*:\s*(!!str\s+)?["']?Secret(List)?(?![\w-])/m;

let lang = 'en';
let k8s = null;
let renderHelm = () => {};
let relabelPanels = () => {};
let relabelVersion = () => {};

// The whole file. The textarea shows all of it, or only the checked objects.
let fullText = '';
let view = null; // line translation while only some objects are shown
const excluded = new Set(); // unchecked objects: hidden, and left out of shared actions

function t(key, params = {}) {
  const entry = K8S_UI_MESSAGES[key] ?? K8S_MESSAGES[key];
  if (!entry) return translate(lang, key, params);
  return entry[Object.keys(LANGUAGES).indexOf(lang)]
    .replace(/\{(\w+)\}/g, (m, name) => (Object.hasOwn(params, name) ? String(params[name]) : m));
}
const errorText = (e) => (e.key ? t(e.key, e.params) : e.message);

const state = {
  selected: 0, // document index shown in the form
  docs: [],
  errors: [], // syntax errors from parse()
  diagnostics: [],
  images: [],
  imageResults: new Map(), // ref -> server response or {status:'checking'}
  linked: true,
  docker: null, // { name, final, image } of the saved Dockerfile
  history: [],
  future: [],
  secret: false,
  downloaded: null, // text of the last download or opened file
};

// ---------- DOM helpers ----------
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list' && k !== 'spellcheck') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
}

// Runs a core call that may fail on half-written YAML without breaking the page.
function safe(what, fn, fallback) {
  try {
    return fn();
  } catch (e) {
    console.warn(`[K8S] ${what} failed:`, e.key ?? e.message);
    return fallback;
  }
}

// ---------- document changes ----------
let lastSaved = '';
let typingAt = 0;

function remember(previous) {
  state.history.push(previous);
  if (state.history.length > 200) state.history.shift();
  state.future = [];
}

// Which segments the editor shows; null means the whole file.
function visibleIndexes() {
  if (!excluded.size) return null;
  const shown = splitDocuments(fullText).map((_, i) => i).filter((i) => !excluded.has(i));
  // Nothing checked would leave an empty editor, so everything is shown then.
  return shown.length ? shown : null;
}

function showText() {
  const visible = visibleIndexes();
  view = visible ? makeView(fullText, visible) : null;
  const text = view ? view.text : fullText;
  if (source.value !== text) source.value = text;
}

function setFull(text) {
  fullText = text;
  showText();
}

// Line numbers of the file and of the editor differ while some objects are hidden.
const toViewLine = (line) => (view ? view.toView(line) : line);
const toFullLine = (line) => (view ? view.toFull(line) ?? 1 : line);

function setText(text) {
  typing.control = null; // an edit from elsewhere rebuilds the form
  if (text === fullText) return;
  remember(fullText);
  setFull(text);
  lastSaved = text;
  typingAt = 0;
  refresh();
}

// Edits from the panels; show why when one fails. Returns false on failure.
function edit(fn) {
  try {
    setText(fn(fullText));
    return true;
  } catch (e) {
    console.warn('[EDIT] failed:', e.key ?? e.message);
    toast(errorText(e));
    leftSignature = ''; // put the old value back into the form
    scheduleLeft();
    return false;
  }
}

// Form values apply while they are typed, one undo step per field.
const typing = { control: null, recorded: null };
function liveEdit(fn) {
  let next;
  try {
    next = fn(fullText);
  } catch (e) {
    console.debug('[EDIT] not applied yet:', e.key ?? e.message);
    return;
  }
  if (next === fullText) return;
  if (typing.recorded !== typing.control) remember(fullText);
  typing.recorded = typing.control;
  setFull(next);
  lastSaved = next;
  typingAt = 0;
  refresh();
}

function step(from, to) {
  typing.control = null;
  if (!from.length) return;
  to.push(fullText);
  setFull(from.pop());
  lastSaved = fullText;
  typingAt = 0;
  refresh();
}
const undo = () => step(state.history, state.future);
const redo = () => step(state.future, state.history);

// ---------- analysis ----------
function readDockerfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(DOCKER_STORE));
    if (!saved?.text?.trim()) return null;
    const sim = simulate(saved.text);
    const final = sim.stages[sim.targetIndex];
    if (!final) return null;
    const argv = (c) => (c === null ? null : c.form === 'shell' ? ['/bin/sh', '-c', c.value] : c.value);
    return {
      name: saved.name || 'Dockerfile',
      baseRef: final.baseRef,
      image: {
        expose: [...final.state.expose],
        user: final.state.user,
        entrypoint: argv(final.state.entrypoint),
        cmd: argv(final.state.cmd),
        known: final.baseKnown,
      },
    };
  } catch (e) {
    console.warn('[LINK] could not read the saved Dockerfile:', e.message);
    return null;
  }
}

function imageDiagnostics() {
  const out = [];
  for (const entry of state.images) {
    const r = state.imageResults.get(entry.ref);
    const at = { line: entry.line, doc: entry.doc, code: 'image' };
    if (r?.status === 'not_found') out.push({ ...at, severity: 'error', message: t('diag.imageNotFound', { ref: entry.ref }) });
    else if (['auth_required', 'invalid', 'blocked'].includes(r?.status)) out.push({ ...at, severity: 'warning', message: `${entry.ref}: ${t(r.key, r.params)}` });
  }
  return out;
}

function analyze() {
  const text = fullText;
  const parsed = safe('parse', () => k8s.parse(text), { docs: [], errors: [] });
  state.docs = parsed.docs;
  state.errors = parsed.errors;
  if (!state.docs.some((d) => d.index === state.selected)) state.selected = state.docs.at(-1)?.index ?? 0;
  state.images = safe('images', () => k8s.images(text), []);
  const image = state.linked ? state.docker?.image ?? null : null;
  const found = safe('validate', () => k8s.validate(text, { lang, image }),
    state.errors.map((e) => ({ severity: 'error', line: e.line, message: e.message })));
  state.diagnostics = [...found, ...imageDiagnostics()].sort((a, b) => a.line - b.line);
}

// ---------- autosave ----------
function autosave() {
  const secret = SECRET_KIND.test(fullText) || state.docs.some((d) => d.kind === 'Secret');
  if (secret && !state.secret) toast(t('k8s.ui.secretNotSaved'));
  state.secret = secret;
  $('notice').hidden = !secret;
  try {
    if (secret) localStorage.removeItem(STORE);
    else localStorage.setItem(STORE, JSON.stringify({ text: fullText, name: $('filename').value }));
  } catch (e) {
    console.warn('[STORE] autosave failed:', e.message);
  }
}

function refresh() {
  if (!k8s) return;
  analyze();
  // The form follows what is shown.
  if (view && excluded.has(state.selected)) state.selected = visibleIndexes()?.[0] ?? state.selected;
  autosave();
  renderEditor();
  renderDiagnostics();
  renderSide();
  scheduleLeft();
  $('undo').disabled = !state.history.length;
  $('redo').disabled = !state.future.length;
}

// ---------- editor ----------
function highlightLine(line) {
  const span = (cls, text) => h('span', { class: cls }, text);
  if (/^\s*#/.test(line)) return [span('com', line)];
  if (/^(---|\.\.\.)(\s|$)/.test(line)) return [span('var', line)];
  const out = [];
  let rest = line;
  const key = rest.match(/^(\s*(?:-\s+)?)("[^"]*"|'[^']*'|[^\s:#'"{[][^:#]*?)(:)(?=\s|$)/);
  if (key) {
    out.push(key[1], span('kw', key[2]), key[3]);
    rest = rest.slice(key[0].length);
  }
  const re = /("(?:\\.|[^"\\])*"|'(?:''|[^'])*')|((?<=^|\s)#.*$)/g;
  let at = 0;
  for (const m of rest.matchAll(re)) {
    out.push(rest.slice(at, m.index), span(m[1] ? 'str' : 'com', m[0]));
    at = m.index + m[0].length;
  }
  out.push(rest.slice(at));
  return out;
}

function syncScroll() {
  $('highlight').scrollTop = source.scrollTop;
  $('highlight').scrollLeft = source.scrollLeft;
  $('gutter').scrollTop = source.scrollTop;
}

function renderEditor() {
  const lines = source.value.split('\n');
  const severity = {};
  for (const d of state.diagnostics) {
    const line = toViewLine(d.line);
    if (d.severity === 'error' || (d.severity === 'warning' && severity[line] !== 'error')) severity[line] = d.severity;
  }
  // The extra lines keep scroll positions aligned with the textarea.
  $('gutter').replaceChildren(...lines.map((_, i) => h('span', { class: severity[i + 1] }, String(i + 1))), h('span', {}, ' '), h('span', {}, ' '));
  $('highlight').replaceChildren(...lines.flatMap((l) => [...highlightLine(l), '\n']), '\n\n');
  syncScroll();
}

function scrollToLine(line) {
  source.scrollTop = Math.max(0, (line - 5) * 20);
  syncScroll();
}

function goToLine(fullLine) {
  const line = toViewLine(fullLine);
  if (line === null) return; // the object is hidden
  const lines = source.value.split('\n');
  const start = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
  source.focus();
  source.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
  scrollToLine(line);
}

function select(index, { scroll = true } = {}) {
  if (!state.docs.some((d) => d.index === index)) return;
  typing.control = null;
  state.selected = index;
  const doc = state.docs.find((d) => d.index === index);
  if (scroll && toViewLine(doc.line) !== null) scrollToLine(toViewLine(doc.line));
  renderSide();
  scheduleLeft();
}

// The form follows the cursor in the editor.
function followCursor() {
  const line = toFullLine(source.value.slice(0, source.selectionStart).split('\n').length);
  const doc = state.docs.filter((d) => d.line <= line).at(-1) ?? state.docs[0];
  if (doc && doc.index !== state.selected) select(doc.index, { scroll: false });
}

// While objects are unchecked, only the checked ones are listed (with the editor's line numbers).
function renderFilterNotice() {
  let bar = $('filtered');
  if (!bar) {
    bar = h('div', { id: 'filtered', role: 'status' });
    $('editor').before(bar);
  }
  const visible = view ? visibleIndexes() : null;
  bar.hidden = !visible;
  if (visible) {
    bar.replaceChildren(t('k8s.ui.showingSome', { count: visible.length, total: state.docs.length }), ' ',
      h('button', { type: 'button', class: 'link', onclick: () => setExcluded([]) }, t('k8s.ui.showAll')));
  }
}

function renderDiagnostics() {
  renderFilterNotice();
  const shown = state.diagnostics.filter((d) => toViewLine(d.line) !== null);
  const count = (s) => shown.filter((d) => d.severity === s).length;
  const errors = count('error');
  $('summary').replaceChildren(
    h('span', { class: errors ? 'text-error' : 'text-ok' }, errors ? t('ui.errors', { n: errors }) : t('ui.noErrors')),
    ` · ${t('ui.counts', { w: count('warning'), i: count('info') })}`,
  );
  $('diagnostics').replaceChildren(...shown.map((d) => h('li', {},
    h('button', {
      class: d.severity,
      onclick: () => {
        if (d.doc !== undefined && d.doc !== null) select(d.doc, { scroll: false });
        goToLine(d.line);
      },
    },
    h('span', { class: 'tag' }, t(`ui.${d.severity}`)),
    h('span', { class: 'muted' }, t('ui.line', { line: toViewLine(d.line) })),
    h('span', {}, d.message)))));
}

// ---------- left: documents and form ----------
const drafts = new Map(); // unsent values of the "add" inputs
const revealed = new Set(); // secret fields shown in plain text
let leftSignature = '';
let leftTimer;
let leftPending = false;
let pointerDown = false;
let rendering = false;

// Rebuilding the form is delayed until focus has moved and a pressed button has received its click.
function scheduleLeft() {
  clearTimeout(leftTimer);
  if (pointerDown) { leftPending = true; return; }
  leftTimer = setTimeout(renderLeft, 0);
}

const docName = (d) => d.name || t('k8s.ui.unnamed');
const docTitle = (d) => `${d.kind || t('k8s.ui.unknownKind')} ${docName(d)}`;

function addKind(kind, name) {
  const options = name ? { name } : {};
  const empty = !fullText.trim();
  const ok = edit((text) => (empty ? k8s.template(kind, options) : k8s.addDocument(text, kind, options)));
  if (!ok) return;
  select(state.docs.at(-1)?.index ?? 0);
  toast(t('k8s.ui.added', { kind }));
}

const starter = (name = 'my-app') => k8s.addDocument(k8s.template('Deployment', { name }), 'Service', { name });
let starterName = 'my-app';

function starterForm() {
  const name = h('input', { class: 'mono', value: starterName, placeholder: t('k8s.ui.appName'), 'aria-label': t('k8s.ui.appName'), oninput: () => { starterName = name.value; } });
  name.dataset.key = 'starter-name';
  return h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      edit(() => starter(name.value.trim() || 'my-app'));
    },
  },
  h('div', { class: 'muted' }, t('k8s.ui.appName')),
  h('div', { class: 'row' }, name),
  h('button', { type: 'submit', class: 'primary' }, t('k8s.ui.starter')));
}

const kindOptions = () => KINDS.map((kind) => h('option', { value: kind }, `${kind} · ${t(`k8s.ui.short.${kind}`)}`));

let addKindChoice = 'Service';
let addNameDraft = '';

// Which objects are shown and acted on. Unchecked ones are remembered, so new objects are included.
let knownCount = 0;
const selectedIndexes = () => state.docs.map((d) => d.index).filter((i) => !excluded.has(i));

function forgetSelectionIfShrunk() {
  // Indexes move when documents disappear, so start over rather than act on the wrong ones.
  if (state.docs.length < knownCount && excluded.size) {
    excluded.clear();
    showText();
  }
  knownCount = state.docs.length;
}

function setExcluded(indexes) {
  excluded.clear();
  for (const i of indexes) excluded.add(i);
  showText();
  leftSignature = '';
  refresh();
}

function saveSelected() {
  const chosen = selectedIndexes();
  if (!chosen.length) { toast(t('k8s.ui.nothingSelected')); return; }
  try {
    const text = k8s.extract(fullText, chosen);
    const name = ($('filename').value || 'k8s.yaml').replace(/(\.ya?ml)?$/i, '-selected.yaml');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/yaml' }));
    h('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) {
    console.warn('[EXPORT] failed:', e.key ?? e.message);
    toast(errorText(e));
  }
}

// Both ask first, naming what goes; "Undo" brings it back.
function removeSelected() {
  const chosen = selectedIndexes();
  if (!chosen.length) { toast(t('k8s.ui.nothingSelected')); return; }
  const names = state.docs.filter((d) => chosen.includes(d.index)).map(docTitle);
  const shown = names.length > 10 ? [...names.slice(0, 10), '…'] : names;
  if (!confirm(`${t('k8s.ui.confirmDeleteSelected', { count: chosen.length })}\n\n${shown.join('\n')}`)) return;
  const kept = state.docs.map((d) => d.index).filter((i) => !chosen.includes(i));
  excluded.clear();
  edit((text) => (kept.length ? k8s.extract(text, kept) : ''));
}

function removeAll() {
  if (!confirm(t('k8s.ui.confirmDeleteAll', { count: state.docs.length }))) return;
  excluded.clear();
  edit(() => '');
}

function selectionControls() {
  const all = state.docs.map((d) => d.index);
  const button = (key, run) => h('button', { type: 'button', class: 'link', onclick: run }, t(key));
  // One checkbox for both: it checks everything, or clears everything when all are checked.
  const chosen = selectedIndexes().length;
  const every = h('input', { type: 'checkbox', checked: chosen === all.length, onchange: () => setExcluded(every.checked ? [] : all) });
  every.indeterminate = chosen > 0 && chosen < all.length;
  every.dataset.key = 'include-all';
  return h('div', { class: 'selection' },
    h('label', { class: 'every' }, every, t('k8s.ui.selectAll')),
    button('k8s.ui.selectOnly', () => setExcluded(all.filter((i) => i !== state.selected))),
    button('k8s.ui.saveSelected', saveSelected),
    h('button', { type: 'button', class: 'link danger', onclick: removeSelected }, t('k8s.ui.deleteSelected')),
    h('button', { type: 'button', class: 'link danger', onclick: removeAll }, t('k8s.ui.deleteAll')));
}

function documentsCard() {
  const items = state.docs.map((d) => {
    const mine = state.diagnostics.filter((x) => x.doc === d.index);
    const errors = mine.filter((x) => x.severity === 'error').length;
    const warnings = mine.filter((x) => x.severity === 'warning').length;
    const check = h('input', {
      type: 'checkbox', checked: !excluded.has(d.index), 'aria-label': t('k8s.ui.include', { name: docTitle(d) }), title: t('k8s.ui.include', { name: docTitle(d) }),
      onchange: () => {
        const next = new Set(excluded);
        if (check.checked) next.delete(d.index);
        else next.add(d.index);
        setExcluded(next);
      },
    });
    check.dataset.key = `include-${d.index}`;
    return h('li', {},
      d.kind && state.docs.length > 1 ? check : null,
      h('button', { class: 'doc', 'aria-current': String(d.index === state.selected), onclick: () => select(d.index) },
        h('span', { class: 'badge' }, d.kind || t('k8s.ui.unknownKind')),
        h('span', { class: 'name' }, docName(d)),
        errors ? h('span', { class: 'dot text-error', title: t('ui.errors', { n: errors }) }, `✗${errors}`) : null,
        warnings ? h('span', { class: 'dot text-warning', title: t('ui.warning') }, `!${warnings}`) : null),
      h('button', {
        class: 'danger',
        title: t('k8s.ui.removeObject', { name: docTitle(d) }),
        'aria-label': t('k8s.ui.removeObject', { name: docTitle(d) }),
        onclick: () => {
          if (confirm(t('k8s.ui.confirmRemove', { name: docTitle(d) }))) edit((text) => k8s.removeDocument(text, d.index));
        },
      }, '×'));
  });

  const kind = h('select', { class: 'grow', 'aria-label': t('k8s.ui.kind'), onchange: () => { addKindChoice = kind.value; } }, kindOptions());
  kind.value = addKindChoice;
  const name = h('input', { class: 'mono', value: addNameDraft, placeholder: t('k8s.ui.optionalName'), 'aria-label': t('k8s.ui.optionalName'), oninput: () => { addNameDraft = name.value; } });
  name.dataset.key = 'new-name';

  return h('div', { class: 'card' },
    h('h2', {}, t('k8s.ui.objects')),
    items.length ? h('ul', { class: 'docs' }, items) : h('div', { class: 'empty' },
      h('div', { class: 'muted' }, t('k8s.ui.noObjects')),
      starterForm()),
    state.docs.length > 1 ? selectionControls() : null,
    h('form', {
      onsubmit: (e) => {
        e.preventDefault();
        const chosen = name.value.trim();
        addNameDraft = '';
        addKind(kind.value, chosen);
      },
    },
    h('div', { class: 'row' }, kind),
    h('div', { class: 'row' }, name, h('button', { type: 'submit' }, t('k8s.ui.addObject')))));
}

const INGRESS_CLASSES = ['nginx', 'openshift-default', 'traefik', 'haproxy', 'alb'];

// Diagnostics that mean two objects do not fit together.
const CONNECTION_CODES = ['namespace-mismatch', 'backend-port', 'selector-no-match', 'target-port', 'missing-key', 'selector-mismatch'];

const namesInFile = (kind) => state.docs.filter((d) => d.kind === kind && d.name).map((d) => d.name);

function optionList(options) {
  return options.map((o) => (typeof o === 'object' && o !== null ? { value: String(o.value), label: o.label ?? String(o.value) } : { value: String(o), label: String(o) }));
}

// Empty input means "not set": numbers and selects drop the key, text keeps an empty string.
function commit(doc, field, raw) {
  if (rendering) return;
  edit((text) => {
    if (raw === '' && (field.type === 'number' || field.type === 'select')) return k8s.removeAt(text, doc, field.path);
    // Renaming also updates the objects that refer to this one.
    if (field.path.join('.') === 'metadata.name' && raw.trim()) return k8s.renameObject(text, doc, raw.trim());
    const value = field.type === 'number' && Number.isFinite(Number(raw)) && raw.trim() !== '' ? Number(raw) : raw;
    return k8s.setValue(text, doc, field.path, value);
  });
}

/**
 * A set of checkboxes that behaves like one control: `value` is the list of ticked values.
 * `presets` adds the usual verb combinations.
 */
function checkGroup({ options, value, label, key, presets, groups, onchange }) {
  const boxes = options.map((option) => {
    const box = h('input', { type: 'checkbox', checked: value.includes(option), value: option });
    box.dataset.key = `${key}|${option}`;
    return box;
  });
  const heads = []; // one checkbox per group, and one for everything
  const sync = () => {
    for (const { box, members } of heads) {
      const usable = members.filter((b) => !b.disabled);
      const on = usable.filter((b) => b.checked).length;
      box.checked = usable.length > 0 && on === usable.length;
      box.indeterminate = on > 0 && on < usable.length;
    }
  };
  const head = (id, text, members) => {
    const box = h('input', { type: 'checkbox' });
    box.dataset.key = `${key}|group:${id}`;
    // On "input", before anything else reads the value.
    box.addEventListener('input', () => { for (const member of members) if (!member.disabled) member.checked = box.checked; });
    heads.push({ box, members });
    return h('label', { class: 'check-head' }, box, text);
  };
  const grid = (members) => h('div', { class: 'checks' }, members.map((box) => h('label', {}, box, box.value)));
  const sections = () => {
    if (!groups) return [grid(boxes)];
    const left = new Set(boxes);
    const parts = groups.map(([id, names]) => {
      const members = boxes.filter((b) => names.includes(b.value));
      for (const member of members) left.delete(member);
      return members.length ? h('div', { class: 'check-section', 'data-group': id }, head(id, t(`k8s.ui.res.${id}`), members), grid(members)) : null;
    });
    if (left.size) parts.push(h('div', { class: 'check-section' }, head('other', t('k8s.ui.res.other'), [...left]), grid([...left])));
    return [head('all', t('k8s.ui.res.all'), boxes), ...parts.filter(Boolean)];
  };
  const element = h('div', { class: 'check-group', role: 'group', 'aria-label': label });
  Object.defineProperty(element, 'value', {
    get: () => boxes.filter((b) => b.checked).map((b) => b.value),
    set: (next) => { for (const box of boxes) box.checked = [].concat(next).includes(box.value); sync(); },
  });
  element.addEventListener('input', sync);
  // Hides a group that cannot be used here, and takes its ticks back.
  element.allow = (id, allowed) => {
    const section = element.querySelector(`[data-group="${id}"]`);
    if (!section) return;
    section.hidden = !allowed;
    for (const box of section.querySelectorAll('.checks input')) {
      box.disabled = !allowed;
      if (!allowed) box.checked = false;
    }
    sync();
  };
  const preset = (name, verbs) => h('button', {
    type: 'button',
    class: 'link',
    onclick: () => {
      element.value = verbs;
      element.dispatchEvent(new Event('input'));
      onchange?.();
    },
  }, t(`k8s.ui.preset.${name}`));
  element.append(...[
    h('span', { class: 'muted title' }, label),
    presets ? h('div', { class: 'presets' }, preset('read', READ_VERBS), preset('write', WRITE_VERBS), preset('all', VERBS), preset('none', [])) : null,
    ...sections(),
  ].filter(Boolean));
  sync();
  if (onchange) element.addEventListener('change', onchange);
  return element;
}

// The YAML key beside the label, unless the label already is that word.
function yamlKey(field, name) {
  if (!field.labelKey || field.path.at(-1) === 'gpuType') return null;
  const key = String(field.path.findLast((p) => typeof p === 'string'));
  const plain = (s) => s.toLowerCase().replace(/[^a-z]/g, '');
  return plain(name) === plain(key) || (key === 'image' && /image|이미지|镜像|イメージ/i.test(name)) ? null : h('code', { class: 'yaml-key' }, key);
}

function fieldRow(doc, field, id) {
  const name = field.labelKey ? t(field.labelKey) : field.label ?? String(field.path.at(-1));
  const key = `${doc}|${JSON.stringify(field.path)}`;
  const value = field.value === undefined || field.value === null ? '' : String(field.value);
  const hidden = field.secret && !revealed.has(key);
  if (field.type === 'checks') {
    const group = checkGroup({ options: field.options, value: field.value, label: name, key, presets: field.presets, groups: field.path.at(-1) === 'resources' ? RESOURCE_GROUPS : null, onchange: () => commit(doc, field, group.value) });
    return h('div', { class: 'field wide' }, group, field.removable ? h('button', {
      class: 'link danger',
      onclick: () => edit((text) => k8s.removeAt(text, doc, field.path)),
    }, t('ui.delete')) : null);
  }
  let control;
  if (field.type === 'boolean') {
    control = h('input', { id, type: 'checkbox', checked: field.value === true || field.value === 'true' });
  } else if (field.type === 'select') {
    const options = optionList(field.options ?? []);
    if (value && !options.some((o) => o.value === value)) options.unshift({ value, label: value });
    if (!options.some((o) => o.value === '')) options.unshift({ value: '', label: t('k8s.ui.notSet') });
    control = h('select', { id, class: 'mono' }, options.map((o) => h('option', { value: o.value }, o.label || t('k8s.ui.notSet'))));
    control.value = value;
  } else if (field.type === 'text' || value.includes('\n')) {
    control = h('textarea', { id, class: `mono${hidden ? ' masked' : ''}`, spellcheck: 'false', rows: Math.min(8, value.split('\n').length + 1) });
    control.value = value;
  } else {
    control = h('input', { id, class: 'mono', type: hidden ? 'password' : 'text', value, spellcheck: 'false', autocomplete: 'off', inputMode: field.type === 'number' ? 'numeric' : 'text' });
  }
  control.dataset.key = key;
  control.addEventListener('change', () => commit(doc, field, field.type === 'boolean' ? control.checked : control.value));
  if (control.type !== 'checkbox' && control.tagName !== 'SELECT' && field.path.join('.') !== 'metadata.name') {
    if (field.path.at(-1) === 'image') attachChoices(control, COMMON_IMAGES.filter((i) => i !== 'scratch'));
    if (field.path.at(-1) === 'ingressClassName') attachChoices(control, INGRESS_CLASSES);
    if (field.path.at(-1) === 'serviceAccountName') attachChoices(control, () => ['default', ...namesInFile('ServiceAccount')]);
    if (field.path.at(-1) === 'namespace') attachChoices(control, () => namesInFile('Namespace'));
    if (field.path.join('.') === 'roleRef.name') {
      const roleKind = () => state.roleKind ?? 'Role';
      attachChoices(control, () => [...namesInFile(roleKind()), ...(roleKind() === 'ClusterRole' ? DEFAULT_CLUSTER_ROLES : [])]);
    }
    if (field.path[0] === 'subjects' && field.path.at(-1) === 'name') attachChoices(control, () => namesInFile('ServiceAccount'));
    if (field.path.at(-2) === 'annotations') attachChoices(control, ANNOTATIONS[field.path.at(-1)]?.values ?? []);
    liveInput(control, (raw) => {
      // A half-typed number waits until it is one.
      if (field.type === 'number' && !/^\d+$/.test(raw)) return;
      liveEdit((text) => k8s.setValue(text, doc, field.path, field.type === 'number' ? Number(raw) : raw));
    }, typing, () => { leftSignature = ''; scheduleLeft(); });
  }

  // Known annotations say which form their value takes.
  const rule = field.path.at(-2) === 'annotations' ? ANNOTATIONS[field.path.at(-1)] : null;
  return h('div', { class: 'field' },
    // The real YAML key is shown next to the friendly name.
    h('label', { htmlFor: id, title: field.path.join('.') }, name,
      yamlKey(field, name)),
    h('div', { class: 'control' },
      control,
      field.secret ? h('button', {
        class: 'link',
        'aria-pressed': String(!hidden),
        onclick: () => {
          if (revealed.has(key)) revealed.delete(key);
          else revealed.add(key);
          leftSignature = '';
          scheduleLeft();
        },
      }, hidden ? t('k8s.ui.show') : t('k8s.ui.hide')) : null,
      field.removable ? h('button', {
        class: 'danger',
        title: t('k8s.ui.removeField', { name }),
        'aria-label': t('k8s.ui.removeField', { name }),
        onclick: () => edit((text) => k8s.removeAt(text, doc, field.path)),
      }, '×') : null),
    rule?.hint ? h('div', { class: 'muted' }, t(rule.hint)) : null);
}

function addForm(doc, kind, group) {
  const { add } = group;
  const title = add.labelKey ? t(add.labelKey) : t('ui.add');
  const controls = add.inputs.map((input, i) => {
    const label = input.labelKey ? t(input.labelKey) : input.label ?? input.name;
    const key = `add|${doc}|${group.id}|${JSON.stringify(add.path)}|${input.name}`;
    const secret = kind === 'Secret' && add.type === 'data' && i > 0;
    let control;
    if (input.type === 'checks') {
      control = checkGroup({ options: input.options.map((o) => o.value), value: input.value, label, key, presets: input.presets, groups: input.name === 'resources' ? RESOURCE_GROUPS : null });
    } else if (input.type === 'select' || input.type === 'boolean') {
      const options = optionList(input.options ?? (input.type === 'boolean' ? ['false', 'true'] : []));
      control = h('select', { 'aria-label': label, title: label }, options.map((o, n) => h('option', { value: o.value }, input.options?.[n]?.labelKey ? t(input.options[n].labelKey) : o.label)));
    } else if (input.type === 'text') {
      control = h('textarea', { class: `mono${secret ? ' masked' : ''}`, placeholder: label, 'aria-label': label, spellcheck: 'false' });
    } else {
      control = h('input', { class: 'mono', type: secret ? 'password' : 'text', placeholder: label, 'aria-label': label, autocomplete: 'off', spellcheck: 'false', inputMode: input.type === 'number' ? 'numeric' : 'text' });
    }
    const target = String(add.path.at(-1));
    if (input.name === 'key' && control.tagName === 'INPUT') {
      // Pod templates take what a workload takes.
      const owner = add.path.includes('template') ? 'Deployment' : kind;
      if (target === 'annotations') attachChoices(control, annotationKeysFor(owner));
      if (['labels', 'selector', 'matchLabels'].includes(target)) attachChoices(control, LABEL_NAMES.filter((name) => labelFits(name, owner)));
    }
    if (input.name === 'image') attachChoices(control, COMMON_IMAGES.filter((i) => i !== 'scratch'));
    if (drafts.has(key)) control.value = drafts.get(key);
    control.dataset.key = key;
    control.addEventListener('input', () => drafts.set(key, control.value));
    return { name: input.name, key, control };
  });

  // A built-in level brings its own permissions, so the checkboxes only matter for a new role.
  if (add.type === 'grant') {
    const level = controls.find((c) => c.name === 'level').control;
    const show = () => { for (const c of controls) if (['resources', 'verbs'].includes(c.name)) c.control.hidden = level.value !== ''; };
    level.addEventListener('change', show);
    show();
    // Cluster-wide resources need the whole cluster as the scope.
    const scope = controls.find((c) => c.name === 'scope').control;
    const resources = controls.find((c) => c.name === 'resources').control;
    const fit = () => resources.allow('cluster', scope.value === 'cluster');
    scope.addEventListener('change', fit);
    fit();
  }

  // For annotations the value choices and the expected format follow the chosen key.
  let hint = null;
  if (String(add.path.at(-1)) === 'annotations') {
    const [keyInput, valueInput] = controls.map((c) => c.control);
    const rule = () => (Object.hasOwn(ANNOTATIONS, keyInput.value) ? ANNOTATIONS[keyInput.value] : null);
    hint = h('div', { class: 'muted' });
    const show = () => { hint.textContent = rule()?.hint ? t(rule().hint) : ''; };
    for (const type of ['input', 'change', 'blur']) keyInput.addEventListener(type, show);
    attachChoices(valueInput, () => rule()?.values ?? []);
    show();
  }

  return h('form', {
    class: 'add',
    onsubmit: (e) => {
      e.preventDefault();
      const values = Object.fromEntries(controls.map((c) => [c.name, c.control.value]));
      if (controls.length && controls.every((c) => c.control.hidden || ![].concat(c.control.value).join('').trim())) { toast(t('ui.enterValue')); return; }
      const kept = controls.filter((c) => drafts.has(c.key)).map((c) => [c.key, drafts.get(c.key)]);
      for (const c of controls) drafts.delete(c.key);
      if (!edit((text) => k8s.addItem(text, doc, add, values))) for (const [k, v] of kept) drafts.set(k, v);
    },
  },
  h('div', { class: 'title' }, title),
  controls.map((c) => c.control),
  hint,
  h('button', { type: 'submit' }, t('ui.add')));
}

// Namespace and labels shared by several objects, changed in one go.
const sharedDraft = {};

function sharedCard() {
  if (state.docs.length < 2) return null;
  const chosen = selectedIndexes();
  const info = safe('shared', () => k8s.shared(fullText, chosen), null);
  if (!info) return null;
  const apply = (fn) => {
    if (!chosen.length) { toast(t('k8s.ui.nothingSelected')); return; }
    const before = fullText;
    if (edit(fn)) toast(t(fullText === before ? 'k8s.ui.nothingToApply' : 'k8s.ui.applied'));
  };
  const input = (key, value, placeholder) => {
    const el = h('input', { class: 'mono', value: sharedDraft[key] ?? value, placeholder, 'aria-label': placeholder, spellcheck: 'false' });
    el.dataset.key = `shared-${key}`;
    el.addEventListener('input', () => { sharedDraft[key] = el.value; });
    return el;
  };
  const form = (title, controls, run) => h('form', {
    class: 'add',
    onsubmit: (e) => { e.preventDefault(); run(); },
  }, h('div', { class: 'title' }, title), controls, h('button', { type: 'submit' }, t('k8s.ui.apply')));

  const same = info.namespaces.length === 1;
  const mixed = same ? '' : t('k8s.ui.sharedMixed', { values: info.namespaces.map((n) => n || t('k8s.ui.sharedNone')).join(', ') });
  const namespace = input('namespace', same ? info.namespaces[0] : '', mixed || 'namespace');
  const parts = [form(t('k8s.ui.sharedNamespace'), [namespace, mixed ? h('div', { class: 'muted' }, mixed) : null], () => {
    delete sharedDraft.namespace;
    apply((text) => k8s.setNamespaceAll(text, namespace.value.trim(), chosen));
  })];

  if (info.labels.length) {
    const choices = info.labels.flatMap(({ key, values }) => values.map((value) => ({ key, value })));
    const which = h('select', { class: 'mono', 'aria-label': t('k8s.ui.sharedRename') },
      choices.map((c, i) => h('option', { value: String(i) }, `${c.key}: ${c.value}`)));
    const next = input('newValue', '', t('k8s.ui.sharedNewValue'));
    parts.push(form(t('k8s.ui.sharedRename'), [which, next], () => {
      const picked = choices[Number(which.value)];
      if (!next.value.trim()) { toast(t('ui.enterValue')); return; }
      delete sharedDraft.newValue;
      apply((text) => k8s.renameLabelAll(text, picked.key, picked.value, next.value.trim(), selectedIndexes()));
    }));
  }

  const key = input('labelKey', '', t('k8s.field.key'));
  const value = input('labelValue', '', t('k8s.field.value'));
  attachChoices(key, LABEL_NAMES.filter((name) => !isKindSpecificLabel(name)));
  parts.push(form(t('k8s.ui.sharedAddLabel'), [key, value], () => {
    if (!key.value.trim() || !value.value.trim()) { toast(t('ui.enterValue')); return; }
    delete sharedDraft.labelKey;
    delete sharedDraft.labelValue;
    apply((text) => k8s.addLabelAll(text, key.value.trim(), value.value.trim(), chosen));
  }));

  return collapsible(h('div', { class: 'card' }, h('h2', {}, t('k8s.ui.shared')),
    h('div', { class: 'muted' }, t('k8s.ui.selected', { count: chosen.length, total: state.docs.length })),
    parts), 'k8s:shared', t('k8s.ui.shared'));
}

function formCards() {
  const doc = state.docs.find((d) => d.index === state.selected);
  if (!doc) return [];
  // Messages appear in a card only when the form cannot be built.
  const header = h('div', { class: 'card' }, h('h2', {}, docTitle(doc)));

  let form = null;
  try {
    form = k8s.form(fullText, doc.index);
    state.roleKind = form.groups.flatMap((g) => g.fields).find((f) => f.path.join('.') === 'roleRef.kind')?.value;
  } catch (e) {
    console.warn('[FORM] not available:', e.key ?? e.message);
    if (!state.errors.length) header.append(h('p', { class: 'text-error' }, errorText(e)));
  }

  if (!form?.groups?.length) {
    const broken = state.errors[0];
    if (broken) {
      header.append(
        h('p', { class: 'text-error' }, t('k8s.ui.syntaxFirst')),
        h('button', { onclick: () => goToLine(broken.line) }, t('k8s.ui.goToError', { line: broken.line })));
    } else {
      header.append(h('p', { class: 'muted' }, t('k8s.ui.textOnly')));
    }
    return [header];
  }

  let n = 0;
  return [...form.groups.map((group) => {
    const title = [group.labelKey ? t(group.labelKey, group.params) : group.id, group.label].filter(Boolean).join(' · ');
    // Lists of entries show how many there are, so a folded section is still informative.
    const counted = ['labels', 'annotations', 'podLabels', 'podAnnotations', 'data', 'stringData'].includes(group.id);
    const count = counted && group.fields.length ? ` (${group.fields.length})` : '';
    const card = h('div', { class: 'card' },
      h('h2', {}, `${title}${count}`),
      group.fields.map((field) => fieldRow(doc.index, field, `field-${n++}`)),
      group.add ? addForm(doc.index, form.kind, group) : null,
      group.remove ? h('button', { class: 'link danger', onclick: () => edit((text) => k8s.removeAt(text, doc.index, group.remove, true)) }, t('ui.delete')) : null);
    return collapsible(card, `k8s:${form.kind}:${group.id}`, title);
  })];
}

function renderLeft() {
  if (typing.control?.isConnected && typing.control === document.activeElement) return;
  typing.recorded = null;
  forgetSelectionIfShrunk();
  const signature = JSON.stringify([lang, state.selected, [...excluded], fullText, state.diagnostics.map((d) => `${d.doc}${d.severity}`)]);
  if (signature === leftSignature) return;
  leftSignature = signature;

  const left = $('left');
  const active = left.contains(document.activeElement) ? document.activeElement : null;
  const focusKey = active?.dataset.key;
  const caret = active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
  const scroll = left.scrollTop;

  rendering = true;
  closeChoices();
  try {
    left.replaceChildren(
      h('ol', { class: 'steps' }, ['k8s.ui.step1', 'k8s.ui.step2', 'k8s.ui.step3'].map((key) => h('li', {}, t(key)))),
      foldButtons(left, t),
      ...[collapsible(documentsCard(), 'k8s:objects', t('k8s.ui.objects'), { open: true }), sharedCard(), ...formCards()].filter(Boolean));
  } finally {
    rendering = false;
  }

  left.scrollTop = scroll;
  if (!focusKey) return;
  const next = [...left.querySelectorAll('[data-key]')].find((el) => el.dataset.key === focusKey);
  if (!next) return;
  next.focus({ preventScroll: true });
  if (caret && typeof next.selectionStart === 'number') next.setSelectionRange(...caret);
}

// ---------- right: connections, images, Dockerfile ----------
function renderOverview() {
  const { objects, links } = safe('summary', () => k8s.summary(fullText), { objects: [], links: [] });
  const nameOf = (index) => {
    const o = objects.find((x) => x.doc === index) ?? state.docs.find((x) => x.index === index);
    return o ? `${o.kind} ${o.name ?? t('k8s.ui.unnamed')}` : `#${index + 1}`;
  };
  const linkItem = (link) => {
    const missing = link.to === null || link.to === undefined;
    const target = missing ? `${link.label} (${t('k8s.ui.notInFile')})` : `${nameOf(link.to)}${link.label ? ` · ${link.label}` : ''}`;
    // ✓ connected · ! connected but something does not match · ? not in this file
    const problem = !missing && state.diagnostics.some((d) => d.doc === link.from && CONNECTION_CODES.includes(d.code));
    const [mark, tone] = missing ? ['?', 'muted'] : problem ? ['!', 'text-warning'] : ['✓', 'text-ok'];
    return h('li', { class: missing ? 'missing' : '' }, h('strong', { class: tone }, `${mark} `), `${t(`k8s.ui.link.${link.type}`)}: `,
      missing ? target : h('button', { class: 'link', onclick: () => select(link.to) }, target));
  };

  $('overview').replaceChildren(h('div', { class: 'card' },
    h('h2', {}, t('k8s.ui.overview')),
    objects.length ? objects.map((o) => {
      const out = links.filter((l) => l.from === o.doc);
      return h('div', {},
        h('button', { class: `object${o.doc === state.selected ? ' selected' : ''}`, onclick: () => select(o.doc) },
          h('strong', {}, o.kind ?? t('k8s.ui.unknownKind')), ' ', o.name ?? t('k8s.ui.unnamed'),
          (o.lines ?? []).map((line) => h('span', { class: 'line' }, line))),
        out.length ? h('ul', { class: 'links' }, out.map(linkItem)) : null);
    }) : h('div', { class: 'muted' }, t('k8s.ui.noOverview'))));
}

// Replaces the tag of every container that uses `ref`, found through the form fields.
function useTag(ref, tag) {
  const name = ref.split('@')[0];
  const repo = name.lastIndexOf(':') > name.lastIndexOf('/') ? name.slice(0, name.lastIndexOf(':')) : name;
  edit((text) => {
    let out = text;
    for (const doc of new Set(state.images.filter((i) => i.ref === ref).map((i) => i.doc))) {
      const fields = k8s.form(out, doc).groups.flatMap((g) => g.fields);
      for (const field of fields.filter((f) => f.value === ref && f.path.at(-1) === 'image')) {
        out = k8s.setValue(out, doc, field.path, `${repo}:${tag}`);
      }
    }
    return out;
  });
}

function imageStatus(ref) {
  const r = state.imageResults.get(ref);
  if (!r) return h('div', { class: 'muted' }, t('k8s.ui.notChecked'));
  if (r.status === 'checking') return h('div', { class: 'muted', role: 'status' }, h('span', { class: 'spinner' }), t('ui.checking'));
  if (r.status === 'exists') {
    if (r.platformMissing) return h('div', { class: 'text-error' }, `✗ ${t('diag.platformMissing', { ref, platform: PLATFORM })}`);
    return h('div', { class: 'text-ok', title: r.digest ?? '' }, `✓ ${t('ui.exists', { ref })}`);
  }
  const bad = r.status === 'not_found' || r.status === 'invalid';
  return h('div', { class: bad ? 'text-error' : 'text-warning' }, `${bad ? '✗' : '?'} ${t(r.key, r.params)}`,
    r.suggestions?.length ? h('div', { class: 'muted' }, `${t('ui.similar')} `,
      r.suggestions.map((tag) => h('button', { class: 'link', onclick: () => useTag(ref, tag) }, `${tag} `))) : null);
}

function renderImages() {
  const refs = [...new Set(state.images.map((i) => i.ref).filter(Boolean))];
  $('images').replaceChildren(h('div', { class: 'card' },
    h('h2', {}, t('k8s.ui.imagesTitle')),
    refs.length ? [
      refs.map((ref) => h('div', { class: 'image' },
        h('button', {
          class: 'link mono',
          onclick: () => {
            const entry = state.images.find((i) => i.ref === ref);
            select(entry.doc, { scroll: false });
            goToLine(entry.line);
          },
        }, ref),
        imageStatus(ref))),
      h('button', { onclick: checkImages, disabled: $('check').disabled }, t('k8s.ui.check')),
    ] : h('div', { class: 'muted' }, t('k8s.ui.noImages'))));
}

function renderDockerfile() {
  const d = state.docker;
  const toggle = h('input', {
    type: 'checkbox',
    checked: state.linked,
    onchange: () => {
      state.linked = toggle.checked;
      try {
        localStorage.setItem(LINK_STORE, state.linked ? 'on' : 'off');
      } catch (e) {
        console.warn('[STORE] link setting not saved:', e.message);
      }
      refresh();
    },
  });
  const rows = d ? [
    [t('k8s.ui.linkedBase'), d.baseRef],
    ['EXPOSE', d.image.expose.join(', ') || t('ui.none')],
    ['USER', d.image.user ?? t('ui.none')],
    ['ENTRYPOINT', d.image.entrypoint ? JSON.stringify(d.image.entrypoint) : t('ui.none')],
    ['CMD', d.image.cmd ? JSON.stringify(d.image.cmd) : t('ui.none')],
  ] : [];
  $('dockerfile').replaceChildren(h('div', { class: 'card' },
    h('h2', {}, t('k8s.ui.linkedTitle')),
    h('label', { class: 'toggle' }, toggle, t('k8s.ui.linkedUse')),
    d ? [
      h('div', { class: 'mono' }, d.name),
      h('table', {}, h('tbody', {}, rows.map(([k, v]) => h('tr', {}, h('td', {}, k), h('td', { class: 'mono' }, v))))),
      d.image.known ? null : h('p', { class: 'muted' }, t('k8s.ui.linkedUnknown')),
    ] : h('p', { class: 'muted' }, t('k8s.ui.linkedNone')),
    h('a', { href: './' }, t('k8s.ui.linkedOpen'))));
}

function renderSide() {
  renderOverview();
  renderImages();
  renderDockerfile();
  renderHelm();
}

// ---------- image check ----------
async function checkImages() {
  const refs = [...new Set(state.images.map((i) => i.ref).filter(Boolean))];
  if (!refs.length) { toast(t('ui.nothingToCheck')); return; }
  $('check').disabled = true;
  for (const ref of refs) state.imageResults.set(ref, { status: 'checking' });
  let done = 0;
  const progress = () => $('check').replaceChildren(h('span', { class: 'spinner' }), t('ui.checkingCount', { done, total: refs.length }));
  progress();
  refresh();
  await Promise.all(refs.map(async (ref) => {
    try {
      const query = new URLSearchParams({ ref, platform: PLATFORM });
      const res = await fetch(`/api/check-image?${query}`);
      const body = await res.json();
      state.imageResults.set(ref, body.status ? body : { status: 'error', key: 'reg.http', params: { status: res.status } });
    } catch (e) {
      console.error('[CHECK] failed:', ref, e.message);
      state.imageResults.set(ref, { status: 'error', key: 'ui.serverDown' });
    }
    done += 1;
    progress();
    refresh();
  }));
  $('check').disabled = false;
  $('check').textContent = t('k8s.ui.check');
  refresh();
}

// ---------- files ----------
function save() {
  const url = URL.createObjectURL(new Blob([fullText], { type: 'text/yaml' }));
  h('a', { href: url, download: $('filename').value || 'k8s.yaml' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  state.downloaded = fullText;
}

async function openFile(file) {
  if (!file || !k8s) return;
  if (file.size > MAX_FILE) { toast(t('ui.tooBig')); return; }
  try {
    const text = (await file.text()).replace(/\r\n?/g, '\n');
    $('filename').value = file.name;
    state.selected = 0;
    excluded.clear();
    view = null;
    state.downloaded = text;
    revealed.clear();
    drafts.clear();
    if (text === fullText) refresh();
    else setText(text);
    toast(t('ui.opened', { name: file.name }));
  } catch (e) {
    console.error('[OPEN] failed:', file.name, e.message);
    toast(t('ui.readFailed'));
  }
}

// ---------- language ----------
function applyLanguage(next) {
  lang = normalizeLang(next);
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
  document.title = t('k8s.ui.pageTitle');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-label]')) el.setAttribute('aria-label', t(el.dataset.i18nLabel));
  $('new').replaceChildren(h('option', { value: '' }, t('ui.new')), ...(k8s ? kindOptions() : []));
  $('language').value = lang;
  $('suggest').title = t('c.hint');
  $('keys').title = 'F1';
  relabelPanels();
  relabelVersion();
}

// ---------- events and start ----------
source.addEventListener('input', () => {
  const now = Date.now();
  if (now - typingAt > 800) remember(lastSaved);
  typingAt = now;
  const visible = view ? visibleIndexes() : null;
  if (visible) {
    // Write the edited part back into the whole file and keep what is hidden hidden.
    const merged = mergeView(fullText, visible, source.value);
    fullText = merged.text;
    const total = splitDocuments(fullText).length;
    excluded.clear();
    for (let i = 0; i < total; i++) if (!merged.visible.includes(i)) excluded.add(i);
    knownCount = total;
    view = makeView(fullText, merged.visible);
  } else {
    fullText = source.value;
  }
  lastSaved = fullText;
  refresh();
  followCursor();
});
source.addEventListener('scroll', syncScroll);
source.addEventListener('click', followCursor);
source.addEventListener('keyup', (e) => { if (/^(Arrow|Page|Home|End)/.test(e.key)) followCursor(); });
source.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey)) return;
  const key = e.key.toLowerCase();
  if (key === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
  else if (key === 'y') { e.preventDefault(); redo(); }
});
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (k8s) save(); }
});
// Should a pointerup ever get lost, the next key press frees the form again.
document.addEventListener('keydown', () => { pointerDown = false; }, true);
// A native select popup may swallow pointerup, so selects do not hold the form back.
document.addEventListener('pointerdown', (e) => { pointerDown = !e.target.closest?.('select'); }, true);
for (const type of ['pointerup', 'pointercancel', 'dragend']) {
  document.addEventListener(type, () => {
    pointerDown = false;
    if (leftPending) { leftPending = false; scheduleLeft(); }
  }, true);
}

$('open').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (e) => { openFile(e.target.files[0]); e.target.value = ''; });
$('save').addEventListener('click', save);
$('undo').addEventListener('click', undo);
$('redo').addEventListener('click', redo);
$('check').addEventListener('click', checkImages);
attachHelp($('help'), () => lang, t);
relabelPanels = attachPanels(document.querySelector('main'), t);
relabelVersion = attachVersion($('version'), t);
relabelPanels();
attachServerFiles($('serverfiles'), t, {
  current: () => ({ name: $('filename').value || 'k8s.yaml', content: fullText }),
  load: (name, content) => openFile(new File([content], name)),
  fits: (name) => /\.(ya?ml|json)$/i.test(name),
});
attachRegistryAdmin($('registries'), t, () => {
  const checked = state.imageResults.size > 0;
  state.imageResults.clear();
  if (checked) checkImages(); else refresh();
});
$('filename').addEventListener('change', autosave);
$('new').addEventListener('change', (e) => {
  const kind = e.target.value;
  e.target.value = '';
  if (KINDS.includes(kind)) addKind(kind);
});
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  openFile(e.dataTransfer.files[0]);
});
// The Dockerfile may change in another tab.
window.addEventListener('storage', (e) => {
  if (e.key !== DOCKER_STORE) return;
  state.docker = readDockerfile();
  refresh();
});
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  state.docker = readDockerfile();
  refresh();
});
// A Secret has no autosaved copy, so leaving would lose unsaved work.
window.addEventListener('beforeunload', (e) => {
  if (state.secret && fullText !== state.downloaded) e.preventDefault();
});

// Suggestions in the editor and choices for image fields.
const suggestions = attachAutocomplete({
  textarea: source, t, indent: true,
  complete: (text, cursor) => completeK8s(text, cursor, { image: state.linked ? state.docker?.image ?? null : null, file: fullText }),
});
$('suggest').addEventListener('click', suggestions.open);
attachKeys(source, { unit: '  ' });
attachShortcutHelp($('keys'), t);

for (const [code, name] of Object.entries(LANGUAGES)) $('language').append(h('option', { value: code }, name));
$('language').addEventListener('change', (e) => {
  applyLanguage(e.target.value);
  try {
    localStorage.setItem(LANG_STORE, lang);
  } catch (err) {
    console.warn('[STORE] language not saved:', err.message);
  }
  refresh();
});

let saved = null;
let savedLang = null;
try {
  savedLang = localStorage.getItem(LANG_STORE);
  state.linked = localStorage.getItem(LINK_STORE) !== 'off';
  saved = JSON.parse(localStorage.getItem(STORE));
} catch (e) {
  console.warn('[STORE] could not read saved content:', e.message);
}
// English is the default; ?lang= or an earlier choice overrides it.
const startLang = new URLSearchParams(location.search).get('lang') ?? savedLang ?? 'en';
applyLanguage(startLang);

try {
  const YAML = await import('/vendor/yaml/index.js');
  k8s = createK8s(YAML);
  renderHelm = createHelmCard({ root: $('helm'), h, t, helm: createHelm(YAML), text: () => fullText, toast });
  setFull(saved?.text ?? starter());
  $('filename').value = saved?.name || 'k8s.yaml';
  lastSaved = fullText;
  state.docker = readDockerfile();
  for (const id of ['new', 'open', 'save', 'check', 'source', 'suggest']) $(id).disabled = false;
  applyLanguage(lang);
  refresh();
} catch (e) {
  console.error('[START] failed:', e);
  toast(t('k8s.ui.loadFailed'));
  $('left').replaceChildren(h('div', { class: 'card text-error' }, t('k8s.ui.loadFailed')));
}
