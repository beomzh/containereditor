import { test } from 'node:test';
import assert from 'node:assert/strict';
import YAML from 'yaml';
import { insertKey } from '../public/core/yaml-insert.js';
import { createHelmCheck, subchartValues, fromSubchart } from '../public/core/helm-check.js';

const kept = (before, after) => {
  const lines = after.split('\n');
  let at = 0;
  for (const line of before.split('\n')) {
    // "key: {}" loses its empty value when something goes under it
    const found = lines.findIndex((l, i) => i >= at && (l === line || l === line.replace(/\s*\{\}/, '')));
    assert.ok(found >= 0, `line lost: ${JSON.stringify(line)}`);
    at = found + 1;
  }
};

const VALUES = `# Default values.
replicaCount: 1

image:
  repository: nginx   # the image
  # tag: latest
podSecurityContext: {}
  # fsGroup: 2000

resources:
list:
- name: a
  paths:
    - /
long: this is a very long single line value that goes well beyond eighty characters so that folding would show
flow: { a: 1 }

# trailing comment
`;

test('adding a key leaves every other line as it was', () => {
  for (const path of [['web'], ['image', 'tag'], ['image', 'pull', 'policy'], ['podSecurityContext', 'fsGroup'], ['resources', 'limits', 'cpu'], ['flow', 'b']]) {
    const out = insertKey(YAML, VALUES, path, '');
    assert.ok(out !== null, path.join('.'));
    if (path[0] !== 'flow') kept(VALUES, out);
    assert.equal(YAML.parseDocument(out).getIn(path), '', path.join('.'));
  }
  assert.equal(insertKey(YAML, 'a:\n    b: 1\nc: 2\n', ['a', 'd'], ''), 'a:\n    b: 1\n    d: ""\nc: 2\n');
  assert.equal(insertKey(YAML, 'a:\n  b: |\n    x\n\n    y\nc: 2', ['a', 'd'], 3), 'a:\n  b: |\n    x\n\n    y\n  d: 3\nc: 2');
});

test('empty files, windows line ends and places that cannot take a key', () => {
  assert.equal(insertKey(YAML, '', ['a', 'b'], ''), 'a:\n  b: ""\n');
  assert.equal(insertKey(YAML, '# only a comment', ['a'], 1), '# only a comment\na: 1\n');
  assert.equal(insertKey(YAML, '{}\n', ['a'], 1), 'a: 1\n');
  assert.equal(insertKey(YAML, 'a: ~\r\nb: 1\r\n', ['a', 'c'], 2), 'a:\r\n  c: 2\r\nb: 1\r\n');
  assert.equal(insertKey(YAML, 'a: 1\n', ['a', 'b'], ''), null);
  assert.equal(insertKey(YAML, 'a: [x]\n', ['a', 'b'], ''), null);
  assert.equal(insertKey(YAML, 'a: 1\n', ['a'], 2), null);
  assert.equal(insertKey(YAML, '- a\n', ['a'], 2), null);
  assert.equal(insertKey(YAML, 'a: : :\n', ['b'], 2), null);
});

const { check } = createHelmCheck(YAML);
const sub = (name, extra = []) => [
  { path: `charts/${name}/Chart.yaml`, content: `apiVersion: v2\nname: ${name}\nversion: 1.0.0\n` },
  ...extra.map(([path, content]) => ({ path: `charts/${name}/${path}`, content })),
];
const top = (dependencies, template) => [
  { path: 'Chart.yaml', content: `apiVersion: v2\nname: app\nversion: 0.1.0\n${dependencies}` },
  { path: 'values.yaml', content: '' },
  { path: 'templates/a.yaml', content: `kind: ConfigMap\ndata:\n${template}` },
];
const codes = (files) => check(files).map((d) => `${d.code}:${d.params.path ?? d.params.name ?? ''}`);

test('values and templates of subcharts are not reported as missing', () => {
  const files = [
    ...top('dependencies:\n  - name: redis\n    alias: cache\n    version: 1.0.0\n  - name: common\n    version: 1.0.0\n    import-values: [defaults]\n',
      '  a: {{ .Values.cache.port }}\n  b: {{ include "common.name" . }}\n  c: {{ .Values.shared }}\n  d: {{ .Values.cache.nope }}\n  e: {{ .Values.redis.port }}\n'),
    ...sub('redis', [['values.yaml', 'port: 6379\n']]),
    ...sub('common', [['values.yaml', 'exports:\n  defaults:\n    shared: 1\n'], ['templates/_n.tpl', '{{- define "common.name" -}}x{{- end }}\n']]),
  ];
  assert.deepEqual(codes(files), ['missingValue:.Values.cache.nope', 'missingValue:.Values.redis.port']);
  assert.deepEqual(fromSubchart(subchartValues(YAML, files), ['cache', 'port']), { file: 'charts/redis/values.yaml', path: ['port'] });
});

test('a dependency whose files are not here is not guessed about', () => {
  const files = top('dependencies:\n  - name: redis\n    version: 1.0.0\n', '  a: {{ .Values.redis.port }}\n  b: {{ include "redis.name" . }}\n  c: {{ .Values.other }}\n');
  assert.deepEqual(codes(files), ['missingValue:.Values.other']);
});

test('a chart name Helm accepts is a warning, not an error', () => {
  const severity = (name) => check([{ path: 'Chart.yaml', content: `apiVersion: v2\nname: ${name}\nversion: 0.1.0\n` }])[0]?.severity;
  assert.equal(severity('my-chart'), undefined);
  assert.equal(severity('My_chart'), 'warning');
  assert.equal(severity('"a/b"'), 'error');
});
