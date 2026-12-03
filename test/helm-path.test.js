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
