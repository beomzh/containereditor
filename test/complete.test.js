import test from 'node:test';
import assert from 'node:assert/strict';
import * as YAML from 'yaml';
import { completeDockerfile } from '../public/core/complete-dockerfile.js';
import { completeK8s } from '../public/core/complete-k8s.js';
import { createK8s, KINDS } from '../public/core/k8s.js';
import { MESSAGES } from '../public/core/i18n.js';

// "|" marks the cursor.
const at = (complete, marked, extra) => {
  const cursor = marked.indexOf('|');
  const text = [marked.slice(0, cursor), marked.slice(cursor + 1)].join('');
  const result = complete(text, cursor, extra);
  const apply = (label) => {
    const found = result.items.find((i) => i.label === label);
    assert.ok(found, `no "${label}" in ${result.items.map((i) => i.label)}`);
    return text.slice(0, result.from) + found.insert.replace('$0', '|') + text.slice(cursor);
  };
  for (const item of result.items) assert.ok(MESSAGES[item.detail], `missing message ${item.detail}`);
  return { labels: result.items.map((i) => i.label), apply, tagQuery: result.tagQuery };
};
const docker = (marked) => at(completeDockerfile, marked);
const k8s = (marked, extra) => at(completeK8s, marked, extra);

test('Dockerfile: instructions, images, tags, stages and flags', () => {
  assert.equal(docker('FR|').apply('FROM'), 'FROM |');
  assert.ok(docker('FROM |').labels.includes('node:22-alpine'));
  assert.deepEqual(docker('FROM node:2|').tagQuery, { repository: 'node', prefix: '2' });
  assert.deepEqual(docker('FROM node:22 |').labels, ['AS']);
  const two = 'FROM a:1 AS build\nRUN useradd -r app\nFROM b:1\n';
  assert.ok(docker(`${two}COPY --from=|`).labels.includes('build'));
  assert.ok(docker(`${two}COPY --|`).labels.includes('--chown='));
  assert.equal(docker(`${two}USER |`).labels[0], 'app');
  assert.ok(docker('FROM a:1\nRUN x \\\n  --mount|').labels.length === 0);
  assert.deepEqual(docker('# FR|').labels, []);
});

test('Dockerfile: variables in scope', () => {
  const text = 'ARG V=1\nFROM a:${|';
  assert.deepEqual(docker(text).labels, ['${V}']);
  assert.deepEqual(docker('ARG G\nFROM a\nARG LOCAL\nENV HOME_DIR=/x\nWORKDIR $|').labels, ['${LOCAL}', '${HOME_DIR}']);
});

const deployment = (body) => `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  template:\n    spec:\n      containers:\n        - name: web\n${body}`;

test('Kubernetes: keys follow the position and skip existing ones', () => {
  assert.ok(k8s('|').labels.includes('kind'));
  assert.ok(k8s('kind: |').labels.includes('Deployment'));
  const top = k8s('apiVersion: v1\nkind: Service\nmetadata:\n  name: a\n|').labels;
  assert.ok(top.includes('spec') && !top.includes('kind'));

  const inContainer = k8s(deployment('          |')).labels;
  assert.ok(inContainer.includes('image') && inContainer.includes('resources'));
  assert.ok(!inContainer.includes('name'));
  assert.ok(k8s(deployment('          resources:\n            |')).labels.includes('limits'));
  assert.ok(k8s(deployment('          resources:\n            limits:\n              |')).labels.includes('memory'));
  assert.ok(k8s(deployment('          image: x\n      |')).labels.includes('volumes'));
  // compact list style
  assert.ok(k8s('kind: Service\nspec:\n  ports:\n  - |').labels.includes('targetPort'));
  // a second list item offers every key again
  assert.ok(k8s(deployment('        - |')).labels.includes('name'));
});

test('Kubernetes: values, references and Dockerfile ports', () => {
  assert.deepEqual(k8s(deployment('          imagePullPolicy: |')).labels, ['IfNotPresent', 'Always', 'Never']);
  assert.equal(k8s(deployment('          ports:\n            - containerPort: |'), { image: { expose: ['9090/tcp'] } }).labels[0], '9090');
  const refs = `kind: ConfigMap\nmetadata:\n  name: settings\n---\n${deployment('          envFrom:\n            - configMapRef:\n                name: |')}`;
  assert.deepEqual(k8s(refs).labels, ['settings']);
  assert.deepEqual(k8s(deployment('          image: nginx:1.2|')).tagQuery, { repository: 'nginx', prefix: '1.2' });
});

test('Kubernetes: accepting a key keeps the YAML valid', () => {
  const lib = createK8s(YAML);
  // The inserted text carries one cursor mark; every mark is replaced.
  const fill = (marked, label, value) => k8s(marked).apply(label).replaceAll('|', value);
  for (const [marked, label, value] of [
    [deployment('          |'), 'ports', 'containerPort: 80'],
    [deployment('          |'), 'resources', 'limits: {}'],
    ['kind: Service\nspec:\n  |', 'ports', 'port: 80'],
    [deployment('          ports:\n            |'), 'containerPort', '80'],
  ]) {
    const result = fill(marked, label, value);
    assert.deepEqual(lib.parse(result).errors, [], result);
  }
  // Every template parses, and every key in it is known to the completion schema.
  for (const kind of KINDS) {
    const lines = lib.template(kind).split('\n');
    lines.forEach((line, i) => {
      const m = /^( *(?:- )?)([A-Za-z]+):/.exec(line);
      if (!m || /(labels|matchLabels|selector|data|stringData|annotations):/.test(lines.slice(0, i).reverse().find((l) => l.search(/\S/) < line.search(/\S/)) ?? '')) return;
      const text = [...lines.slice(0, i), `${m[1]}${m[2]}`].join('\n');
      const found = completeK8s(text, text.length).items.map((item) => item.label);
      // The word itself is dropped when it would not change, so ask with one letter less.
      const shorter = text.slice(0, -1);
      const labels = completeK8s(shorter, shorter.length).items.map((item) => item.label);
      assert.ok(labels.includes(m[2]) || found.includes(m[2]), `${kind}: ${line.trim()} -> ${labels}`);
    });
  }
});

test('tag list: prefix first, only allowed registries', async () => {
  const { createChecker } = await import('../server/registry.js');
  const seen = [];
  const check = createChecker(async (url) => {
    seen.push(new URL(url).host);
    return new Response(JSON.stringify({ results: [{ name: '20-alpine' }, { name: '22-alpine3.20' }, { name: '22' }, { name: '<bad>' }] }));
  });
  assert.deepEqual(await check.listTags('node', '22'), ['22', '22-alpine3.20']);
  assert.deepEqual(await check.listTags('evil.example/a', ''), []);
  assert.deepEqual(await check.listTags('node:1', ''), []);
  assert.deepEqual(seen, ['hub.docker.com']);
});

test('Kubernetes: odd input cannot stall the name lookup', () => {
  const text = `kind: ConfigMap\nmetadata:\n${'\t\t\n'.repeat(5000)}---\nkind: Pod\nspec:\n  serviceName: `;
  const started = Date.now();
  completeK8s(`kind: StatefulSet\nspec:\n  serviceName: `, 42);
  completeK8s(`${text}\n---\nkind: StatefulSet\nspec:\n  serviceName: `, text.length + 45);
  assert.ok(Date.now() - started < 1000);
});
