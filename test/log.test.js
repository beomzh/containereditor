import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFileSink, fileSettings, parseSize, DEFAULT_MAX_BYTES } from '../server/log.js';

const folder = () => mkdtemp(join(tmpdir(), 'log-'));

test('sizes and settings are read from the environment', () => {
  assert.deepEqual(['10m', '512K', '2048', '1gb', '1MiB'].map(parseSize), [10485760, 524288, 2048, 1073741824, 1048576]);
  assert.deepEqual(['', '10', 'ten', '-1m', '1t'].map(parseSize), [null, null, null, null, null]);
  assert.equal(fileSettings({}), null);
  const bad = fileSettings({ CONTAINEREDITOR_LOG_FILE: 'a.log', CONTAINEREDITOR_LOG_MAX_SIZE: 'big', CONTAINEREDITOR_LOG_MAX_FILES: '9999' });
  assert.deepEqual([bad.maxBytes, bad.keep, bad.problems], [DEFAULT_MAX_BYTES, 5, ['CONTAINEREDITOR_LOG_MAX_SIZE', 'CONTAINEREDITOR_LOG_MAX_FILES']]);
});

test('the file is rotated by size and old files are limited', async () => {
  const dir = await folder();
  const path = join(dir, 'sub', 'editor.log');
  const write = createFileSink({ path, maxBytes: 1024, keep: 2 });
  for (let i = 0; i < 40; i++) write(`${String(i).padStart(3, '0')} ${'x'.repeat(195)}`); // 200 bytes a line
  assert.deepEqual((await readdir(join(dir, 'sub'))).sort(), ['editor.log', 'editor.log.1', 'editor.log.2']);
  for (const name of ['editor.log', 'editor.log.1', 'editor.log.2']) assert.ok((await stat(join(dir, 'sub', name))).size <= 1024);
  assert.match(await readFile(path, 'utf8'), /\n039 x+\n$/);
  if (process.platform !== 'win32') assert.equal((await stat(path)).mode & 0o777, 0o600);
});

test('an existing file counts towards the limit, and keep 0 keeps no old files', async () => {
  const dir = await folder();
  const path = join(dir, 'editor.log');
  await writeFile(path, 'o'.repeat(2000));
  createFileSink({ path, maxBytes: 1024, keep: 0 })('new');
  assert.equal(await readFile(path, 'utf8'), 'new\n');
  assert.deepEqual(await readdir(dir), ['editor.log']);
});

test('a file that cannot be written is reported once and never throws', async () => {
  const dir = await folder();
  const said = [];
  const write = createFileSink({ path: dir, report: (s) => said.push(s) }); // a folder
  write('a');
  write('b');
  assert.equal(said.length, 1);
  assert.match(said[0], /cannot write the log file/);
});

test('log lines reach the file, one event per line', async () => {
  const path = join(await folder(), 'editor.log');
  const script = "import { logger } from './server/log.js'; logger('TEST')('warn', 'first\\nforged line'); logger('TEST')('info', 'quiet');";
  execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, CONTAINEREDITOR_LOG_FILE: path, CONTAINEREDITOR_DEBUG: '' }, stdio: 'pipe' });
  const lines = (await readFile(path, 'utf8')).trimEnd().split('\n');
  assert.equal(lines.length, 1);
  assert.match(lines[0], /\[TEST\] warn first forged line$/);
});
