import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as YAML from 'yaml';
import { createK8s } from '../public/core/k8s.js';

const k8s = createK8s(YAML);
const codes = (text, severity) => k8s.validate(text).filter((d) => !severity || d.severity === severity).map((d) => d.code);
const js = (text, index = -1) => YAML.parseAllDocuments(text).map((d) => d.toJS()).at(index);
const adderOf = (text, doc, type) => k8s.form(text, doc).groups.find((g) => g.add?.type === type).add;

const web = () => {
  let text = k8s.template('Deployment', { name: 'web' });
  text = k8s.setValue(text, 0, ['metadata', 'namespace'], 'shop');
  return text;
};

test('autoscaler, budget and network policy follow the workload in the file', () => {
  let text = web();
  for (const kind of ['HorizontalPodAutoscaler', 'PodDisruptionBudget', 'NetworkPolicy']) text = k8s.addDocument(text, kind);
  assert.equal(js(text, 1).spec.scaleTargetRef.name, 'web');
  for (const index of [1, 2, 3]) assert.equal(js(text, index).metadata.namespace, 'shop');
  assert.deepEqual(js(text, 2).spec.selector.matchLabels, { 'app.kubernetes.io/name': 'web' });
  assert.deepEqual(js(text, 3).spec.podSelector.matchLabels, { 'app.kubernetes.io/name': 'web' });
  assert.equal(js(text, 3).spec.ingress[0].ports[0].port, 8080);
  assert.deepEqual(codes(text, 'error'), []);
  assert.deepEqual(codes(text, 'warning'), []);
  assert.ok(codes(text, 'info').includes('scale-replicas'));
  assert.equal(js(k8s.renameObject(text, 0, 'shop-web'), 1).spec.scaleTargetRef.name, 'shop-web');
});

test('a workload that only has an app label is selected by that label', () => {
  const text = k8s.template('Deployment').replaceAll('app.kubernetes.io/name: app', 'app: web');
  const out = k8s.addDocument(text, 'PodDisruptionBudget');
  assert.deepEqual(js(out).spec.selector.matchLabels, { app: 'web' });
});

test('autoscaler checks', () => {
  const base = k8s.template('HorizontalPodAutoscaler');
  assert.ok(codes(base.replace('minReplicas: 2', 'minReplicas: 9'), 'error').includes('replica-range'));
  assert.ok(codes(base.replace('kind: Deployment', 'kind: DaemonSet'), 'error').includes('scale-target'));
  const noRequests = web().replace(/ {12}requests:\n {14}cpu: 100m\n {14}memory: 128Mi\n/, '').replace(/ {10}resources:\n {12}limits:\n {14}memory: 256Mi\n/, '');
  assert.ok(codes(k8s.addDocument(noRequests, 'HorizontalPodAutoscaler'), 'warning').includes('scale-request'));
});

test('autoscaler metrics are added once and can be removed', () => {
  let text = k8s.template('HorizontalPodAutoscaler');
  const add = adderOf(text, 0, 'metric');
  text = k8s.addItem(text, 0, add, { resource: 'memory', utilization: '80' });
  assert.deepEqual(js(text).spec.metrics.map((m) => m.resource.name), ['cpu', 'memory']);
  assert.throws(() => k8s.addItem(text, 0, add, { resource: 'cpu', utilization: '50' }), { key: 'k8s.err.duplicate' });
  text = k8s.removeAt(text, 0, ['spec', 'metrics', 0, 'resource', 'name']);
  assert.deepEqual(js(text).spec.metrics.map((m) => m.resource.name), ['memory']);
});

test('network rules: pods, namespace, address range, DNS', () => {
  let text = k8s.template('NetworkPolicy');
  const add = adderOf(text, 0, 'netRule');
  text = k8s.addItem(text, 0, add, { direction: 'ingress', peer: 'namespace', value: 'monitoring', port: '9090' });
  assert.deepEqual(js(text).spec.ingress[1].from, [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'monitoring' } } }]);
  text = k8s.addItem(text, 0, add, { direction: 'egress', peer: 'cidr', value: '10.0.0.0/24', port: '5432' });
  assert.deepEqual(js(text).spec.policyTypes, ['Ingress', 'Egress']);
  assert.match(text, /policyTypes: \["Ingress", "Egress"\]/);
  assert.ok(codes(text, 'warning').includes('egress-dns'));
  text = k8s.addItem(text, 0, add, { direction: 'egress', peer: 'dns' });
  assert.ok(!codes(text).includes('egress-dns'));
  assert.throws(() => k8s.addItem(text, 0, add, { direction: 'egress', peer: 'dns' }), { key: 'k8s.err.duplicate' });
  assert.throws(() => k8s.addItem(text, 0, add, { direction: 'ingress', peer: 'dns' }), { key: 'k8s.err.dnsDirection' });
  assert.throws(() => k8s.addItem(text, 0, add, { direction: 'ingress', peer: 'pods', value: 'front' }), { key: 'k8s.err.peerLabel' });
  assert.throws(() => k8s.addItem(text, 0, add, { direction: 'ingress', peer: 'cidr', value: 'office' }), { key: 'k8s.err.cidr' });
  // Removing the last incoming rule keeps the empty list: nothing may connect.
  text = k8s.removeAt(text, 0, ['spec', 'ingress', 1], true);
  text = k8s.removeAt(text, 0, ['spec', 'ingress', 0], true);
  assert.deepEqual(js(text).spec.ingress, []);
  assert.deepEqual(codes(text, 'error'), []);
});

test('disruption budget checks and values', () => {
  let text = k8s.addDocument(web(), 'PodDisruptionBudget');
  text = k8s.setValue(text, 1, ['spec', 'minAvailable'], '2');
  assert.equal(js(text).spec.minAvailable, 2);
  assert.ok(codes(text, 'warning').includes('budget-blocks'));
  text = k8s.setValue(text, 1, ['spec', 'minAvailable'], '50%');
  assert.deepEqual(codes(text, 'warning'), []);
  text = k8s.setValue(text, 1, ['spec', 'maxUnavailable'], '1');
  assert.ok(codes(text, 'error').includes('budget'));
  text = k8s.setValue(text, 1, ['spec', 'minAvailable'], '');
  assert.deepEqual(js(text).spec, { maxUnavailable: 1, selector: { matchLabels: { 'app.kubernetes.io/name': 'web' } } });
});

test('quota and limit range checks', () => {
  const quota = k8s.template('ResourceQuota');
  assert.ok(codes(quota.replace('4Gi', '4 GB'), 'error').includes('quantity'));
  const more = k8s.addItem(quota, 0, adderOf(quota, 0, 'keyValue') && k8s.form(quota, 0).groups.find((g) => g.id === 'spec').add, { key: 'services', value: '5' });
  assert.equal(js(more).spec.hard.services, '5');
  const limits = k8s.template('LimitRange');
  assert.ok(codes(limits.replace('memory: 1Gi', 'memory: 64Mi'), 'error').includes('limit-order'));
  assert.equal(js(k8s.setValue(limits, 0, ['spec', 'limits', 0, 'max', 'cpu'], '2')).spec.limits[0].max.cpu, '2');
});
