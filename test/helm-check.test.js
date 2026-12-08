import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as YAML from 'yaml';
import { createHelm } from '../public/core/helm.js';
import { createK8s, KINDS } from '../public/core/k8s.js';
import { createHelmCheck, actionsOf } from '../public/core/helm-check.js';

const { check } = createHelmCheck(YAML);
const chart = (extra = []) => [
  { path: 'Chart.yaml', content: 'apiVersion: v2\nname: web\nversion: 0.1.0\nappVersion: "1.0"\n' },
  { path: 'values.yaml', content: 'replicas: 2\nimage:\n  repository: nginx\n  tag: "1.27"\n' },
  ...extra,
];
const codes = (files) => check(files).map((d) => `${d.file}:${d.line}:${d.code}`);

test('a chart that is fine has no findings', () => {
  const files = chart([{ path: 'templates/deployment.yaml', content: 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: {{ .Release.Name }}\nspec:\n  replicas: {{ .Values.replicas }}\n  {{- if .Values.image.tag }}\n  image: "{{ .Values.image.repository }}:{{ .Values.image.tag }}"\n  {{- end }}\n' }]);
  assert.deepEqual(check(files), []);
});

test('actions are read with strings, comments and trim markers', () => {
  const { actions, problems } = actionsOf('a {{- /* }} not the end */ -}} b {{ "}}" | quote }} c {{ `}}` }} d {{ if .X -}}');
  assert.deepEqual(problems, []);
  assert.deepEqual(actions.map((a) => a.keyword), ['comment', '', '', 'if']);
  assert.equal(actionsOf('x {{ .A }').problems[0].code, 'unclosedAction');
});

test('blocks must be closed and opened', () => {
  const t = (content) => codes(chart([{ path: 'templates/a.yaml', content }])).filter((c) => c.startsWith('templates/'));
  assert.deepEqual(t('{{ if .Values.replicas }}\nx: 1\n'), ['templates/a.yaml:1:missingEnd']);
  assert.deepEqual(t('x: 1\n{{ end }}\n'), ['templates/a.yaml:2:strayEnd']);
  assert.deepEqual(t('{{ else }}\n'), ['templates/a.yaml:1:strayElse']);
  assert.deepEqual(t('{{ if .Values.replicas }}a{{ else if .Values.image }}b{{ else }}c{{ end }}\n'), []);
  assert.deepEqual(t('{{ range .Values.image }}{{ with .x }}{{ end }}{{ end }}\n'), []);
  assert.deepEqual(t('{{ if }}x{{ end }}\n'), ['templates/a.yaml:1:emptyCondition']);
  assert.deepEqual(t('{{ x: }'), ['templates/a.yaml:1:unclosedAction']);
});

test('values and fields that are not there are noticed', () => {
  const t = (content) => codes(chart([{ path: 'templates/a.yaml', content }])).filter((c) => c.startsWith('templates/'));
  assert.deepEqual(t('a: {{ .Values.nope }}\n'), ['templates/a.yaml:1:missingValue']);
  assert.deepEqual(t('a: {{ .Values.image.nope }}\n'), ['templates/a.yaml:1:missingValue']);
  // a default, a condition or a test for the key is the way to use a value that may be missing
  assert.deepEqual(t('a: {{ .Values.nope | default 1 }}\n{{ if .Values.nope }}x{{ end }}\n{{ if hasKey .Values "nope" }}x{{ end }}\n'), []);
  assert.deepEqual(t('a: {{ .Chart.Nme }}\n'), ['templates/a.yaml:1:unknownField']);
  assert.deepEqual(t('a: {{ .Release.Namespace }}{{ .Chart.AppVersion }}\n'), []);
  assert.deepEqual(t('a: {{ include "web.name" . }}\n'), ['templates/a.yaml:1:undefinedTemplate']);
  assert.deepEqual(t('a: {{ include "web.name" . }}\n').length, 1);
  const defined = [{ path: 'templates/_helpers.tpl', content: '{{- define "web.name" -}}web{{- end -}}\n' }, { path: 'templates/a.yaml', content: 'a: {{ include "web.name" . }}\n' }];
  assert.deepEqual(codes(chart(defined)), []);
});

test('Chart.yaml and values.yaml are checked', () => {
  const only = (chartText, valuesText) => codes([{ path: 'Chart.yaml', content: chartText }, { path: 'values.yaml', content: valuesText }]);
  assert.deepEqual(only('apiVersion: v2\nname: Bad_Name\nversion: one\nappVersion: 1.5\ntype: app\n', 'a: 1\n'),
    ['Chart.yaml:2:chartName', 'Chart.yaml:3:chartVersion', 'Chart.yaml:4:chartAppVersionType', 'Chart.yaml:5:chartType']);
  assert.deepEqual(only('apiVersion: v1\nname: a\nversion: 1.0.0\n', 'a: 1\n'), ['Chart.yaml:1:chartApiVersion']);
  assert.deepEqual(only('name: [unclosed', 'a: 1\n').map((c) => c.split(':')[2]), ['yamlSyntax']);
  assert.ok(only('apiVersion: v2\nname: a\nversion: 1.0.0\n', 'a: [unclosed\n').some((c) => c.endsWith('yamlSyntax')));
  assert.deepEqual(codes([{ path: 'values.yaml', content: 'a: 1\n' }]), ['Chart.yaml:1:chartMissing']);
});

test('a chart made by the generator, with any choice, passes the checks', () => {
  const k8s = createK8s(YAML);
  const source = KINDS.reduce((text, kind) => k8s.addDocument(text, kind), '');
  const helm = createHelm(YAML);
  for (const choose of [null, new Set(), new Set(helm.build(source).candidates.map((c) => c.id))]) {
    const built = helm.build(source, { choose, tagFromChart: true });
    const problems = check(built.files).filter((d) => d.severity === 'error');
    assert.deepEqual(problems, [], JSON.stringify(problems));
  }
});

test('the texts of the Helm page have four languages and the same placeholders', async () => {
  const { HELM_MESSAGES } = await import('../public/helm-i18n.js');
  const { createHelmCheck: unused } = await import('../public/core/helm-check.js');
  assert.ok(unused);
  for (const [key, entry] of Object.entries(HELM_MESSAGES)) {
    assert.equal(entry.length, 4, key);
    assert.ok(entry.every(Boolean), key);
    const names = entry.map((text) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join());
    assert.equal(new Set(names).size, 1, `${key}: ${names}`);
  }
  // every finding the checks can make has a text
  const codes = ['unclosedAction', 'strayClose', 'strayEnd', 'strayElse', 'missingEnd', 'emptyCondition', 'undefinedTemplate', 'unknownField', 'missingValue', 'noObject', 'yamlSyntax', 'chartMissing', 'chartNotMap', 'chartApiVersion', 'chartName', 'chartVersion', 'chartAppVersionType', 'chartType', 'valuesNotMap'];
  for (const code of codes) assert.ok(Object.hasOwn(HELM_MESSAGES, `helm.diag.${code}`), code);
  const { readFile } = await import('node:fs/promises');
  const used = [...(await readFile(new URL('../public/core/helm-check.js', import.meta.url), 'utf8')).matchAll(/'(?:error|warning|info)', '(\w+)'/g)].map((m) => m[1]);
  for (const code of used) assert.ok(Object.hasOwn(HELM_MESSAGES, `helm.diag.${code}`), `no text for ${code}`);
});

test('a value asked about by an enclosing if is optional', () => {
  const t = (content) => codes(chart([{ path: 'templates/a.yaml', content }])).filter((c) => c.startsWith('templates/'));
  assert.deepEqual(t('{{- if .Values.nope }}\na: {{ .Values.nope }}\n{{- end }}\n'), []);
  assert.deepEqual(t('{{- if .Values.nope }}\n{{- end }}\na: {{ .Values.nope }}\n'), ['templates/a.yaml:3:missingValue']);
});
