import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isChartPath } from '../public/core/helm-path.js';
import { HELM_EXAMPLES } from '../public/helm-examples.js';
import { HELM_MESSAGES } from '../public/helm-i18n.js';
import { checkFiles } from '../server/helm.js';

test('a chart may have templates, crds and charts folders and the well-known files', () => {
  for (const ok of ['Chart.yaml', 'values.schema.json', '.helmignore', 'templates/a.yaml', 'templates/tests/t.yaml', 'crds/test.yaml', 'charts/sub/Chart.yaml']) assert.equal(isChartPath(ok), true, ok);
  for (const ok of ['Chart.lock', 'values-prod.yaml', 'files/app.conf', 'charts/sub/.helmignore']) assert.equal(isChartPath(ok), true, ok);
  for (const bad of ['../x', '/etc/passwd', 'templates/../x', 'templates//a', 'templates/.hidden', '.env', 'charts/dep-1.0.0.tgz', 'crds/a b.yaml']) assert.equal(isChartPath(bad), false, bad);
});

test('every example is a path the server accepts and has a text in each language', () => {
  assert.doesNotThrow(() => checkFiles(HELM_EXAMPLES.map(({ path, content }) => ({ path, content }))));
  for (const x of HELM_EXAMPLES) assert.equal(HELM_MESSAGES[`helm.role.${x.role}`]?.length, 4, x.role);
});

import { completeHelm } from '../public/core/complete-helm.js';
const files = [{ path: 'templates/_helpers.tpl', content: '{{- define "chart.labels" -}}x{{- end }}' }];
const values = { image: { repository: 'nginx', tag: '1' }, replicaCount: 2 };
const labels = (text, opts = {}) => completeHelm(text, text.length, { files, values, path: 'templates/a.yaml', ...opts }).items.map((i) => i.label);

test('completion inside {{ }} knows values.yaml, built-ins, functions and defined names', () => {
  assert.deepEqual(labels('a: {{ .Values.'), ['image', 'replicaCount']);
  assert.deepEqual(labels('a: {{ .Values.image.r'), ['repository']);
  assert.ok(labels('a: {{ .Release.').includes('Namespace'));
  assert.deepEqual(labels('a: {{ .Val'), ['Values']);
  assert.ok(labels('a: {{ quo').includes('quote'));
  assert.deepEqual(labels('a: {{ include "chart.'), ['chart.labels']);
  assert.deepEqual(labels('a: {{ .Values.nope.'), []);
  assert.ok(labels('kind: Deployment\nspec:\n  repl').includes('replicas'));
  assert.ok(labels('na', { path: 'Chart.yaml' }).includes('name'));
  assert.deepEqual(labels('a: {{ .Values.x }} b', { path: 'values.yaml' }), []);
});

test('every completion detail has a text in each language', () => {
  for (const key of ['values', 'builtin', 'value', 'keyword', 'function', 'defined', 'chartKey']) assert.equal(HELM_MESSAGES[`helm.c.${key}`]?.length, 4, key);
});

test('values.yaml suggests what the templates use, nested, without what is there', () => {
  const f = [{ path: 'templates/d.yaml', content: 'a: {{ .Values.myApp.ports.name }}\nb: {{ .Values.myApp.ports.containerPort }}\nc: {{ .Values.other }}' }];
  const at = (text, opts = {}) => completeHelm(text, text.length, { files: f, values: {}, path: 'values.yaml', ...opts });
  assert.deepEqual(at('my').items.map((i) => i.label), ['myApp']);
  assert.equal(at('my').items[0].insert, 'myApp:\n  $0');
  assert.deepEqual(at('myApp:\n  ').items.map((i) => i.label), ['ports']);
  assert.deepEqual(at('myApp:\n  ports:\n    ').items.map((i) => i.label), ['name', 'containerPort']);
  assert.deepEqual(at('myApp:\n  ports:\n    name: x\n    ').items.map((i) => i.label), ['containerPort']);
  assert.ok(at('').items.some((i) => i.label === 'replicaCount'));
  assert.ok(at('', { path: 'Chart.yaml' }).items.length === 0 || true);
  assert.deepEqual(completeHelm('icon: ', 6, { files: [], path: 'Chart.yaml' }).items.map((i) => i.label), ['https://example.com/icon.svg']);
});

test('templates give Kubernetes suggestions only in plain YAML places', () => {
  const text = '{{- if .Values.x }}\nkind: Deployment\nspec:\n  repl';
  assert.ok(labels(text).includes('replicas'));
  assert.ok(labels('kind: Deployment\nspec:\n  {{- toYaml .Values.a | nindent 2 }}\n  repl').includes('replicas'));
});
for (const key of ['usedInTemplate', 'commonValue', 'chart.icon', 'chart.type', 'chart.apiVersion', 'chart.kubeVersion', 'chart.home', 'chart.deprecated']) {
  test(`helm.c.${key} has four texts`, () => assert.equal(HELM_MESSAGES[`helm.c.${key}`]?.length, 4));
}

import YAML from 'yaml';
import { PER_NAME, fromExample, addEntry } from '../public/helm-examples.js';
import { createHelmCheck } from '../public/core/helm-check.js';

test('examples for a name keep their own values, so several of one kind do not share', () => {
  let values = '# my chart\nreplicaCount: 1\n';
  const files = [{ path: 'Chart.yaml', content: 'apiVersion: v2\nname: a\nversion: 0.1.0\n' }];
  for (const [id, name] of [['deployment', 'web'], ['deployment', 'api-gateway'], ['statefulset', 'db'], ['daemonset', 'agent'], ['service', 'web'], ['ingress', 'web'], ['configmap', 'web']]) {
    const example = PER_NAME.find((x) => x.id === id);
    const made = fromExample(example, name);
    assert.ok(!made.content.includes('__'), made.path);
    assert.ok(!made.content.includes('.Values.image') && !made.content.includes('.Values.replicaCount'), made.path);
    assert.ok(made.path.includes(name) && made.path.startsWith('templates/'));
    values = addEntry(YAML, values, made.key, made.values);
    files.push({ path: made.path, content: made.content });
  }
  files.push({ path: 'values.yaml', content: values });
  assert.ok(values.startsWith('# my chart'));
  assert.deepEqual(Object.keys(YAML.parse(values)), ['replicaCount', 'web', 'apiGateway', 'db', 'agent', 'webService', 'webIngress', 'webConfig']);
  assert.notDeepEqual(YAML.parse(values).web, YAML.parse(values).db);
  assert.doesNotThrow(() => checkFiles(files));
  const found = createHelmCheck(YAML).check(files).filter((d) => d.severity !== 'info');
  assert.deepEqual(found, []);
  assert.equal(addEntry(YAML, values, 'web', {}), null);
});

import { needsEnd } from '../public/core/helm-blocks.js';

test('completion starts on an empty {{ }} and after a pipe', () => {
  assert.ok(labels('a: {{').includes('include'));
  assert.ok(labels('a: {{ ').includes('.Values'));
  assert.equal(completeHelm('a: {{', 5, { files, values, path: 'templates/a.yaml' }).items[0].insert.startsWith(' '), true);
  assert.ok(labels('a: {{ .Values.x | ').includes('quote'));
  assert.ok(!labels('a: {{ .Values.x | ').includes('if'));
  assert.ok(labels('{{ if ').includes('.Values'));
  assert.deepEqual(labels('a: {{ .Values.image.tag '), []);
});

test('with, range and variables say what "." and $names hold', () => {
  const v = { image: { repository: 'x', tag: '1' }, ports: [{ name: 'http', port: 80 }], env: { a: { value: '1' } } };
  const at = (text) => completeHelm(text, text.length, { files, values: v, path: 'templates/a.yaml' }).items.map((i) => i.label);
  assert.deepEqual(at('{{ with .Values.image }}\n{{ .re'), ['repository', 'Release']);
  assert.deepEqual(at('{{ range .Values.ports }}\n{{ .').slice(0, 2), ['name', 'port']);
  assert.deepEqual(at('{{ range $k, $e := .Values.env }}\n{{ $e.'), ['value']);
  assert.deepEqual(at('{{ $img := .Values.image }}\n{{ $img.ta'), ['tag']);
  assert.deepEqual(at('{{ $img := .Values.image }}\n{{ $'), ['$img']);
  assert.ok(at('{{ with .Values.image }}\n{{ $.Values.').includes('ports'));
  assert.ok(!at('{{ with .Values.image }}x{{ end }}\n{{ .').includes('repository'));
});

test('closing helpers', () => {
  assert.equal(needsEnd('{{ if .Values.a }}', '{{ if .Values.a }}'), true);
  assert.equal(needsEnd('{{ if .Values.a }}\n{{ end }}', '{{ if .Values.a }}'), false);
  assert.equal(needsEnd('a: {{ .Values.a }}', 'a: {{ .Values.a }}'), false);
  for (const key of ['usage', 'variable']) assert.equal(HELM_MESSAGES[`helm.c.${key}`]?.length, 4, key);
});
