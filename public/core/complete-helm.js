// Completion candidates for the files of a Helm chart at a cursor position.
// Inside {{ }} it offers .Values from values.yaml, the built-in objects, functions and the names a
// chart defines; outside it, Kubernetes fields in templates and the fields of Chart.yaml.

import { completeK8s } from './complete-k8s.js';
import { SIGNATURES } from './helm-signatures.js';

const BUILTIN = {
  Release: ['Name', 'Namespace', 'Service', 'IsInstall', 'IsUpgrade', 'Revision'],
  Chart: ['Name', 'Version', 'AppVersion', 'Description', 'Type', 'Home', 'Keywords', 'Sources', 'Maintainers', 'KubeVersion', 'Annotations', 'Dependencies', 'ApiVersion', 'Icon'],
  Capabilities: ['KubeVersion', 'APIVersions', 'HelmVersion'],
  Template: ['Name', 'BasePath'],
  Files: ['Get', 'GetBytes', 'Glob', 'Lines', 'AsSecrets', 'AsConfig'],
};
const ROOTS = ['Values', ...Object.keys(BUILTIN)];

const KEYWORDS = ['if', 'else', 'else if', 'end', 'range', 'with', 'define', 'block', 'template', 'include', 'break', 'continue'];
const FUNCTIONS = Object.keys(SIGNATURES);
// Functions that are better inserted with their usual arguments.
const SNIPPETS = {
  include: 'include "$0" .',
  required: 'required "$0" .Values.',
  default: 'default $0 ',
  toYaml: 'toYaml .Values.$0 | nindent 4',
  range: 'range $0',
  define: 'define "$0"',
  template: 'template "$0" .',
  block: 'block "$0" .',
};
const CHART_KEYS = ['apiVersion', 'name', 'version', 'appVersion', 'description', 'type', 'kubeVersion', 'keywords', 'home', 'sources', 'maintainers', 'dependencies', 'icon', 'annotations', 'deprecated'];

// Values that a chart usually offers, by the path they sit under.
const COMMON_VALUES = {
  '': ['replicaCount', 'image', 'imagePullSecrets', 'nameOverride', 'fullnameOverride', 'serviceAccount', 'podAnnotations', 'podSecurityContext', 'securityContext', 'service', 'ingress', 'resources', 'autoscaling', 'nodeSelector', 'tolerations', 'affinity'],
  image: ['repository', 'tag', 'pullPolicy'],
  service: ['type', 'port'],
  ingress: ['enabled', 'className', 'host', 'annotations', 'tls'],
  resources: ['requests', 'limits'],
  autoscaling: ['enabled', 'minReplicas', 'maxReplicas', 'targetCPUUtilizationPercentage'],
  serviceAccount: ['create', 'name', 'annotations'],
};
const CHART_VALUES = {
  icon: ['https://example.com/icon.svg'], type: ['application', 'library'], apiVersion: ['v2'], kubeVersion: ['">=1.25.0-0"'],
  home: ['https://example.com'], deprecated: ['true', 'false'],
};

/** Every .Values path the templates use, as arrays. */
export function usedValues(files) {
  const found = new Map();
  for (const f of files) {
    if (!f.path.startsWith('templates/')) continue;
    for (const m of f.content.matchAll(/\$?\.Values((?:\.[A-Za-z0-9_-]+)+)/g)) found.set(m[1], m[1].slice(1).split('.'));
  }
  return [...found.values()];
}

/** Keys for values.yaml: what the templates use and the chart does not have yet, then the usual ones. */
function completeValues(text, cursor, files) {
  const before = text.slice(0, cursor);
  const lines = before.split('\n');
  const head = lines.at(-1);
  const m = /^( *)([A-Za-z0-9_-]*)$/.exec(head);
  if (!m) return { from: cursor, items: [] };
  const column = m[1].length;
  const path = [];
  let limit = column;
  for (let i = lines.length - 2; i >= 0 && limit > 0; i--) {
    const k = /^( *)([A-Za-z0-9_-]+):/.exec(lines[i]);
    if (k && k[1].length < limit) { path.unshift(k[2]); limit = k[1].length; }
  }
  // Keys already there at this level, below and above the cursor.
  const all = text.split('\n');
  const row = lines.length - 1;
  const here = new Set();
  const scan = (from, to, step) => {
    for (let i = from; i !== to && i >= 0 && i < all.length; i += step) {
      const k = /^( *)([A-Za-z0-9_-]+):/.exec(all[i]);
      if (!k || !all[i].trim()) continue;
      if (k[1].length < column) break;
      if (k[1].length === column) here.add(k[2]);
    }
  };
  scan(row - 1, -1, -1);
  scan(row + 1, all.length, 1);
  const used = usedValues(files);
  const children = new Map();
  for (const p of used) {
    if (p.length > path.length && path.every((x, i) => p[i] === x)) children.set(p[path.length], (children.get(p[path.length]) ?? false) || p.length > path.length + 1);
  }
  const indent = ' '.repeat(column + 2);
  const make = (key, nested, detail) => item(key, detail, nested ? `${key}:\n${indent}$0` : `${key}: $0`);
  const items = [
    ...[...children].map(([key, nested]) => make(key, nested, 'helm.c.usedInTemplate')),
    ...(COMMON_VALUES[path.join('.')] ?? []).filter((k) => !children.has(k)).map((k) => make(k, ['image', 'service', 'ingress', 'resources', 'autoscaling', 'serviceAccount', 'annotations'].includes(k), 'helm.c.commonValue')),
  ].filter((i) => !here.has(i.label) && i.label.toLowerCase().startsWith(m[2].toLowerCase()) && i.label !== m[2]);
  return { from: cursor - m[2].length, items };
}

const item = (label, detail, insert = label, params) => ({ label, insert, detail, ...(params ? { params } : {}) });
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const preview = (value) => {
  const text = isObject(value) ? '{…}' : Array.isArray(value) ? '[…]' : JSON.stringify(value);
  return (text ?? 'null').slice(0, 30);
};

const valueAt = (values, expression) => {
  const m = /^\$?\.Values((?:\.[A-Za-z0-9_-]+)*)$/.exec(expression ?? '');
  if (!m) return undefined;
  let node = values;
  for (const part of m[1].split('.').filter(Boolean)) node = isObject(node) ? node[part] : undefined;
  return node;
};
const element = (node) => (Array.isArray(node) ? node[0] : isObject(node) ? Object.values(node)[0] : undefined);

/** What "." and the $variables stand for at the end of `before`. */
export function scopeAt(before, values) {
  const stack = []; // { dot, vars }
  const root = new Map();
  const vars = () => new Map([...root, ...stack.flatMap((f) => [...f.vars])]);
  const dot = () => { for (let i = stack.length - 1; i >= 0; i--) if (stack[i].dot !== undefined) return stack[i].dot; return undefined; };
  // A path is read from "." inside with and range, from values.yaml otherwise.
  const read = (expression) => {
    const [name, ...rest] = (expression ?? '').split('.');
    let node;
    if (/^\$[A-Za-z_]/.test(name)) node = vars().get(name);
    else if (/^\$?\.Values(\.|$)/.test(expression ?? '')) return valueAt(values, expression);
    else if (name === '' && dot() !== undefined) node = dot();
    for (const part of rest.filter(Boolean)) node = isObject(node) ? node[part] : undefined;
    return node;
  };
  for (const m of before.matchAll(/\{\{-?\s*([\s\S]*?)\s*-?\}\}/g)) {
    const body = m[1];
    const [, keyword = '', rest = ''] = /^(\w+)?\s*([\s\S]*)$/.exec(body) ?? [];
    const assign = /(\$[A-Za-z_]\w*)(?:\s*,\s*(\$[A-Za-z_]\w*))?\s*:?=\s*([^\s|)]+)/.exec(body);
    const source = assign ? assign[3] : rest.split(/[\s|]/)[0];
    if (keyword === 'range' || keyword === 'with') {
      const node = keyword === 'range' ? element(read(source)) : read(source);
      const local = new Map();
      if (assign) {
        if (assign[2]) { local.set(assign[1], undefined); local.set(assign[2], node); } else local.set(assign[1], node);
      }
      stack.push({ dot: node ?? null, vars: local });
    } else if (keyword === 'if' || keyword === 'define' || keyword === 'block') stack.push({ vars: new Map() });
    else if (keyword === 'end') stack.pop();
    else if (assign) (stack.at(-1)?.vars ?? root).set(assign[1], read(source));
  }
  return { dot: dot(), vars: vars() };
}

/** The names a chart defines with {{ define "name" }}, from all its files. */
export function definedNames(files) {
  const names = new Set();
  for (const f of files) for (const m of f.content.matchAll(/\{\{-?\s*(?:define|block)\s+"([^"]+)"/g)) names.add(m[1]);
  return [...names].sort();
}

/**
 * @param files {{path, content}[]}  all the files of the chart
 * @param path  the file being edited
 * @param values the parsed values.yaml (an object), or null
 */
export function completeHelm(text, cursor, { files = [], path = '', values = null } = {}) {
  const before = text.slice(0, cursor);
  const open = before.lastIndexOf('{{');
  const inAction = open > before.lastIndexOf('}}');
  const head = before.slice(before.lastIndexOf('\n') + 1);

  if (inAction) {
    const action = before.slice(open + 2).replace(/^-?\s*/, '');
    const filter = (items, word) => {
      const needle = word.toLowerCase();
      const starts = items.filter((i) => i.label.toLowerCase().startsWith(needle));
      const contains = items.filter((i) => !starts.includes(i) && i.label.toLowerCase().includes(needle));
      return [...starts, ...contains].filter((i) => i.insert !== word);
    };
    // The name of a template: include "..."
    const named = /\b(?:include|template|define|block)\s+"([^"\n]*)$/.exec(action);
    if (named) {
      const from = cursor - named[1].length;
      const closes = text[cursor] !== '"';
      return { from, items: filter(definedNames(files).map((n) => item(n, 'helm.c.defined', closes ? `${n}"` : n)), named[1]) };
    }
    const word = /[\w.$-]*$/.exec(before)[0];
    const scope = scopeAt(before.slice(0, open), values);
    const fields = (node, last) => (isObject(node) ? filter(Object.entries(node).map(([k, v]) => item(k, 'helm.c.value', k, { value: preview(v) })), last) : []);
    const variable = /^(\$[A-Za-z_]\w*)?((?:\.[A-Za-z0-9_-]*)*)$/.exec(word);
    if (word.startsWith('$') && !word.startsWith('$.')) {
      if (variable?.[2]) {
        const parts = variable[2].slice(1).split('.');
        const last = parts.pop();
        let node = scope.vars.get(variable[1]);
        for (const part of parts) node = isObject(node) ? node[part] : undefined;
        return { from: cursor - last.length, items: fields(node, last) };
      }
      return { from: cursor - word.length, items: filter([...scope.vars.keys()].map((n) => item(n, 'helm.c.variable')), word) };
    }
    const dotted = word.replace(/^\$/, '');
    if (dotted.startsWith('.')) {
      const parts = dotted.slice(1).split('.');
      const last = parts.pop();
      const from = cursor - last.length;
      // Inside with and range, "." is that value; "$." is still the top.
      const inner = !word.startsWith('$') && scope.dot !== undefined && !ROOTS.includes(parts[0]);
      if (inner && parts.length) {
        let node = scope.dot;
        for (const part of parts) node = isObject(node) ? node[part] : undefined;
        return { from, items: fields(node, last) };
      }
      if (!parts.length) {
        const roots = ['Values', ...Object.keys(BUILTIN)].map((r) => item(r, r === 'Values' ? 'helm.c.values' : 'helm.c.builtin'));
        return { from, items: [...(inner ? fields(scope.dot, last) : []), ...filter(roots, last)] };
      }
      if (parts[0] === 'Values') {
        let node = values;
        for (const part of parts.slice(1)) node = isObject(node) ? node[part] : undefined;
        if (!isObject(node)) return { from, items: [] };
        return { from, items: filter(Object.entries(node).map(([k, v]) => item(k, 'helm.c.value', k, { value: preview(v) })), last) };
      }
      if (parts.length === 1 && BUILTIN[parts[0]]) return { from, items: filter(BUILTIN[parts[0]].map((k) => item(k, 'helm.c.builtin')), last) };
      return { from, items: [] };
    }
    const functions = FUNCTIONS.map((k) => item(k, 'helm.c.usage', SNIPPETS[k] ?? k, { value: SIGNATURES[k] }));
    const keywords = KEYWORDS.map((k) => item(k, 'helm.c.keyword', SNIPPETS[k] ?? k));
    const roots = ROOTS.map((r) => item(`.${r}`, 'helm.c.builtin'));
    if (!word) {
      // Nothing typed yet: offer what can start here. Enter keeps making new lines.
      const space = /\{\{-?$/.test(before) ? ' ' : '';
      const spaced = (items) => items.map((i) => ({ ...i, insert: space + i.insert }));
      const free = { from: cursor, free: true };
      if (!action) return { ...free, items: spaced([...roots, ...keywords, ...functions]) };
      if (/\|\s*$/.test(action)) return { ...free, items: functions };
      if (/(?:\b(?:if|with|range|and|or|not)\s+|\(\s*|:=\s*)$/.test(action)) {
        return { ...free, items: [...roots, ...[...scope.vars.keys()].map((n) => item(n, 'helm.c.variable')), ...functions] };
      }
      return { from: cursor, items: [] };
    }
    return { from: cursor - word.length, items: filter([...keywords, ...functions, ...roots], word) };
  }

  if (path === 'values.yaml') return completeValues(text, cursor, files);
  if (path === 'Chart.yaml') {
    const asValue = /^([A-Za-z]+): *(\S*)$/.exec(head);
    if (asValue) {
      const choices = CHART_VALUES[asValue[1]] ?? [];
      const word = asValue[2].replace(/^["']/, '');
      return { from: cursor - asValue[2].length, free: true, items: choices.filter((c) => c.startsWith(word) && c !== word).map((c) => item(c, `helm.c.chart.${asValue[1]}`)) };
    }
    const word = /^([A-Za-z]*)$/.exec(head)?.[1];
    if (word === undefined) return { from: cursor, items: [] };
    const used = new Set([...text.matchAll(/^([A-Za-z]+):/gm)].map((m) => m[1]));
    const items = CHART_KEYS.filter((k) => !used.has(k) && k.toLowerCase().startsWith(word.toLowerCase()) && k !== word).map((k) => item(k, 'helm.c.chartKey', `${k}: $0`));
    return { from: cursor - word.length, items };
  }
  if (/^(templates|crds)\/.+\.ya?ml$/.test(path)) {
    // Kubernetes suggestions need plain YAML: a line that is only an action is blanked, the
    // other {{ }} become filler of the same length so that positions stay the same.
    const plain = text.replace(/^[ \t]*\{\{[\s\S]*?\}\}[ \t]*$/gm, (m) => m.replace(/[^\n]/g, ' ')).replace(/\{\{[\s\S]*?\}\}/g, (m) => m.replace(/[^\n]/g, 'x'));
    return completeK8s(plain, cursor, { file: plain });
  }
  return { from: cursor, items: [] };
}
