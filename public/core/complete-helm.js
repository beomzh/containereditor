// Completion candidates for the files of a Helm chart at a cursor position.
// Inside {{ }} it offers .Values from values.yaml, the built-in objects, functions and the names a
// chart defines; outside it, Kubernetes fields in templates and the fields of Chart.yaml.

import { completeK8s } from './complete-k8s.js';

const BUILTIN = {
  Release: ['Name', 'Namespace', 'Service', 'IsInstall', 'IsUpgrade', 'Revision'],
  Chart: ['Name', 'Version', 'AppVersion', 'Description', 'Type', 'Home', 'Keywords', 'Sources', 'Maintainers', 'KubeVersion', 'Annotations', 'Dependencies', 'ApiVersion', 'Icon'],
  Capabilities: ['KubeVersion', 'APIVersions', 'HelmVersion'],
  Template: ['Name', 'BasePath'],
  Files: ['Get', 'GetBytes', 'Glob', 'Lines', 'AsSecrets', 'AsConfig'],
};
const ROOTS = ['Values', ...Object.keys(BUILTIN)];

const KEYWORDS = ['if', 'else', 'else if', 'end', 'range', 'with', 'define', 'block', 'template', 'include', 'break', 'continue'];
const FUNCTIONS = [
  'default', 'required', 'fail', 'empty', 'coalesce', 'ternary', 'quote', 'squote', 'toYaml', 'toJson', 'fromYaml', 'fromJson', 'nindent', 'indent', 'trim', 'trimSuffix', 'trimPrefix', 'trunc',
  'lower', 'upper', 'title', 'replace', 'contains', 'hasPrefix', 'hasSuffix', 'printf', 'print', 'println', 'cat', 'join', 'split', 'list', 'dict', 'get', 'set', 'hasKey', 'keys', 'values', 'merge',
  'mergeOverwrite', 'pick', 'omit', 'has', 'first', 'last', 'append', 'uniq', 'sortAlpha', 'b64enc', 'b64dec', 'sha256sum', 'randAlphaNum', 'lookup', 'tpl', 'semverCompare', 'kindIs', 'typeIs',
  'len', 'eq', 'ne', 'lt', 'le', 'gt', 'ge', 'and', 'or', 'not', 'int', 'int64', 'toString', 'regexMatch', 'regexReplaceAll', 'now', 'date', 'uuidv4', 'fromYamlArray',
];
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

const item = (label, detail, insert = label, params) => ({ label, insert, detail, ...(params ? { params } : {}) });
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const preview = (value) => {
  const text = isObject(value) ? '{…}' : Array.isArray(value) ? '[…]' : JSON.stringify(value);
  return (text ?? 'null').slice(0, 30);
};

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
    const dotted = word.replace(/^\$/, '');
    if (dotted.startsWith('.')) {
      const parts = dotted.slice(1).split('.');
      const last = parts.pop();
      const from = cursor - last.length;
      if (!parts.length) return { from, items: filter(['Values', ...Object.keys(BUILTIN)].map((r) => item(r, r === 'Values' ? 'helm.c.values' : 'helm.c.builtin')), last) };
      if (parts[0] === 'Values') {
        let node = values;
        for (const part of parts.slice(1)) node = isObject(node) ? node[part] : undefined;
        if (!isObject(node)) return { from, items: [] };
        return { from, items: filter(Object.entries(node).map(([k, v]) => item(k, 'helm.c.value', k, { value: preview(v) })), last) };
      }
      if (parts.length === 1 && BUILTIN[parts[0]]) return { from, items: filter(BUILTIN[parts[0]].map((k) => item(k, 'helm.c.builtin')), last) };
      return { from, items: [] };
    }
    if (!word) return { from: cursor, items: [] };
    const from = cursor - word.length;
    return {
      from,
      items: filter([
        ...KEYWORDS.map((k) => item(k, 'helm.c.keyword', SNIPPETS[k] ?? k)),
        ...FUNCTIONS.map((k) => item(k, 'helm.c.function', SNIPPETS[k] ?? k)),
        ...ROOTS.map((r) => item(`.${r}`, 'helm.c.builtin', `.${r}`)),
      ], word),
    };
  }

  if (path === 'Chart.yaml') {
    const word = /^([A-Za-z]*)$/.exec(head)?.[1];
    if (word === undefined) return { from: cursor, items: [] };
    const used = new Set([...text.matchAll(/^([A-Za-z]+):/gm)].map((m) => m[1]));
    const items = CHART_KEYS.filter((k) => !used.has(k) && k.toLowerCase().startsWith(word.toLowerCase()) && k !== word).map((k) => item(k, 'helm.c.chartKey', `${k}: $0`));
    return { from: cursor - word.length, items };
  }
  if (/^(templates|crds)\/.+\.ya?ml$/.test(path)) return completeK8s(text, cursor, { file: text });
  return { from: cursor, items: [] };
}
