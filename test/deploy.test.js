import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as YAML from 'yaml';
import { createK8s } from '../public/core/k8s.js';

const k8s = createK8s(YAML);
const folder = new URL('../deploy/kubernetes/', import.meta.url);
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;

test('the shipped Kubernetes manifests pass the editor checks and name this version', () => {
  const files = readdirSync(folder).filter((f) => f.endsWith('.yaml'));
  assert.deepEqual(files.sort(), ['ingress.yaml', 'nodeport.yaml', 'port-forward.yaml']);
  for (const file of files) {
    const text = readFileSync(new URL(file, folder), 'utf8');
    const problems = k8s.validate(text).filter((d) => d.severity === 'error');
    assert.deepEqual(problems, [], file);
    assert.ok(text.includes(`containereditor:v${version} `), `${file} should use v${version}`);
  }
});

test('the Docker and Podman compose files describe the same service', () => {
  const read = (name) => YAML.parse(readFileSync(new URL(`../deploy/compose/${name}`, import.meta.url), 'utf8'));
  const docker = read('docker-compose.yaml').services.containereditor;
  const podman = read('podman-compose.yaml').services.containereditor;
  assert.deepEqual(podman.environment, docker.environment);
  assert.deepEqual(podman.ports, docker.ports);
  assert.equal(podman.command, docker.command);
  assert.equal(docker.command, 'serve');
  assert.equal(docker.environment.CONTAINEREDITOR_SERVE_ARGS, '${EDITOR_SERVE_ARGS:---allow-any-ip}');
  // Open to other computers unless told otherwise, and then never without a password.
  assert.ok(docker.ports[0].startsWith('${EDITOR_BIND:-0.0.0.0}:'));
  assert.equal(docker.environment.CONTAINEREDITOR_PASSWORD, '${CONTAINEREDITOR_PASSWORD:-}', 'no default password');
  assert.ok(podman.volumes.includes('./config:/config:ro,Z'));
  assert.ok(podman.volumes.includes('${EDITOR_WORK_DIR:-./work}:/work:Z'));
  assert.ok(docker.volumes.includes('${EDITOR_WORK_DIR:-./work}:/work'));
  const file = YAML.parse(readFileSync(new URL('../deploy/compose/podman-compose.yaml', import.meta.url), 'utf8'));
  // No aardvark-dns: it clashes with a DNS server on the host.
  assert.deepEqual(file.networks.default, { external: true, name: 'podman' });
});

test('the Helm chart names this version and ships no password', () => {
  const chart = YAML.parse(readFileSync(new URL('../deploy/helm/containereditor/Chart.yaml', import.meta.url), 'utf8'));
  assert.equal(chart.version, version);
  assert.equal(chart.appVersion, version);
  const values = YAML.parse(readFileSync(new URL('../deploy/helm/containereditor/values.yaml', import.meta.url), 'utf8'));
  assert.equal(values.auth.password, '', 'a password is made at install time, never shipped');
  assert.equal(values.expose.mode, 'clusterIP', 'nothing is opened unless asked');
  assert.equal(values.features.registryAdmin, false);
  assert.equal(values.features.files, false);
});
