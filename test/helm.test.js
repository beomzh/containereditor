import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as YAML from 'yaml';
import { createK8s, KINDS } from '../public/core/k8s.js';
import { createHelm } from '../public/core/helm.js';
import { createTar } from '../public/core/tar.js';

const k8s = createK8s(YAML);
const helm = createHelm(YAML);
const hasHelm = spawnSync('helm', ['version', '--short'], { encoding: 'utf8' }).status === 0;

const everything = () => KINDS.reduce((text, kind) => k8s.addDocument(text, kind), '');
const file = (chart, path) => chart.files.find((f) => f.path === path)?.content;

test('a chart for every kind: no leftovers, Secret values stay out', () => {
  const chart = helm.build(everything());
  assert.equal(chart.chart.name, 'app');
  for (const f of chart.files) assert.ok(!/__HELM_|__COLUMN__/.test(f.content), f.path);
  assert.deepEqual(YAML.parse(file(chart, 'Chart.yaml')), { apiVersion: 'v2', name: 'app', description: 'Made from Kubernetes YAML by Container Editor', type: 'application', version: '0.1.0', appVersion: '1.27-alpine' });
  // Namespace objects are left to "helm install --create-namespace".
  assert.ok(!chart.files.some((f) => f.path.startsWith('templates/namespace-')));
  assert.ok(chart.warnings.some((w) => w.key === 'k8s.diag.helmNamespaceObject'));
  assert.ok(chart.warnings.some((w) => w.key === 'k8s.diag.helmSecrets'));
  const values = YAML.parse(file(chart, 'values.yaml'));
  assert.deepEqual(values.appSecret, { username: '', password: '' });
  assert.ok(!file(chart, 'values.yaml').includes('Y2hhbmdlLW1l'), 'the base64 of "change-me" is not copied');
  assert.match(file(chart, 'templates/secret-app.yaml'), /required "Set appSecret\.password/);
  assert.equal(values.app.replicas, 2);
  assert.equal(values.app.containers.app.image.repository, 'nginxinc/nginx-unprivileged');
});

test('images, digests, ports and several containers', () => {
  const text = `apiVersion: apps/v1
kind: Deployment
metadata: { name: my-api, namespace: shop }
spec:
  replicas: 3
  selector: { matchLabels: { app: x } }
  template:
    metadata: { labels: { app: x } }
    spec:
      initContainers:
        - { name: wait, image: "registry.local:5000/tools/wait:2" }
      containers:
        - name: api
          image: registry.local:5000/team/api@sha256:${'a'.repeat(64)}
          resources: { limits: { memory: 1Gi } }
        - { name: side-car, image: busybox }
`;
  const chart = helm.build(text);
  assert.equal(chart.chart.name, 'my-api');
  const values = YAML.parse(file(chart, 'values.yaml'));
  assert.deepEqual(values.myApi.containers.api.image, { repository: `registry.local:5000/team/api@sha256:${'a'.repeat(64)}`, tag: '' });
  assert.deepEqual(values.myApi.containers.sideCar.image, { repository: 'busybox', tag: '' });
  assert.deepEqual(values.myApi.initContainers.wait.image, { repository: 'registry.local:5000/tools/wait', tag: '2' });
  assert.ok(!file(chart, 'templates/deployment-my-api.yaml').includes('namespace:'), 'the release namespace is used');
});

test('what goes to values.yaml can be chosen', () => {
  const text = `apiVersion: apps/v1
kind: Deployment
metadata: { name: web }
spec:
  replicas: 2
  selector: { matchLabels: { app: web } }
  template:
    metadata: { labels: { app: web } }
    spec:
      containers:
        - name: web
          image: nginx:1.27
          env: [{ name: LOG_LEVEL, value: info }, { name: PORT, value: "8080" }]
          ports: [{ containerPort: 8080 }]
`;
  const byDefault = helm.build(text);
  const recommended = byDefault.candidates.filter((c) => c.recommended);
  assert.deepEqual(recommended.map((c) => c.id), ['r:0:replicas', 'r:0:containers.web.image']);
  assert.ok(recommended.every((c) => c.on));
  // The other plain values are offered, switched off.
  const plain = byDefault.candidates.filter((c) => !c.recommended);
  assert.ok(plain.some((c) => c.label === 'spec.template.spec.containers[web].env[LOG_LEVEL].value' && !c.on && c.value === 'info'));
  assert.ok(plain.some((c) => c.label.endsWith('ports[0].containerPort') && c.value === 8080));
  assert.ok(!plain.some((c) => /image$|replicas$/.test(c.label)), 'a recommended value is not offered twice');
  assert.deepEqual(Object.keys(byDefault.values.web), ['replicas', 'containers']);

  // Nothing chosen: the templates keep their literals.
  const none = helm.build(text, { choose: new Set() });
  assert.deepEqual(none.values, {});
  assert.match(file(none, 'templates/deployment-web.yaml'), /replicas: 2\n/);
  assert.ok(none.candidates.every((c) => c.locked || !c.on));

  // Chosen: only those, with the original value as the default.
  const some = helm.build(text, { choose: new Set(['p:0:spec/template/spec/containers/0/env/0/value', 'p:0:spec/template/spec/containers/0/ports/0/containerPort']) });
  assert.deepEqual(some.values.web.params, { env_LOG_LEVEL: 'info', ports_0_containerPort: 8080 });
  const template = file(some, 'templates/deployment-web.yaml');
  assert.match(template, /value: \{\{ \.Values\.web\.params\.env_LOG_LEVEL \| quote \}\}/);
  assert.match(template, /containerPort: \{\{ \.Values\.web\.params\.ports_0_containerPort \}\}/);
  assert.match(template, /replicas: 2\n/);
  assert.ok(some.candidates.filter((c) => c.on).length === 2);
});

test('Chart.yaml and values.yaml each get their own things', () => {
  const text = 'apiVersion: apps/v1\nkind: Deployment\nmetadata: { name: web }\nspec:\n  selector: { matchLabels: { a: b } }\n  template:\n    metadata: { labels: { a: b } }\n    spec:\n      containers: [{ name: web, image: "registry.local:5000/web:3.1" }]\n';
  const plain = helm.build(text);
  assert.equal(YAML.parse(file(plain, 'Chart.yaml')).appVersion, '3.1');
  assert.equal(plain.values.web.containers.web.image.tag, '3.1');
  // The facts of the chart are set in Chart.yaml ...
  const facts = helm.build(text, { name: 'shop', version: '2.0.0', appVersion: '3.1.4', description: 'The shop "front"' });
  assert.deepEqual(YAML.parse(file(facts, 'Chart.yaml')), { apiVersion: 'v2', name: 'shop', description: 'The shop "front"', type: 'application', version: '2.0.0', appVersion: '3.1.4' });
  // ... and the image tag can follow appVersion, so that values.yaml has no tag of its own.
  const follow = helm.build(text, { tagFromChart: true });
  assert.deepEqual(follow.values.web.containers.web.image, { repository: 'registry.local:5000/web', tag: '' });
  assert.match(file(follow, 'templates/deployment-web.yaml'), /\(\.Values\.web\.containers\.web\.image\.tag \| default \.Chart\.AppVersion\)/);
  // A tag that differs from appVersion stays in values.yaml.
  assert.equal(helm.build(text, { tagFromChart: true, appVersion: '9' }).values.web.containers.web.image.tag, '3.1');
});

test('text that looks like a template is escaped', () => {
  const chart = helm.build('apiVersion: v1\nkind: ConfigMap\nmetadata: { name: c }\ndata:\n  alert: "{{ $labels.pod }} is down"\n');
  assert.ok(file(chart, 'templates/configmap-c.yaml').includes('{{ "{{" }} $labels.pod }} is down'));
});

test('wrong input is refused with a reason', () => {
  assert.throws(() => helm.build(''), { key: 'k8s.err.helmEmpty' });
  assert.throws(() => helm.build('kind: [unclosed'), { key: 'k8s.err.helmSyntax' });
  assert.throws(() => helm.build('apiVersion: v1\nkind: Namespace\nmetadata: { name: only }\n'), { key: 'k8s.err.helmEmpty' });
  const ok = 'apiVersion: v1\nkind: ConfigMap\nmetadata: { name: c }\n';
  assert.throws(() => helm.build(ok, { name: 'Bad_Name' }), { key: 'k8s.err.helmName' });
  assert.throws(() => helm.build(ok, { version: 'one' }), { key: 'k8s.err.helmVersion' });
  assert.equal(helm.build(ok, { name: 'mine', version: '2.0.0-rc.1' }).chart.name, 'mine');
});

test('tar archives have valid headers and contents', () => {
  const long = `chart/templates/${'x'.repeat(95)}.yaml`;
  const tar = createTar([{ path: 'chart/a.txt', content: 'hello' }, { path: long, content: 'x'.repeat(700) }], { mtime: 1 });
  assert.equal(tar.length % 512, 0);
  const text = (from, length) => new TextDecoder().decode(tar.slice(from, from + length)).replace(/\0.*$/s, '');
  assert.equal(text(0, 100), 'chart/a.txt');
  assert.equal(parseInt(text(124, 12), 8), 5);
  assert.equal(text(512, 5), 'hello');
  // the checksum field is the sum of the header with spaces in its place
  const header = tar.slice(0, 512).map((b, i) => (i >= 148 && i < 156 ? 32 : b));
  assert.equal(parseInt(text(148, 8), 8), header.reduce((a, b) => a + b, 0));
  assert.ok(text(1024, 100).length > 0 && text(1024 + 345, 155).startsWith('chart/'), 'a long path is split into prefix and name');
});

// ---- the real thing: lint and render with Helm, and compare with the YAML we started from ----
const objectsOf = (yaml) => YAML.parseAllDocuments(yaml).map((d) => d.toJS()).filter((o) => o && o.kind);
const byIdentity = (list) => new Map(list.map((o) => [`${o.kind}/${o.metadata.name}`, o]));
const decode = (b64) => Buffer.from(b64, 'base64').toString('utf8');

async function writeChart(chart) {
  const dir = await mkdtemp(join(tmpdir(), 'helm-'));
  for (const f of chart.files) {
    await mkdir(dirname(join(dir, f.path)), { recursive: true });
    await writeFile(join(dir, f.path), f.content);
  }
  return dir;
}

function renderAndCompare(source, { namespace = 'default', chartOptions } = {}) {
  return async () => {
    const chart = helm.build(source, chartOptions);
    const dir = await writeChart(chart);
    const lint = spawnSync('helm', ['lint', dir, '--set', 'x=y'], { encoding: 'utf8' });
    assert.equal(lint.status, 0, lint.stdout + lint.stderr);

    // Give the Secret values the original data, so that the rendering can match.
    const all = objectsOf(source);
    // The namespaces the chart leaves to the release: those used by objects and the ones created in the file.
    const released = new Set(all.flatMap((o) => [o.metadata?.namespace, o.kind === 'Namespace' ? o.metadata.name : null]).filter(Boolean));
    const original = all.filter((o) => o.kind !== 'Namespace');
    const secrets = {};
    const wanted = [];
    for (const o of original) {
      const copy = structuredClone(o);
      delete copy.metadata.namespace;
      for (const s of copy.subjects ?? []) if (s.kind === 'ServiceAccount' && released.has(s.namespace)) s.namespace = namespace;
      wanted.push(copy);
      if (o.kind === 'Secret') {
        const key = chart.warnings.length && Object.keys(chart.values).find((k) => Object.keys(chart.values[k]).some((n) => n in { ...o.data, ...o.stringData }));
        secrets[key] = { ...Object.fromEntries(Object.entries(o.data ?? {}).map(([k, v]) => [k, decode(v)])), ...(o.stringData ?? {}) };
      }
    }
    await writeFile(join(dir, 'secrets.yaml'), YAML.stringify(secrets));
    const render = spawnSync('helm', ['template', 'rel', dir, '--namespace', namespace, '-f', join(dir, 'secrets.yaml')], { encoding: 'utf8' });
    assert.equal(render.status, 0, render.stderr);
    const rendered = byIdentity(objectsOf(render.stdout));
    assert.equal(rendered.size, wanted.length);
    for (const want of wanted) assert.deepEqual(rendered.get(`${want.kind}/${want.metadata.name}`), want, `${want.kind} ${want.metadata.name}`);

    // Without the Secret values the install is refused, not made with empty passwords.
    if (Object.keys(secrets).length) {
      const refused = spawnSync('helm', ['template', 'rel', dir], { encoding: 'utf8' });
      assert.notEqual(refused.status, 0);
      assert.match(refused.stderr, /Set \w+\./);
    }
  };
}

test('Helm: every kind renders to the objects it started from', { skip: !hasHelm }, renderAndCompare(everything()));

test('Helm: namespaces, subjects, escapes and several containers survive', { skip: !hasHelm }, async () => {
  let text = k8s.addDocument('', 'Namespace', { name: 'dev' });
  text = k8s.addDocument(text, 'Deployment');
  text = k8s.addDocument(text, 'ServiceAccount');
  text = k8s.addDocument(text, 'ClusterRoleBinding');
  text = k8s.addDocument(text, 'ConfigMap');
  text = k8s.addDocument(text, 'Secret');
  for (const [index, doc] of k8s.parse(text).docs.entries()) {
    if (['Deployment', 'ServiceAccount', 'ConfigMap', 'Secret'].includes(doc.kind)) text = k8s.setValue(text, index, ['metadata', 'namespace'], 'dev');
  }
  text += `---
apiVersion: v1
kind: ConfigMap
metadata: { name: rules, namespace: dev }
data:
  alert: '{{ $labels.pod }} is down'
  other: "{{ \\"x\\" }}"
`;
  await renderAndCompare(text, { namespace: 'dev', chartOptions: { name: 'shop', version: '1.2.3' } })();
});

test('Helm: with every value chosen the chart still renders to the same objects', { skip: !hasHelm }, async () => {
  const source = everything();
  const everyId = new Set(helm.build(source).candidates.map((c) => c.id));
  await renderAndCompare(source, { chartOptions: { choose: everyId } })();
});

test('Helm: with nothing chosen it does too, and values.yaml only asks for Secrets', { skip: !hasHelm }, async () => {
  const source = everything();
  const chart = helm.build(source, { choose: new Set() });
  assert.deepEqual(Object.keys(chart.values), ['appSecret']);
  await renderAndCompare(source, { chartOptions: { choose: new Set() } })();
});

test('Helm: the image tag following appVersion renders to the same objects', { skip: !hasHelm }, async () => {
  await renderAndCompare(everything(), { chartOptions: { tagFromChart: true, description: 'My "chart"', appVersion: '1.27-alpine' } })();
});
