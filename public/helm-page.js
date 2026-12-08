// The Helm page: edit the files of a chart, check them, and (when the server allows it) let helm
// lint and render them. Everything is kept in this browser until you download the chart.

import { LANGUAGES, translate, normalizeLang } from './core/i18n.js';
import { K8S_UI_MESSAGES } from './k8s-ui-i18n.js';
import { HELM_MESSAGES } from './helm-i18n.js';
import { createK8s } from './core/k8s.js';
import { createHelm } from './core/helm.js';
import { completeHelm } from './core/complete-helm.js';
import { attachAutocomplete } from './autocomplete.js';
import { attachActionClosing } from './helm-closing.js';
import { createHelmCheck, subchartValues, fromSubchart } from './core/helm-check.js';
import { isChartPath } from './core/helm-path.js';
import { insertKey } from './core/yaml-insert.js';
import { HELM_EXAMPLES, PER_NAME, fromExample, addEntry, valuesKey } from './helm-examples.js';
import { createTar, readTar } from './core/tar.js';
import { chartFromEntries, expandSubcharts, MAX_FILE, MAX_UNPACKED, PACKED_SUBCHART } from './core/chart-import.js';
import { attachKeys, attachShortcutHelp } from './editing.js';
import { attachHelp } from './help.js';
import { attachPanels } from './panels.js';
import { attachVersion } from './version.js';

const YAML = await import('/vendor/yaml/index.js');
const k8s = createK8s(YAML);
const generator = createHelm(YAML);
const checker = createHelmCheck(YAML);

const $ = (id) => document.getElementById(id);
const source = $('source');
const STORE = 'containereditor.helm.v1';
const K8S_STORE = 'containereditor.k8s.v1';
const LANG_STORE = 'containereditor.v1.lang';

let lang = 'en';
const t = (key, params = {}) => {
  const entry = HELM_MESSAGES[key] ?? K8S_UI_MESSAGES[key];
  if (!entry) return translate(lang, key, params);
  return entry[Object.keys(LANGUAGES).indexOf(lang)].replace(/\{(\w+)\}/g, (m, name) => (Object.hasOwn(params, name) ? String(params[name]) : m));
};

const state = {
  files: [], selected: 'Chart.yaml', namespace: 'default', release: 'preview',
  problems: [], // findings of the editor's own checks
  run: null, // the last answer of helm: { action, ok, output, errors, cut, findings, stale }
  helm: null, // { enabled, version } once asked
  busy: false,
  skipped: [], // files of an opened chart that could not be taken in
};

// The elements this page makes. The name passed to createElement always comes from this list,
// so nothing typed into the page can choose what element is created.
const TAGS = ['a', 'button', 'div', 'form', 'h2', 'input', 'label', 'li', 'optgroup', 'option', 'pre', 'select', 'span', 'ul'];

function h(tag, props = {}, ...children) {
  const el = document.createElement(TAGS.find((name) => name === tag) ?? 'span');
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list' && k !== 'spellcheck') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
/** replaceChildren that leaves out what is not there (null, false). */
const fill = (el, ...children) => el.replaceChildren(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));

let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
}

// ---------- the files ----------
const rank = (path) => (path === 'Chart.yaml' ? 0 : path === 'values.yaml' ? 1 : path.startsWith('templates/') ? 2 : path.startsWith('crds/') ? 3 : 4);
const sorted = (files) => [...files].sort((a, b) => rank(a.path) - rank(b.path) || a.path.localeCompare(b.path));
const current = () => state.files.find((f) => f.path === state.selected);

function starter() {
  const text = k8s.addDocument(k8s.addDocument('', 'Deployment'), 'Service');
  return generator.build(text, { name: 'my-app' }).files;
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (Array.isArray(saved?.files) && saved.files.every((f) => typeof f.path === 'string' && typeof f.content === 'string')) {
      state.files = sorted(saved.files);
      state.selected = saved.selected ?? 'Chart.yaml';
      state.namespace = saved.namespace || 'default';
      state.release = saved.release || 'preview';
      state.skipped = Array.isArray(saved.skipped) ? saved.skipped : [];
      return;
    }
  } catch (e) {
    console.warn('[STORE] not readable:', e.message);
  }
  state.files = sorted(starter());
  setTimeout(() => toast(t('helm.ui.fresh')), 400);
}
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ skipped: state.skipped, files: state.files, selected: state.selected, namespace: state.namespace, release: state.release }));
  } catch (e) {
    console.warn('[STORE] autosave failed:', e.message);
    toast(t('helm.ui.notSaved'));
  }
}

function select(path, line = null) {
  if (!state.files.some((f) => f.path === path)) path = 'Chart.yaml';
  state.selected = path;
  source.value = current()?.content ?? '';
  source.scrollTop = 0;
  renderAll();
  if (line) goToLine(line);
  save();
}

function goToLine(line) {
  const lines = source.value.split('\n');
  const start = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
  source.focus();
  source.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
  source.scrollTop = Math.max(0, (line - 5) * 20);
  syncScroll();
}

// ---------- checks ----------
const diagText = (d) => (d.text ?? t(`helm.diag.${d.code}`, d.params));

function allFindings() {
  const own = state.problems.map((d) => ({ ...d, source: 'editor' }));
  const helm = (state.run?.findings ?? []).map((f) => ({ file: f.file ?? '', line: f.line ?? 1, severity: f.severity, text: f.text, source: 'helm' }));
  return [...own, ...helm].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

let checkTimer;
function scheduleCheck() {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(() => {
    state.problems = checker.check(state.files);
    if (state.run) state.run.stale = true;
    renderProblems();
    if (state.selected === 'Chart.yaml') renderRun();
    renderEditor();
    renderLeft();
    renderRun();
  }, 150);
}

// ---------- the editor ----------
const ACTION = /\{\{[\s\S]*?\}\}/g;
const WORDS = /\b(if|else|end|range|with|define|template|block|include|default|required|quote|toYaml|nindent|indent|printf|tpl)\b/g;
function highlightLine(line, yaml) {
  if (yaml && /^\s*#/.test(line)) return [h('span', { class: 'com' }, line)];
  const out = [];
  let at = 0;
  const plain = (text) => {
    if (!text) return;
    const key = yaml ? /^(\s*(?:- )?)([^\s#:{}][^:#{}]*?)(:)(?=\s|$)/.exec(text) : null;
    if (key && at === 0) out.push(key[1], h('span', { class: 'kw' }, key[2] + key[3]), text.slice(key[0].length));
    else out.push(text);
  };
  for (const m of line.matchAll(ACTION)) {
    plain(line.slice(at, m.index));
    at = m.index;
    const body = m[0].replace(WORDS, '\u0000$1\u0001').split(/[\u0000\u0001]/);
    out.push(h('span', { class: 'tpl' }, ...body.map((part, i) => (i % 2 ? h('span', { class: 'kw' }, part) : part))));
    at = m.index + m[0].length;
  }
  plain(line.slice(at));
  return out;
}

function syncScroll() {
  $('highlight').scrollTop = source.scrollTop;
  $('highlight').scrollLeft = source.scrollLeft;
  $('gutter').scrollTop = source.scrollTop;
}
source.addEventListener('scroll', syncScroll);

function renderEditor() {
  const file = current();
  const lines = source.value.split('\n');
  const yaml = /\.ya?ml$/i.test(state.selected);
  const severity = {};
  for (const d of allFindings().filter((f) => f.file === state.selected)) {
    if (d.severity === 'error' || (d.severity === 'warning' && severity[d.line] !== 'error')) severity[d.line] = d.severity;
  }
  $('gutter').replaceChildren(...lines.map((_, i) => h('span', { class: severity[i + 1] }, String(i + 1))), h('span', {}, ' '), h('span', {}, ' '));
  $('highlight').replaceChildren(...lines.flatMap((l) => [...highlightLine(l, yaml), '\n']), '\n\n');
  $('filebar').textContent = file ? `${file.path}` : '';
  source.disabled = !file;
  syncScroll();
}

function renderProblems() {
  const found = allFindings();
  const count = (s) => found.filter((d) => d.severity === s).length;
  const errors = count('error');
  const missing = missingValues();
  fill($('summary'), 
    h('span', { class: errors ? 'text-error' : 'text-ok' }, errors || count('warning') ? t('helm.ui.count', { e: errors, w: count('warning') }) : t('helm.ui.noErrors')),
    missing.length ? h('button', { class: 'add-values', onclick: () => addValues(missing) }, t('helm.ui.addAllValues', { n: missing.length })) : null,
    state.run?.stale ? h('span', { class: 'muted' }, ` · helm ${state.run.action} (${new Date().toLocaleTimeString()})`) : null);
  fill($('diagnostics'), ...found.map((d) => h('li', {},
    h('button', { class: d.severity === 'info' ? 'info' : d.severity, onclick: () => select(d.file && state.files.some((f) => f.path === d.file) ? d.file : state.selected, d.line) },
      h('span', { class: 'tag' }, t(`ui.${d.severity === 'info' ? 'info' : d.severity}`)),
      h('span', { class: 'file' }, d.file),
      h('span', { class: 'muted' }, t('helm.ui.line', { line: d.line })),
      h('span', {}, `${d.source === 'helm' ? 'helm: ' : ''}${diagText(d)}`)),
    d.code === 'missingValue' ? h('button', { class: 'add-values', title: t('helm.ui.addValue'), onclick: () => addValues([valuePath(d.params.path)]) }, t('helm.ui.addValue')) : null)));
}

// ---------- .Values: add what a template uses, and go to where it is ----------
const valuePath = (text) => text.replace(/^\.Values\./, '').split('.');
const missingValues = () => {
  const seen = new Map();
  for (const d of state.problems) if (d.code === 'missingValue') seen.set(d.params.path, valuePath(d.params.path));
  return [...seen.values()];
};

/** Puts the paths into values.yaml (empty strings); the other lines stay as they are. */
function addValues(paths) {
  const file = state.files.find((f) => f.path === 'values.yaml');
  if (!file) { toast(t('helm.ui.noValuesFile')); return 0; }
  if (YAML.parseDocument(file.content).errors.length) { toast(t('helm.ui.valuesBroken')); return 0; }
  let added = 0;
  for (const path of paths) {
    if (YAML.parseDocument(file.content).hasIn(path)) continue;
    const text = insertKey(YAML, file.content, path, '');
    if (text === null) {
      console.warn('[HELM] cannot add value:', path.join('.'));
      toast(t('helm.ui.cantAdd', { path: `.Values.${path.join('.')}` }));
      continue;
    }
    file.content = text;
    added++;
  }
  if (!added) return 0;
  state.problems = checker.check(state.files);
  select(state.selected);
  toast(t('helm.ui.addedValues', { n: added }));
  return added;
}

/** The line of a key of a values file, or null. */
function valueLine(path, from = 'values.yaml') {
  const text = state.files.find((f) => f.path === from)?.content ?? '';
  const lineCounter = new YAML.LineCounter();
  const doc = YAML.parseDocument(text, { lineCounter });
  let node = doc.contents;
  let pair = null;
  for (const key of path) {
    pair = YAML.isMap(node) ? node.items.find((p) => String(p.key?.value ?? p.key) === key) : null;
    if (!pair) return null;
    node = pair.value;
  }
  return pair?.key?.range ? lineCounter.linePos(pair.key.range[0]).line : null;
}

/** What is under the cursor: a .Values path or the name of a defined template. */
function referenceAt(text, pos) {
  const start = text.lastIndexOf('\n', pos - 1) + 1;
  const end = text.indexOf('\n', pos) < 0 ? text.length : text.indexOf('\n', pos);
  const line = text.slice(start, end);
  const at = pos - start;
  for (const m of line.matchAll(/\$?\.Values((?:\.[A-Za-z0-9_-]+)+)/g)) {
    if (at >= m.index && at <= m.index + m[0].length) return { values: m[1].slice(1).split('.') };
  }
  for (const m of line.matchAll(/\b(?:include|template)\s+"([^"]+)"/g)) {
    const from = m.index + m[0].indexOf('"');
    if (at >= from && at <= from + m[1].length + 2) return { template: m[1] };
  }
  return null;
}

function goToReference() {
  const ref = referenceAt(source.value, source.selectionStart);
  if (!ref) return false;
  if (ref.values) {
    if (valueLine(ref.values) === null) {
      // A subchart's default is followed there; adding an empty value here would override it.
      const subcharts = subchartValues(YAML, state.files);
      const found = fromSubchart(subcharts, ref.values);
      if (found) { select(found.file, valueLine(found.path, found.file) ?? 1); return true; }
      if (subcharts.unknown.has(ref.values[0])) { toast(t('helm.ui.fromDependency', { name: ref.values[0] })); return true; }
      if (!addValues([ref.values])) return true;
    }
    const line = valueLine(ref.values);
    if (line) select('values.yaml', line);
    return true;
  }
  for (const f of state.files) {
    const lines = f.content.split('\n');
    const index = lines.findIndex((l) => new RegExp(`\\{\\{-?\\s*(define|block)\\s+"${ref.template.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).test(l));
    if (index >= 0) { select(f.path, index + 1); return true; }
  }
  toast(t('helm.ui.notDefined', { name: ref.template }));
  return true;
}
source.addEventListener('click', (e) => { if ((e.ctrlKey || e.metaKey) && goToReference()) e.preventDefault(); });
source.addEventListener('keydown', (e) => { if (e.key === 'F12' && goToReference()) e.preventDefault(); });

// ---------- left: the files ----------
function role(path) {
  if (path === 'Chart.yaml') return t('k8s.ui.helm.roleChart');
  if (path === 'values.yaml') return t('k8s.ui.helm.roleValues');
  if (path === 'templates/NOTES.txt') return t('k8s.ui.helm.roleNotes');
  if (path === '.helmignore') return t('k8s.ui.helm.roleIgnore');
  const example = HELM_EXAMPLES.find((x) => x.path === path);
  if (example) return t(`helm.role.${example.role}`);
  if (path.startsWith('crds/')) return t('helm.role.crd');
  if (path.startsWith('charts/')) return t('helm.role.subchart');
  if (path.endsWith('.tpl')) return t('helm.role.helpers');
  if (path.startsWith('templates/')) return t('k8s.ui.helm.roleTemplate', { name: path.replace('templates/', '').replace(/\.[a-z]+$/i, '') });
  return '';
}

function renderLeft() {
  const found = allFindings();
  const badge = (path) => {
    const mine = found.filter((d) => d.file === path);
    const e = mine.filter((d) => d.severity === 'error').length;
    const w = mine.filter((d) => d.severity === 'warning').length;
    return e ? h('span', { class: 'count error' }, String(e)) : w ? h('span', { class: 'count warning' }, String(w)) : null;
  };
  const input = h('input', { class: 'mono', placeholder: t('helm.ui.newFile'), 'aria-label': t('helm.ui.newFileLabel'), spellcheck: false });
  const examples = h('select', { 'aria-label': t('helm.ui.exampleLabel'), onchange: (e) => {
    const value = e.target.value;
    e.target.value = '';
    const named = PER_NAME.find((x) => `n:${x.id}` === value);
    const picked = HELM_EXAMPLES.find((x) => x.path === value);
    if (named) addNamedExample(named);
    else if (picked) addFile(picked.path, picked.content);
  } },
  h('option', { value: '' }, t('helm.ui.example')),
  h('optgroup', { label: t('helm.ui.exampleNamed') }, PER_NAME.map((x) => h('option', { value: `n:${x.id}` }, `${x.id} — ${t(`helm.role.${x.role}`)}`))),
  h('optgroup', { label: t('helm.ui.exampleFiles') }, HELM_EXAMPLES.filter((x) => !state.files.some((f) => f.path === x.path)).map((x) => h('option', { value: x.path }, `${x.path} — ${t(`helm.role.${x.role}`)}`))));
  fill($('left'), 
    h('div', { class: 'muted steps' }, t('helm.ui.intro')),
    state.skipped.length ? h('div', { class: 'card text-warning' },
      h('div', {}, t('helm.ui.leftOut', { n: state.skipped.length })),
      h('ul', {}, state.skipped.slice(0, 20).map((path) => h('li', { class: 'mono' }, path)), state.skipped.length > 20 ? h('li', {}, '…') : null)) : null,
    h('div', { class: 'card files-card' }, h('h2', {}, t('helm.ui.files')),
      h('ul', {}, state.files.map((f) => h('li', {},
        h('button', { class: 'file', 'aria-current': String(f.path === state.selected), onclick: () => select(f.path) },
          h('span', { class: 'name' }, h('div', { class: 'mono' }, f.path), h('div', { class: 'role' }, role(f.path))), badge(f.path)),
        ['Chart.yaml', 'values.yaml'].includes(f.path) ? null : h('button', { class: 'danger', title: t('ui.delete'), onclick: () => removeFile(f.path) }, '×')))),
      h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); addFile(input.value.trim()); } }, input, h('button', { type: 'submit' }, t('ui.add'))),
      examples));
}

/** A workload or object of its own: a file named after it and an entry of its own in values.yaml. */
function addNamedExample(example) {
  const taken = (name) => state.files.some((f) => f.path === fromExample(example, name).path)
    || new RegExp(`^${valuesKey(name, example.suffix)}:`, 'm').test(state.files.find((f) => f.path === 'values.yaml')?.content ?? '');
  let suggested = example.name;
  for (let n = 2; taken(suggested); n++) suggested = `${example.name}${n}`;
  const name = prompt(t('helm.ui.askName', { kind: example.id }), suggested)?.trim();
  if (!name) return;
  if (!/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(name) || name.length > 40) { toast(t('helm.ui.badName')); return; }
  if (taken(name)) { toast(t('helm.ui.nameTaken', { name })); return; }
  const made = fromExample(example, name);
  const file = state.files.find((f) => f.path === 'values.yaml');
  const text = file ? addEntry(YAML, file.content, made.key, made.values) : null;
  if (file && text === null) { toast(t('helm.ui.valuesBroken')); return; }
  if (file) file.content = text;
  addFile(made.path, made.content);
  toast(t('helm.ui.addedNamed', { path: made.path, key: made.key }));
}

function addFile(path, content = '') {
  if (!isChartPath(path)) { toast(t('helm.ui.badPath')); return false; }
  if (state.files.some((f) => f.path === path)) { toast(t('helm.ui.exists', { path })); return false; }
  state.files = sorted([...state.files, { path, content }]);
  state.problems = checker.check(state.files);
  select(path);
  return true;
}
function removeFile(path) {
  if (!confirm(t('helm.ui.confirmDelete', { path }))) return;
  state.files = state.files.filter((f) => f.path !== path);
  state.problems = checker.check(state.files);
  select(state.selected === path ? 'Chart.yaml' : state.selected);
}

// ---------- right: helm ----------
async function detectHelm() {
  try {
    const res = await fetch('/api/helm');
    state.helm = res.ok ? await res.json() : { enabled: false };
  } catch (e) {
    console.warn('[HELM] not reachable:', e.message);
    state.helm = { enabled: false };
  }
  renderRun();
}

async function runHelm(action) {
  if (state.busy) return;
  state.busy = true;
  renderRun();
  try {
    const res = await fetch(`/api/helm/${action}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Editor-Request': '1' },
      body: JSON.stringify({ files: state.files, namespace: state.namespace, release: state.release }),
    });
    const body = await res.json();
    if (!res.ok) throw Object.assign(new Error(body.message ?? `HTTP ${res.status}`), { key: body.key, params: body.params });
    state.run = { ...body, stale: false };
  } catch (e) {
    console.warn('[HELM] run failed:', e.key ?? e.message);
    toast(e.key ? t(e.key, e.params) : t('ui.serverDown'));
  }
  state.busy = false;
  renderProblems();
  renderEditor();
  renderLeft();
  renderRun();
}

function renderRun() {
  const on = state.helm?.enabled && state.helm.version;
  const command = h('pre', { class: 'block mono' }, installCommand());
  const field = (key, label) => {
    const input = h('input', { class: 'mono', value: state[key], 'aria-label': label, title: label, spellcheck: false });
    input.addEventListener('change', () => { state[key] = input.value.trim() || (key === 'namespace' ? 'default' : 'preview'); save(); command.textContent = installCommand(); });
    return h('label', {}, h('span', { class: 'muted' }, label), input);
  };
  const run = state.run;
  $('lint').disabled = $('render').disabled = !on || state.busy;
  fill($('run'), h('div', { class: 'card' },
    h('h2', {}, 'helm'),
    state.helm === null ? h('div', { class: 'muted' }, h('span', { class: 'spinner' }), t('ui.checking'))
      : on ? h('div', { class: 'text-ok' }, `✓ ${t('helm.ui.helmOn', { version: state.helm.version })}`)
        : h('div', { class: 'text-warning' }, state.helm.enabled ? t('helm.ui.helmMissing') : t('helm.ui.helmOff')),
    on ? h('div', { class: 'row' }, field('namespace', t('helm.ui.namespace')), field('release', t('helm.ui.release'))) : null,
    on ? h('div', { class: 'muted' }, t('helm.ui.previewOnly')) : null,
    on ? h('div', { class: 'row' }, h('button', { onclick: () => runHelm('lint'), disabled: state.busy }, t('helm.ui.lint')), h('button', { class: 'primary', onclick: () => runHelm('template'), disabled: state.busy }, t('helm.ui.render'))) : null,
    state.busy ? h('div', { class: 'muted' }, h('span', { class: 'spinner' }), t('helm.ui.running')) : null,
    run ? h('div', { class: `run-status ${run.ok ? 'text-ok' : 'text-error'}` }, run.ok ? t('helm.ui.ranOk', { action: run.action === 'template' ? 'template' : 'lint' }) : t('helm.ui.ranFailed', { action: run.action === 'template' ? 'template' : 'lint' })) : null,
    run?.cut ? h('div', { class: 'text-warning' }, t('helm.ui.cut')) : null),
  h('div', { class: 'card' }, h('h2', {}, t('helm.ui.install')), h('div', { class: 'muted' }, t('helm.ui.installHint')), command),
  run?.action === 'template' && run.output ? h('div', { class: 'card' }, h('h2', {}, t('helm.ui.output')), h('pre', { class: 'block mono' }, run.output)) : null,
  run?.action === 'lint' && run.output ? h('div', { class: 'card' }, h('h2', {}, t('helm.ui.messages')), h('pre', { class: 'block mono' }, run.output)) : null,
  run?.errors ? h('div', { class: 'card' }, h('h2', {}, t('helm.ui.messages')), h('pre', { class: 'block mono' }, run.errors)) : null,
  !run && on ? h('div', { class: 'muted' }, t('helm.ui.noRun')) : null);
}

// ---------- download, import, open ----------
function chartId() {
  const text = state.files.find((f) => f.path === 'Chart.yaml')?.content ?? '';
  return {
    name: /^name:[ \t]*["']?([A-Za-z0-9][A-Za-z0-9._-]*)["']?[ \t]*(?:#.*)?\r?$/m.exec(text)?.[1] ?? 'chart',
    version: /^version:\s*["']?([0-9][^\s"']*)/m.exec(text)?.[1] ?? '0.1.0',
  };
}
/** The command that installs the downloaded chart with the names typed here. */
function installCommand() {
  const { name, version } = chartId();
  const word = (v) => (/^[A-Za-z0-9._-]+$/.test(v) ? v : `'${v.replaceAll("'", "'\\''")}'`);
  return `helm install ${word(state.release)} ./${word(`${name}-${version}.tgz`)} -n ${word(state.namespace)} --create-namespace`;
}

async function download() {
  if (typeof CompressionStream === 'undefined') { toast(t('helm.ui.unsupported')); return; }
  const { name, version } = chartId();
  const tar = createTar(state.files.map((f) => ({ ...f, path: `${name}/${f.path}` })));
  const gz = await new Response(new Blob([tar]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  const url = URL.createObjectURL(gz);
  h('a', { href: url, download: `${name}-${version}.tgz` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function importFromKubernetes() {
  let text = '';
  try {
    text = JSON.parse(localStorage.getItem(K8S_STORE))?.text ?? '';
  } catch (e) {
    console.warn('[STORE] not readable:', e.message);
  }
  if (!text.trim()) { toast(t('helm.ui.importEmpty')); return; }
  if (!confirm(t('helm.ui.importConfirm'))) return;
  try {
    state.files = sorted(generator.build(text).files);
  } catch (e) {
    toast(e.key ? translate(lang, e.key, e.params) ?? e.message : e.message);
    return;
  }
  state.problems = checker.check(state.files);
  state.skipped = [];
  state.run = null;
  select('Chart.yaml');
  toast(t('helm.ui.imported'));
}

// ---------- a whole chart: .tgz or folder ----------
/** Gunzips, giving up when it grows past what a chart can be. */
async function gunzip(data) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_UNPACKED) { await reader.cancel(); throw new RangeError('archive too big'); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

async function replaceChart(entries) {
  if (typeof DecompressionStream !== 'undefined') entries = await expandSubcharts(entries, gunzip);
  const chart = chartFromEntries(entries);
  if (!chart) { toast(t('helm.ui.noChart')); return; }
  if (!confirm(t('helm.ui.replaceConfirm', { n: chart.files.length }))) return;
  state.files = sorted(chart.files);
  state.skipped = chart.skipped;
  state.run = null;
  state.problems = checker.check(state.files);
  select('Chart.yaml');
  renderRun();
  toast(t('helm.ui.chartOpened', { n: chart.files.length }));
}

async function openArchive(file) {
  if (typeof DecompressionStream === 'undefined') { toast(t('helm.ui.unsupported')); return; }
  try {
    if (file.size > MAX_UNPACKED) throw new RangeError('archive too big');
    await replaceChart(readTar(await gunzip(file)));
  } catch (e) {
    console.warn('[HELM] cannot read the archive:', e.message);
    toast(t('helm.ui.badArchive'));
  }
}

/** @param list [{ path, file }] */
async function openFolder(list) {
  // Only what can be taken in is read; the rest is named as skipped.
  const wanted = list.filter((e) => !/(^|\/)(\.git|node_modules)\//.test(e.path)).slice(0, 2000);
  const entries = await Promise.all(wanted.map(async ({ path, file }) => ({
    // A packed subchart is unpacked later, so it may be larger than a single file.
    path, data: file.size > (PACKED_SUBCHART.test(path) ? MAX_UNPACKED : MAX_FILE) ? new Uint8Array(MAX_FILE + 1) : new Uint8Array(await file.arrayBuffer()),
  })));
  await replaceChart(entries);
}

/** The files under a dropped folder. */
async function walk(entry, prefix = '') {
  if (entry.isFile) return [{ path: prefix + entry.name, file: await new Promise((ok, no) => entry.file(ok, no)) }];
  if (entry.name === '.git' || entry.name === 'node_modules') return [];
  const reader = entry.createReader();
  const found = [];
  for (;;) {
    // A folder is listed in batches.
    const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
    if (!batch.length || found.length > 2000) return found;
    for (const child of batch) found.push(...await walk(child, `${prefix}${entry.name}/`));
  }
}

function dropped(transfer) {
  // The entries must be taken before the first await: the list is emptied after the event.
  const folders = [...transfer.items].map((i) => i.webkitGetAsEntry?.()).filter((e) => e?.isDirectory);
  const files = [...transfer.files];
  if (folders.length) {
    walk(folders[0]).then(openFolder).catch((e) => { console.warn('[HELM] cannot read the folder:', e.message); toast(t('helm.ui.noChart')); });
  } else openFiles(files);
}

async function openFiles(list) {
  const archive = list.find((f) => /\.(tgz|tar\.gz)$/i.test(f.name));
  if (archive) { await openArchive(archive); return; }
  let added = 0;
  let skipped = 0;
  for (const file of list) {
    const base = file.name.split('/').pop();
    const path = ['Chart.yaml', 'values.yaml', 'values.schema.json', '.helmignore', 'README.md', 'LICENSE'].includes(base) ? base : `templates/${base}`;
    if (file.size > MAX_FILE || (path.startsWith('templates/') && !isChartPath(path))) { skipped++; continue; }
    const content = (await file.text()).replace(/\r\n?/g, '\n');
    const have = state.files.find((f) => f.path === path);
    if (have) have.content = content; else state.files.push({ path, content });
    added++;
  }
  state.files = sorted(state.files);
  state.problems = checker.check(state.files);
  select(added ? state.files.find((f) => f.path === 'Chart.yaml')?.path ?? state.selected : state.selected);
  toast(t('helm.ui.opened', { n: added }) + (skipped ? ` ${t('helm.ui.skipped', { n: skipped })}` : ''));
}

// ---------- language and start ----------
function applyLanguage(next) {
  lang = normalizeLang(next);
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
  document.title = t('helm.ui.pageTitle');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-label]')) el.setAttribute('aria-label', t(el.dataset.i18nLabel));
  $('language').value = lang;
  $('keys').title = 'F1';
  relabelPanels();
  relabelVersion();
  renderAll();
}
function renderAll() {
  renderEditor();
  renderProblems();
  renderLeft();
  renderRun();
}

source.addEventListener('input', () => {
  const file = current();
  if (!file) return;
  file.content = source.value;
  renderEditor();
  scheduleCheck();
  save();
});
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); download(); }
});
$('import').addEventListener('click', importFromKubernetes);
$('open').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (e) => { openFiles([...e.target.files]); e.target.value = ''; });
$('download').addEventListener('click', download);
$('lint').addEventListener('click', () => runHelm('lint'));
$('render').addEventListener('click', () => runHelm('template'));
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => { if (e.dataTransfer.files.length) { e.preventDefault(); dropped(e.dataTransfer); } });
$('openChart').addEventListener('click', () => $('archive').click());
$('archive').addEventListener('change', (e) => { const [file] = e.target.files; e.target.value = ''; if (file) openArchive(file); });
$('openFolder').addEventListener('click', () => $('folder').click());
$('folder').addEventListener('change', (e) => {
  const list = [...e.target.files].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
  e.target.value = '';
  if (list.length) openFolder(list);
});

for (const [code, name] of Object.entries(LANGUAGES)) $('language').append(h('option', { value: code }, name));
$('language').addEventListener('change', (e) => {
  try {
    localStorage.setItem(LANG_STORE, e.target.value);
  } catch (err) {
    console.warn('[STORE] language not saved:', err.message);
  }
  applyLanguage(e.target.value);
});

const suggestions = attachAutocomplete({
  textarea: source, t, indent: true,
  also: /(\{\{-?|\|) $/,
  complete: (text, cursor) => {
    let values = null;
    try {
      values = YAML.parse(state.files.find((f) => f.path === 'values.yaml')?.content ?? '');
    } catch (e) {
      console.debug('[COMPLETE] values.yaml does not parse yet:', e.message);
    }
    return completeHelm(text, cursor, { files: state.files, path: state.selected, values });
  },
});
$('suggest').addEventListener('click', suggestions.open);
attachActionClosing(source);
attachKeys(source, { unit: '  ' });
attachShortcutHelp($('keys'), t);
attachHelp($('help'), () => lang, t);
const relabelPanels = attachPanels(document.querySelector('main'), t);
const relabelVersion = attachVersion($('version'), t);

load();
state.problems = checker.check(state.files);
source.value = current()?.content ?? '';
let savedLang = null;
try {
  savedLang = localStorage.getItem(LANG_STORE);
} catch (e) {
  console.warn('[STORE] language not readable:', e.message);
}
applyLanguage(new URLSearchParams(location.search).get('lang') ?? savedLang ?? 'en');
detectHelm();
