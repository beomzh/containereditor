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
