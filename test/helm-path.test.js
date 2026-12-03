import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isChartPath } from '../public/core/helm-path.js';
import { HELM_EXAMPLES } from '../public/helm-examples.js';
import { HELM_MESSAGES } from '../public/helm-i18n.js';
import { checkFiles } from '../server/helm.js';

test('a chart may have templates, crds and charts folders and the well-known files', () => {
  for (const ok of ['Chart.yaml', 'values.schema.json', '.helmignore', 'templates/a.yaml', 'templates/tests/t.yaml', 'crds/test.yaml', 'charts/sub/Chart.yaml']) assert.equal(isChartPath(ok), true, ok);
  for (const bad of ['../x', '/etc/passwd', 'templates/../x', 'other/a.yaml', 'crds', 'templates//a', 'templates/.hidden', 'a.yaml', 'crds/a b.yaml']) assert.equal(isChartPath(bad), false, bad);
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
