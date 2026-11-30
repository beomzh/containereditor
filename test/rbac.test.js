import test from 'node:test';
import assert from 'node:assert/strict';
import * as YAML from 'yaml';
import { createK8s } from '../public/core/k8s.js';
import { LocalizedError } from '../public/core/i18n.js';
import { RESOURCE_GROUPS, resourcesFor } from '../public/core/rbac.js';

const k8s = createK8s(YAML);
const codes = (text) => k8s.validate(text).filter((d) => d.severity !== 'info').map((d) => d.code);
const docs = (text) => YAML.parseAllDocuments(text).map((d) => d.toJS());
const throwsKey = (fn, key) => assert.throws(fn, (e) => e instanceof LocalizedError && e.key === key);
const C = ['spec', 'template', 'spec', 'containers', 0];
const adder = (text, id) => k8s.form(text, 0).groups.find((g) => g.id === id).add;

test('GPU: chosen in the form, counted in limits, requests kept equal', () => {
  let text = k8s.template('Deployment');
  text = k8s.setValue(text, 0, [...C, 'resources', 'gpuType'], 'nvidia.com/gpu');
  text = k8s.setValue(text, 0, [...C, 'resources', 'limits', 'nvidia.com/gpu'], 2);
  assert.equal(docs(text)[0].spec.template.spec.containers[0].resources.limits['nvidia.com/gpu'], 2);
  text = k8s.setValue(text, 0, [...C, 'resources', 'gpuType'], 'amd.com/gpu');
  const limits = docs(text)[0].spec.template.spec.containers[0].resources.limits;
  assert.deepEqual([limits['amd.com/gpu'], limits['nvidia.com/gpu']], [2, undefined]);
  assert.deepEqual(codes(text), []);
  assert.ok(!k8s.removeAt(text, 0, [...C, 'resources', 'gpuType']).includes('gpu'));
});

test('GPU: rules for extended resources', () => {
  const base = k8s.template('Deployment');
  const request = base.replace('cpu: 100m', 'cpu: 100m\n              nvidia.com/gpu: 1');
  assert.ok(codes(request).includes('extended-limit'));
  const half = k8s.setValue(base, 0, [...C, 'resources', 'limits', 'nvidia.com/gpu'], '500m');
  assert.ok(codes(half).includes('extended-integer'));
  const differs = k8s.setValue(request, 0, [...C, 'resources', 'limits', 'nvidia.com/gpu'], 2);
  assert.deepEqual(codes(differs), [], 'the request follows the limit when edited in the form');
});

test('DaemonSet: selector, replicas, tolerations and node selector', () => {
  let text = k8s.template('DaemonSet');
  assert.deepEqual(codes(text), []);
  assert.ok(codes(k8s.setValue(text, 0, ['spec', 'replicas'], 2)).includes('daemonset-replicas'));
  text = k8s.addItem(text, 0, adder(text, 'tolerations'), { key: 'nvidia.com/gpu', operator: 'Exists', effect: 'NoSchedule' });
  text = k8s.addItem(text, 0, adder(text, 'nodeSelector'), { key: 'accelerator', value: 'a100' });
  const pod = docs(text)[0].spec.template.spec;
  assert.deepEqual(pod.tolerations, [{ key: 'nvidia.com/gpu', operator: 'Exists', effect: 'NoSchedule' }]);
  assert.deepEqual(pod.nodeSelector, { accelerator: 'a100' });
  assert.deepEqual(codes(text), []);
  const removed = k8s.removeAt(text, 0, ['spec', 'template', 'spec', 'tolerations', 0, 'key']);
  assert.equal(docs(removed)[0].spec.template.spec.tolerations, undefined);
});

test('permissions for a ServiceAccount create a role and its binding', () => {
  const account = k8s.setValue(k8s.template('ServiceAccount', { name: 'bot' }), 0, ['metadata', 'namespace'], 'dev');
  const text = k8s.addItem(account, 0, adder(account, 'grant'), { scope: 'namespace', resources: ['pods', 'deployments'], verbs: ['get', 'list'] });
  const [, role, binding] = docs(text);
  assert.deepEqual(role.rules, [
    { apiGroups: [''], resources: ['pods'], verbs: ['get', 'list'] },
    { apiGroups: ['apps'], resources: ['deployments'], verbs: ['get', 'list'] },
  ]);
  assert.deepEqual([role.kind, role.metadata.namespace, binding.kind, binding.roleRef.name], ['Role', 'dev', 'RoleBinding', role.metadata.name]);
  assert.deepEqual(binding.subjects, [{ kind: 'ServiceAccount', name: 'bot', namespace: 'dev' }]);
  assert.deepEqual(codes(text), []);
  assert.equal(k8s.summary(text).links.filter((l) => l.from === 2 && l.to !== null).length, 2);

  const cluster = docs(k8s.addItem(account, 0, adder(account, 'grant'), { scope: 'cluster', resources: ['nodes'], verbs: ['get'] }));
  assert.deepEqual([cluster[1].kind, cluster[1].metadata.namespace, cluster[2].kind], ['ClusterRole', undefined, 'ClusterRoleBinding']);
  throwsKey(() => k8s.addItem(account, 0, adder(account, 'grant'), { scope: 'namespace', resources: ['nodes'], verbs: ['get'] }), 'k8s.err.clusterOnly');
  throwsKey(() => k8s.addItem(account, 0, adder(account, 'grant'), { resources: [], verbs: ['get'] }), 'k8s.err.required');

  // Renaming and moving keep the pieces connected.
  const renamed = docs(k8s.renameObject(text, 0, 'robot'));
  assert.equal(renamed[2].subjects[0].name, 'robot');
  const moved = docs(k8s.setNamespaceAll(text, 'prod'));
  assert.deepEqual([moved[1].metadata.namespace, moved[2].subjects[0].namespace], ['prod', 'prod']);
});

test('administrator, developer and viewer bind the built-in ClusterRoles', () => {
  const account = k8s.setValue(k8s.template('ServiceAccount', { name: 'bot' }), 0, ['metadata', 'namespace'], 'dev');
  for (const level of ['admin', 'edit', 'view']) {
    const text = k8s.addItem(account, 0, adder(account, 'grant'), { level, scope: 'namespace' });
    const [, binding, extra] = docs(text);
    assert.equal(extra, undefined, 'no new role');
    assert.deepEqual([binding.kind, binding.metadata.name, binding.metadata.namespace], ['RoleBinding', `bot-${level}`, 'dev']);
    assert.deepEqual(binding.roleRef, { apiGroup: 'rbac.authorization.k8s.io', kind: 'ClusterRole', name: level });
    assert.deepEqual(codes(text), []);
  }
  const wide = docs(k8s.addItem(account, 0, adder(account, 'grant'), { level: 'view', scope: 'cluster' }))[1];
  assert.deepEqual([wide.kind, wide.metadata.namespace, wide.subjects[0].namespace], ['ClusterRoleBinding', undefined, 'dev']);
  throwsKey(() => k8s.addItem(account, 0, adder(account, 'grant'), { level: 'root' }), 'k8s.err.required');
});

test('a new binding does not copy its own name into who and which role', () => {
  for (const kind of ['RoleBinding', 'ClusterRoleBinding']) {
    const alone = docs(k8s.template(kind, { name: 'my-binding' }))[0];
    assert.equal(alone.metadata.name, 'my-binding');
    assert.notEqual(alone.subjects[0].name, 'my-binding');
    assert.notEqual(alone.roleRef.name, 'my-binding');
  }
  let file = k8s.setValue(k8s.template('ServiceAccount', { name: 'bot' }), 0, ['metadata', 'namespace'], 'dev');
  file = k8s.addDocument(file, 'ClusterRole', { name: 'reader' });
  const [, , binding] = docs(k8s.addDocument(file, 'ClusterRoleBinding', { name: 'my-binding' }));
  assert.deepEqual(binding.subjects[0], { kind: 'ServiceAccount', name: 'bot', namespace: 'dev' });
  assert.deepEqual([binding.roleRef.kind, binding.roleRef.name, binding.metadata.namespace], ['ClusterRole', 'reader', undefined]);
  const namespaced = docs(k8s.addDocument(file, 'RoleBinding', { name: 'my-binding' }))[2];
  assert.deepEqual([namespaced.metadata.namespace, namespaced.roleRef.name], ['dev', 'reader']);
});

test('every resource offered belongs to exactly one group', () => {
  const grouped = RESOURCE_GROUPS.flatMap(([, resources]) => resources);
  assert.deepEqual([...grouped].sort(), [...resourcesFor('ClusterRole')].sort());
});

test('permissions that are already there are not added again', () => {
  let role = k8s.template('Role'); // pods, pods/log: get list watch
  const add = (resources, verbs) => k8s.addItem(role, 0, { type: 'permission', path: ['rules'] }, { resources, verbs });
  throwsKey(() => add(['pods'], ['get', 'list']), 'k8s.err.alreadyGranted');
  role = add(['pods', 'services'], ['get', 'list', 'watch']);
  assert.deepEqual(docs(role)[0].rules, [{ apiGroups: [''], resources: ['pods', 'pods/log', 'services'], verbs: ['get', 'list', 'watch'] }]);
  role = add(['pods', 'pods/log', 'services'], ['get', 'delete']);
  assert.deepEqual(docs(role)[0].rules, [{ apiGroups: [''], resources: ['pods', 'pods/log', 'services'], verbs: ['get', 'list', 'watch', 'delete'] }]);
  assert.deepEqual(codes(role), []);
  const repeated = `${role.trimEnd()}\n  - apiGroups: [""]\n    resources: [pods]\n    verbs: [get]\n`;
  assert.ok(codes(repeated).includes('rbac-duplicate'), repeated);
});

test('granting the same account again does not pile up objects', () => {
  const account = k8s.setValue(k8s.template('ServiceAccount', { name: 'bot' }), 0, ['metadata', 'namespace'], 'dev');
  const grant = (text, values) => k8s.addItem(text, 0, adder(account, 'grant'), { scope: 'namespace', ...values });
  const first = grant(account, { resources: ['pods'], verbs: ['get'] });
  throwsKey(() => grant(first, { resources: ['pods'], verbs: ['get'] }), 'k8s.err.alreadyGranted');
  const more = grant(first, { resources: ['pods', 'services'], verbs: ['get'] });
  assert.equal(docs(more).length, 3);
  assert.deepEqual(docs(more)[1].rules, [{ apiGroups: [''], resources: ['pods', 'services'], verbs: ['get'] }]);
  const viewer = grant(account, { level: 'view' });
  throwsKey(() => grant(viewer, { level: 'view' }), 'k8s.err.alreadyGranted');
  assert.equal(docs(grant(viewer, { level: 'edit' })).length, 3);
  const twice = `${viewer.trimEnd()}\n---\n${viewer.slice(viewer.indexOf('apiVersion: rbac')).replace('name: bot-view', 'name: again')}`;
  assert.ok(codes(twice).includes('rbac-duplicate'));
});

test('role editing keeps apiGroups in step with the ticked resources', () => {
  let text = k8s.template('Role');
  text = k8s.setValue(text, 0, ['rules', 0, 'resources'], ['pods', 'deployments']);
  assert.deepEqual(docs(text)[0].rules[0].apiGroups, ['', 'apps']);
  text = k8s.setValue(text, 0, ['rules', 0, 'verbs'], ['get']);
  assert.deepEqual(docs(text)[0].rules[0].verbs, ['get']);
  text = k8s.addItem(text, 0, adder(text, 'permissions'), { resources: ['cronjobs'], verbs: ['create'] });
  assert.equal(docs(text)[0].rules.length, 2);
  text = k8s.removeAt(text, 0, ['rules', 0, 'verbs']);
  assert.deepEqual(docs(text)[0].rules.map((r) => r.resources), [['cronjobs']]);
});

test('RBAC checks', () => {
  const role = k8s.template('Role');
  assert.ok(codes(role.replace('apiGroups: [""]', 'apiGroups: ["apps"]')).includes('rbac-group'));
  assert.ok(codes(role.replace('"watch"', '"*"')).includes('rbac-wildcard'));
  assert.ok(codes(role.replace('"watch"', '"wacth"')).includes('rbac-verb'));
  assert.ok(codes(role.replace('"pods", "pods/log"', '"nodes"')).includes('rbac-cluster-resource'));
  const binding = k8s.template('ClusterRoleBinding');
  assert.ok(codes(binding.replace('    namespace: default\n', '')).includes('rbac-binding'));
  assert.ok(codes(binding.replace('kind: ClusterRole\n  name: view', 'kind: Role\n  name: view')).includes('rbac-binding'));
  assert.ok(codes(binding.replace('  name: app\n', '  name: app\n').replace(/name: view\n$/, 'name: cluster-admin\n')).includes('rbac-admin'));

  const user = k8s.setValue(binding, 0, ['subjects', 0, 'kind'], 'User');
  assert.deepEqual(docs(user)[0].subjects[0], { kind: 'User', name: 'my-account', apiGroup: 'rbac.authorization.k8s.io' });
  assert.deepEqual(docs(k8s.setValue(user, 0, ['subjects', 0, 'kind'], 'ServiceAccount'))[0].subjects[0], { kind: 'ServiceAccount', name: 'my-account', namespace: 'default' });
});
