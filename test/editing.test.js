import test from 'node:test';
import assert from 'node:assert/strict';
import * as YAML from 'yaml';
import { applyKey, SHORTCUTS } from '../public/core/keys.js';
import { completeDockerfile } from '../public/core/complete-dockerfile.js';
import { completeK8s } from '../public/core/complete-k8s.js';
import { packagesFor } from '../public/core/packages.js';
import { createK8s } from '../public/core/k8s.js';
import { MESSAGES } from '../public/core/i18n.js';

// "|" is the cursor, two of them a selection.
const parse = (marked) => {
  const parts = marked.split('|');
  const value = parts.join('');
  return { value, start: parts[0].length, end: parts.length === 3 ? parts[0].length + parts[1].length : parts[0].length };
};
const show = ({ value, start, end }) => (start === end ? [value.slice(0, start), value.slice(start)].join('|') : [value.slice(0, start), value.slice(start, end), value.slice(end)].join('|'));
const press = (marked, key, mods = {}, unit = '  ') => {
  const result = applyKey(parse(marked), { key, ...mods }, unit);
  return result ? show(result) : null;
};

test('quotes and brackets come in pairs, like in VS Code', () => {
  assert.equal(press('ENV A=|', '"'), 'ENV A="|"');
  assert.equal(press('CMD |', '['), 'CMD [|]');
  assert.equal(press('CMD ["x|"]', '"'), 'CMD ["x"|]');
  assert.equal(press('CMD ["x"|]', ']'), 'CMD ["x"]|');
  assert.equal(press('a "|"', 'Backspace'), 'a |');
  assert.equal(press('run |abc| now', '('), 'run (|abc|) now');
  assert.equal(press("don|", "'"), null); // apostrophe inside a word
  assert.equal(press('x |y', '('), null); // right before a word
  assert.equal(press('abc|', 'Backspace'), null);
});

test('indent, comment, move, copy and delete lines', () => {
  assert.equal(press('a:|', 'Tab'), 'a:  |');
  assert.equal(press('|a\nb|', 'Tab'), '|  a\n  b|');
  assert.equal(press('    a|', 'Tab', { shift: true }), '  a|');
  assert.equal(press('RUN x|', '/', { mod: true, code: 'Slash' }), '# RUN x|');
  assert.equal(press('# RUN x|', '/', { mod: true, code: 'Slash' }), 'RUN x|');
  assert.equal(press('a\nb|', 'ArrowUp', { alt: true }), 'b|\na');
  assert.equal(press('a|\nb', 'ArrowDown', { alt: true }), 'b\na|');
  assert.equal(press('a|\nb', 'ArrowUp', { alt: true }), 'a|\nb');
  assert.equal(press('a|', 'ArrowDown', { alt: true, shift: true }), 'a\na|');
  assert.equal(press('a\nb|\nc', 'K', { mod: true, shift: true, code: 'KeyK' }), 'a\n|c');
  assert.equal(press('  a|b\nc', 'Enter', { mod: true }), '  ab\n  |\nc');
  assert.equal(press('CMD [|]', 'Enter', {}, '    '), 'CMD [\n    |\n]');
  assert.equal(press('RUN a \\|', 'Enter', {}, '    '), 'RUN a \\\n    |');
  assert.equal(press('plain|', 'Enter'), null);
  assert.equal(press('x|', 'a'), null);
  for (const [action] of SHORTCUTS) assert.ok(MESSAGES[action], action);
});

const suggest = (marked) => {
  const cursor = marked.indexOf('|');
  const text = [marked.slice(0, cursor), marked.slice(cursor + 1)].join('');
  const result = completeDockerfile(text, cursor);
  for (const entry of result.items) assert.ok(MESSAGES[entry.detail], entry.detail);
  return result.items.map((i) => i.label);
};

test('package names are found by what they provide, per distribution', () => {
  assert.ok(suggest('FROM a\nRUN dnf install -y tel|').includes('telnet'));
  assert.ok(suggest('FROM a\nRUN apk add --no-cache tel|').includes('busybox-extras'));
  assert.ok(suggest('FROM a\nRUN apt-get update && apt-get install -y dig|').includes('dnsutils'));
  assert.ok(suggest('FROM a\nRUN microdnf install -y \\\n    curl \\\n    net|').includes('net-tools'));
  assert.ok(suggest('FROM a\nRUN pip install requ|').includes('requests'));
  assert.ok(!suggest('FROM a\nRUN dnf install -y curl |').includes('curl'));
  assert.equal(packagesFor('echo install tel'), null);
});

test('root user and well-known labels are offered', () => {
  assert.ok(suggest('FROM a\nUSER |').includes('root'));
  assert.ok(suggest('FROM a\nLABEL ven|').includes('vendor'));
  assert.ok(suggest('FROM a\nLABEL sum|').includes('summary'));
  assert.ok(suggest('FROM a\nLABEL name="x" desc|').includes('description'));
});

test('PersistentVolume: template, checks, form, claim link and suggestions', () => {
  const k8s = createK8s(YAML);
  const pv = k8s.template('PersistentVolume', { name: 'data' });
  assert.deepEqual(k8s.validate(pv).filter((d) => d.severity !== 'info'), []);
  const codes = (text) => k8s.validate(text).map((d) => d.code);
  assert.ok(codes(pv.replace('  nfs:\n    server: nfs.example.com\n    path: /exports/data\n', '')).includes('volume-source'));
  assert.ok(codes(pv.replace('Retain', 'Keep')).includes('reclaim'));
  assert.ok(codes(pv.replace('name: data', 'name: data\n  namespace: x')).includes('cluster-scoped'));
  assert.ok(k8s.form(pv, 0).groups.flatMap((g) => g.fields).some((f) => f.path.join('.') === 'spec.nfs.server'));

  const both = `${pv}---\n${k8s.template('PersistentVolumeClaim').replace('spec:\n', 'spec:\n  volumeName: data\n')}`;
  assert.ok(!codes(both).includes('volume-external'));
  assert.ok(k8s.summary(both).links.some((l) => l.from === 1 && l.to === 0));
  const claim = 'kind: PersistentVolume\nmetadata:\n  name: data\n---\nkind: PersistentVolumeClaim\nspec:\n  volumeName: ';
  assert.deepEqual(completeK8s(claim, claim.length).items.map((i) => i.label), ['data']);
});

test('CronJob options and Secret stringData are in the form', () => {
  const k8s = createK8s(YAML);
  const paths = (text) => k8s.form(text, 0).groups.flatMap((g) => g.fields.map((f) => f.path.join('.')));
  const cron = k8s.template('CronJob');
  for (const path of ['spec.successfulJobsHistoryLimit', 'spec.failedJobsHistoryLimit', 'spec.suspend', 'spec.timeZone', 'spec.startingDeadlineSeconds',
    'spec.jobTemplate.spec.completions', 'spec.jobTemplate.spec.ttlSecondsAfterFinished']) assert.ok(paths(cron).includes(path), path);
  const changed = k8s.setValue(cron, 0, ['spec', 'failedJobsHistoryLimit'], 5);
  assert.match(changed, /failedJobsHistoryLimit: 5/);
  assert.ok(k8s.validate(cron.replace('failedJobsHistoryLimit: 1', 'failedJobsHistoryLimit: -1')).some((d) => d.code === 'count'));

  const secret = k8s.template('Secret');
  const add = k8s.form(secret, 0).groups.find((g) => g.id === 'stringData').add;
  const added = k8s.addItem(secret, 0, add, { key: 'greeting', value: 'hello' });
  assert.match(added, /stringData:\n {2}greeting: hello/);
  assert.deepEqual(k8s.validate(added).filter((d) => d.severity === 'error'), []);
});

test('Secret types, labels and annotations, and PersistentVolume sources', () => {
  const k8s = createK8s(YAML);
  const group = (text, id) => k8s.form(text, 0).groups.find((g) => g.id === id);
  const field = (text, path) => k8s.form(text, 0).groups.flatMap((g) => g.fields).find((f) => f.path.join('.') === path);
  const codes = (text) => k8s.validate(text).map((d) => d.code);

  const secret = k8s.template('Secret');
  assert.equal(field(secret, 'type').type, 'select');
  assert.ok(field(secret, 'type').options.includes('kubernetes.io/ssh-auth'));
  const tls = k8s.setValue(secret, 0, ['type'], 'kubernetes.io/tls');
  assert.ok(!codes(tls).includes('secret-keys')); // the required keys are added
  const emptied = k8s.removeAt(k8s.removeAt(tls, 0, ['data', 'tls.crt']), 0, ['data', 'tls.key']);
  assert.equal(codes(emptied).filter((c) => c === 'secret-keys').length, 2);
  assert.ok(!codes(k8s.setValue(secret, 0, ['type'], 'kubernetes.io/basic-auth')).includes('secret-keys'));

  const deployment = k8s.template('Deployment');
  let changed = k8s.addItem(deployment, 0, group(deployment, 'labels').add, { key: 'team', value: 'a1' });
  changed = k8s.addItem(changed, 0, group(changed, 'annotations').add, { key: 'prometheus.io/scrape', value: 'true' });
  assert.match(changed, /labels:\n {4}team: a1/);
  assert.match(changed, /prometheus\.io\/scrape: "true"/);
  assert.ok(group(changed, 'podLabels') && group(changed, 'podAnnotations'));
  assert.ok(codes(k8s.setValue(changed, 0, ['metadata', 'labels', 'team'], 'no spaces here')).includes('label'));

  let pv = k8s.template('PersistentVolume', { name: 'data' });
  for (const source of ['hostPath', 'local', 'csi', 'iscsi', 'fc', 'nfs']) {
    pv = k8s.setValue(pv, 0, ['spec', 'volumeSource'], source);
    assert.match(pv, new RegExp(`\\n  ${source}:`), source);
    assert.equal(field(pv, 'spec.volumeSource').value, source);
    assert.deepEqual(k8s.validate(pv).filter((d) => d.severity === 'error'), [], source);
    assert.equal(/nodeAffinity/.test(pv), source === 'local', source);
  }
});

test('shared namespace and labels change in all objects at once', () => {
  const k8s = createK8s(YAML);
  let text = k8s.addDocument(k8s.addDocument(k8s.template('Deployment', { name: 'web' }), 'Service', { name: 'web' }), 'Ingress', { name: 'web' });
  text = k8s.addDocument(text, 'PersistentVolume', { name: 'disk' });
  const info = k8s.shared(text);
  assert.deepEqual([info.count, info.namespaces], [4, ['']]);
  assert.deepEqual(info.labels.find((l) => l.key === 'app.kubernetes.io/name').values, ['web']);

  const moved = k8s.setNamespaceAll(text, 'shop');
  assert.equal(moved.match(/namespace: shop/g).length, 3); // not the PersistentVolume
  assert.equal(k8s.setNamespaceAll(moved, '').match(/namespace:/g), null);

  const relabelled = k8s.renameLabelAll(text, 'app.kubernetes.io/name', 'web', 'shop-web');
  assert.equal(relabelled.match(/app\.kubernetes\.io\/name: shop-web/g).length, 3); // selector, template, service selector
  assert.ok(!k8s.validate(relabelled).some((d) => d.severity !== 'info'));

  const labelled = k8s.addLabelAll(text, 'team', 'a1');
  assert.equal(labelled.match(/team: a1/g).length, 5); // four objects and the Pod template
  assert.doesNotMatch(labelled.split('---')[0].split('selector:')[1].split('template:')[0], /team/);
});

test('renaming an object updates references; namespace mismatches are reported', () => {
  const k8s = createK8s(YAML);
  const text = k8s.addDocument(k8s.addDocument(k8s.template('Deployment', { name: 'web' }), 'Service', { name: 'web' }), 'Ingress', { name: 'web' });
  const renamed = k8s.renameObject(text, 1, 'web-svc');
  assert.match(renamed, /service:\n\s+name: web-svc/);
  assert.equal(k8s.parse(renamed).docs[1].name, 'web-svc');
  assert.equal(k8s.parse(renamed).docs[0].name, 'web'); // only the Service was renamed

  const split = k8s.setValue(k8s.setValue(k8s.setValue(text, 0, ['metadata', 'namespace'], 'a'), 1, ['metadata', 'namespace'], 'b'), 2, ['metadata', 'namespace'], 'c');
  const found = k8s.validate(split).filter((d) => d.code === 'namespace-mismatch');
  assert.deepEqual(found.map((d) => d.doc).sort(), [1, 2]);
});

test('only mistyped built-in Secret types are reported', () => {
  const k8s = createK8s(YAML);
  const codes = (type) => k8s.validate(k8s.setValue(k8s.template('Secret'), 0, ['type'], type)).map((d) => d.code);
  assert.ok(codes('kubernetes.io/tsl').includes('secret-type'));
  assert.ok(!codes('example.com/kubernetes.io/custom').includes('secret-type'));
  assert.ok(!codes('my-company/token').includes('secret-type'));
});

test('changing a Secret type updates its data without losing typed values', () => {
  const k8s = createK8s(YAML);
  const keys = (text) => Object.keys(YAML.parse(text).data ?? {});
  const secret = k8s.template('Secret');
  const tls = k8s.setValue(secret, 0, ['type'], 'kubernetes.io/tls');
  assert.deepEqual(keys(tls), ['tls.crt', 'tls.key']);
  assert.deepEqual(k8s.validate(tls).filter((d) => d.severity === 'error'), []);
  assert.deepEqual(keys(k8s.setValue(tls, 0, ['type'], 'kubernetes.io/ssh-auth')), ['ssh-privatekey']);

  const typed = k8s.setValue(secret, 0, ['data', 'password'], 'my-real-password');
  assert.deepEqual(keys(k8s.setValue(typed, 0, ['type'], 'kubernetes.io/tls')), ['password', 'tls.crt', 'tls.key']);
  const token = k8s.setValue(secret, 0, ['type'], 'kubernetes.io/service-account-token');
  assert.match(token, /kubernetes\.io\/service-account\.name: default/);
});

test('PersistentVolume storage can be unset, init containers can be added', () => {
  const k8s = createK8s(YAML);
  const pv = k8s.template('PersistentVolume');
  const none = k8s.setValue(pv, 0, ['spec', 'volumeSource'], '');
  assert.doesNotMatch(none, /nfs:/);
  assert.equal(k8s.form(none, 0).groups.find((g) => g.id === 'source').fields.length, 1);
  assert.ok(k8s.validate(none).some((d) => d.code === 'volume-source'));
  // The form's "(not set)" goes through removeAt.
  assert.doesNotMatch(k8s.removeAt(pv, 0, ['spec', 'volumeSource']), /nfs:/);
  const tls = k8s.setValue(k8s.template('Secret'), 0, ['type'], 'kubernetes.io/tls');
  assert.doesNotMatch(k8s.removeAt(tls, 0, ['type']), /tls\.crt/);

  const deployment = k8s.template('Deployment');
  const add = k8s.form(deployment, 0).groups.find((g) => g.id === 'containers').add;
  const text = k8s.addItem(deployment, 0, add, { target: 'initContainers', name: 'setup', image: 'busybox:1.36' });
  assert.equal(YAML.parse(text).spec.template.spec.initContainers[0].name, 'setup');
  assert.ok(k8s.form(text, 0).groups.some((g) => g.label === 'setup (init)'));
});

test('annotation values are checked where a wrong one is ignored', async () => {
  const { checkAnnotation } = await import('../public/core/annotations.js');
  const key = 'haproxy.router.openshift.io/timeout';
  assert.equal(checkAnnotation(key, '30s'), null);
  assert.equal(checkAnnotation(key, '30'), 'no-unit');
  assert.equal(checkAnnotation(key, '30 sec'), 'invalid');
  assert.equal(checkAnnotation('nginx.ingress.kubernetes.io/proxy-read-timeout', '60'), null);
  assert.equal(checkAnnotation('example.com/anything', 'x y'), null);
  const k8s = createK8s(YAML);
  const route = k8s.template('Route').replace('name: app\n', 'name: app\n  annotations:\n    haproxy.router.openshift.io/timeout: "30"\n');
  assert.ok(k8s.validate(route).some((d) => d.code === 'annotation'));
  const typed = 'kind: Route\nmetadata:\n  annotations:\n    haproxy.router.openshift.io/timeout: ';
  assert.ok(completeK8s(typed, typed.length).items.some((i) => i.label === '"30s"'));
});

test('ServiceAccount and Namespace: templates, checks, references and renaming', () => {
  const k8s = createK8s(YAML);
  for (const kind of ['ServiceAccount', 'Namespace']) assert.deepEqual(k8s.validate(k8s.template(kind)), [], kind);

  let text = k8s.addDocument(k8s.template('Namespace', { name: 'shop' }), 'ServiceAccount', { name: 'runner' });
  text = k8s.addDocument(text, 'Deployment', { name: 'web' });
  text = k8s.setValue(text, 2, ['spec', 'template', 'spec', 'serviceAccountName'], 'runner');
  text = k8s.setNamespaceAll(text, 'shop');
  assert.equal(text.match(/namespace: shop/g).length, 2); // not the Namespace itself
  assert.deepEqual(k8s.validate(text).filter((d) => d.severity !== 'info'), []);
  assert.ok(k8s.summary(text).links.length >= 0);

  const renamed = k8s.renameObject(k8s.renameObject(text, 1, 'deployer'), 0, 'store');
  assert.match(renamed, /serviceAccountName: deployer/);
  assert.equal(renamed.match(/namespace: store/g).length, 2);

  const codes = (t) => k8s.validate(t).map((d) => d.code);
  assert.ok(codes(k8s.template('Namespace', { name: 'kube-tools' })).includes('reserved-namespace'));
  assert.ok(codes(k8s.template('Namespace').replace('baseline', 'strict')).includes('pod-security'));
  assert.ok(codes(k8s.setValue(text, 2, ['metadata', 'namespace'], 'other')).includes('namespace-mismatch'));

  const account = k8s.template('ServiceAccount');
  const add = k8s.form(account, 0).groups.find((g) => g.id === 'pullSecrets').add;
  assert.match(k8s.addItem(account, 0, add, { name: 'registry' }), /imagePullSecrets:\n {2}- name: registry/);
});

test('actions apply only to the chosen objects, which can be saved on their own', () => {
  const k8s = createK8s(YAML);
  let text = k8s.addDocument(k8s.addDocument(k8s.template('Deployment', { name: 'a' }), 'Service', { name: 'b' }), 'ConfigMap', { name: 'c' });
  text = `# first\n${text}`;
  assert.equal(k8s.setNamespaceAll(text, 'shop', [1]).match(/namespace: shop/g).length, 1);
  assert.equal(k8s.setNamespaceAll(text, 'shop', [0, 2]).match(/namespace: shop/g).length, 2);
  assert.equal(k8s.addLabelAll(text, 'team', 'x', [2]).match(/team: x/g).length, 1);
  assert.equal(k8s.shared(text, [1]).count, 1);

  const picked = k8s.extract(text, [0, 2]);
  assert.deepEqual(k8s.parse(picked).docs.map((d) => d.name), ['a', 'c']);
  assert.match(picked, /^# first/);
  assert.deepEqual(k8s.parse(k8s.extract(text, [1])).docs.map((d) => d.kind), ['Service']);
});

test('suggestions and shared label edits stay with the objects they mean something on', async () => {
  const { annotationKeysFor, labelFits } = await import('../public/core/annotations.js');
  assert.ok(annotationKeysFor('Namespace').includes('openshift.io/display-name'));
  for (const key of annotationKeysFor('Namespace')) assert.ok(!/nginx|haproxy|cert-manager|prometheus|service-account/.test(key), key);
  assert.ok(annotationKeysFor('Route').some((k) => k.startsWith('haproxy.')));
  assert.ok(!annotationKeysFor('Deployment').includes('openshift.io/display-name'));
  assert.ok(labelFits('pod-security.kubernetes.io/enforce', 'Namespace') && !labelFits('pod-security.kubernetes.io/enforce', 'Service'));

  const k8s = createK8s(YAML);
  const text = k8s.addDocument(k8s.template('Namespace', { name: 'shop' }), 'Service', { name: 'web' });
  assert.ok(!k8s.shared(text).labels.some((l) => l.key.startsWith('pod-security')));
  assert.throws(() => k8s.addLabelAll(text, 'pod-security.kubernetes.io/enforce', 'restricted'));

  const typed = (kind) => `kind: ${kind}\nmetadata:\n  annotations:\n    `;
  const keys = (kind) => completeK8s(typed(kind), typed(kind).length).items.map((i) => i.label);
  assert.ok(keys('Namespace').includes('openshift.io/display-name'));
  assert.ok(!keys('Namespace').some((k) => k.startsWith('nginx.')));
  const labels = 'kind: Service\nmetadata:\n  labels:\n    pod';
  assert.deepEqual(completeK8s(labels, labels.length).items, []);
});

test('showing only some documents keeps the others intact when edited', async () => {
  const { splitDocuments, makeView, mergeView } = await import('../public/core/docview.js');
  const k8s = createK8s(YAML);
  const full = `# top\n${k8s.addDocument(k8s.addDocument(k8s.template('Deployment', { name: 'a' }), 'Service', { name: 'b' }), 'ConfigMap', { name: 'c' })}`;
  assert.equal(splitDocuments(full).length, k8s.parse(full).docs.length);
  assert.equal(splitDocuments('---\nkind: A\n---\n---\nkind: B\n').length, 2);

  const view = makeView(full, [0, 2]);
  assert.deepEqual(k8s.parse(view.text).docs.map((d) => d.name), ['a', 'c']);
  assert.doesNotMatch(view.text, /kind: Service/);
  // line numbers translate both ways
  const line = view.text.split('\n').indexOf('kind: ConfigMap') + 1;
  assert.equal(full.split('\n')[view.toFull(line) - 1], 'kind: ConfigMap');
  assert.equal(view.toView(view.toFull(line)), line);
  assert.equal(view.toView(full.split('\n').indexOf('kind: Service') + 1), null);

  const unchanged = mergeView(full, [0, 2], view.text);
  assert.equal(unchanged.text, full);
  assert.deepEqual(unchanged.visible, [0, 2]);

  const edited = mergeView(full, [0, 2], view.text.replace('LOG_LEVEL: info', 'LOG_LEVEL: debug'));
  assert.equal(edited.text, full.replace('LOG_LEVEL: info', 'LOG_LEVEL: debug'));
  const added = mergeView(full, [0], `${makeView(full, [0]).text}---\napiVersion: v1\nkind: Namespace\nmetadata:\n  name: n\n`);
  assert.deepEqual(k8s.parse(added.text).docs.map((d) => d.kind), ['Deployment', 'Namespace', 'Service', 'ConfigMap']);
  assert.deepEqual(added.visible, [0, 1]);
  const removed = mergeView(full, [0, 2], makeView(full, [0]).text);
  assert.deepEqual(k8s.parse(removed.text).docs.map((d) => d.kind), ['Deployment', 'Service']);
});
