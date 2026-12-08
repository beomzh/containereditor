// Runs "helm lint" and "helm template" on the files of a chart (serve --allow-helm). The files go to a
// folder of their own that is removed afterwards; Helm gets no cluster, no shell and a small environment.

import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isChartPath } from '../public/core/helm-path.js';
import { LocalizedError } from '../public/core/i18n.js';
import { logger } from './log.js';

const log = logger('HELM');
export const MAX_FILES = 200;
export const MAX_BYTES = 1024 * 1024;
const MAX_OUTPUT = 512 * 1024;
const TIMEOUT_MS = 20_000;
const NAME = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

// Helm follows the references of a values schema, to files of this server and to any address.
// Only references inside the same file, and the standard meta schemas, are let through.
const META_SCHEMA = /^https?:\/\/json-schema\.org\/(draft-0[467]\/schema|draft\/(2019-09|2020-12)\/schema)#?$/;
function checkSchema(file) {
  const refuse = () => { throw new LocalizedError('helm.run.schemaRef', { path: file.path }); };
  let schema;
  try {
    schema = JSON.parse(file.content);
  } catch {
    throw new LocalizedError('helm.run.schemaJson', { path: file.path });
  }
  const stack = [schema];
  while (stack.length) {
    const node = stack.pop();
    if (node === null || typeof node !== 'object') continue;
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string') {
        if (['$ref', '$dynamicRef', '$recursiveRef'].includes(key) && !value.startsWith('#')) refuse();
        if (key === '$schema' && !META_SCHEMA.test(value)) refuse();
      } else stack.push(value);
    }
  }
}

/** @returns the files checked, or throws a LocalizedError saying what is wrong */
export function checkFiles(files) {
  if (!Array.isArray(files) || !files.length || files.length > MAX_FILES) throw new LocalizedError('helm.run.files', { max: MAX_FILES });
  let total = 0;
  const seen = new Set();
  for (const file of files) {
    if (typeof file?.path !== 'string' || typeof file.content !== 'string' || !isChartPath(file.path) || seen.has(file.path)) {
      throw new LocalizedError('helm.run.badPath', { path: String(file?.path ?? '').slice(0, 80) });
    }
    seen.add(file.path);
    total += Buffer.byteLength(file.content);
    if (/(^|\/)values\.schema\.json$/i.test(file.path)) checkSchema(file);
  }
  // A file cannot also be the folder of another file.
  for (const path of seen) {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) if (seen.has(parts.slice(0, i).join('/'))) throw new LocalizedError('helm.run.badPath', { path: path.slice(0, 80) });
  }
  if (total > MAX_BYTES) throw new LocalizedError('helm.run.tooBig', { max: MAX_BYTES / 1024 });
  return files;
}

function run(args, cwd, env, timeout = TIMEOUT_MS) {
  return new Promise((done) => {
    let out = '';
    let err = '';
    let cut = false;
    const child = spawn('helm', args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    // SIGKILL: helm does not stop at once on SIGTERM.
    let late = false;
    const timer = setTimeout(() => { late = true; child.kill('SIGKILL'); }, timeout);
    const take = (which) => (chunk) => {
      if (out.length + err.length > MAX_OUTPUT) { cut = true; return; }
      if (which === 'out') out += chunk; else err += chunk;
    };
    child.stdout.on('data', take('out'));
    child.stderr.on('data', take('err'));
    child.on('error', (e) => { clearTimeout(timer); done({ code: -1, stdout: out, stderr: `cannot run helm: ${e.code ?? e.name}`, cut }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      done(late ? { code: -1, stdout: out, stderr: 'helm took too long and was stopped', cut } : { code, stdout: out, stderr: err, cut });
    });
  });
}

export async function detectHelm() {
  const result = await run(['version', '--short'], tmpdir(), { PATH: process.env.PATH ?? '' });
  return result.code === 0 ? result.stdout.trim() : null;
}

/** @param action 'lint' | 'template' */
export async function runHelm(files, action, { namespace = 'default', release = 'preview', timeout = TIMEOUT_MS } = {}) {
  checkFiles(files);
  if (!['lint', 'template'].includes(action)) throw new LocalizedError('helm.run.action');
  if (!NAME.test(namespace) || namespace.length > 63 || !NAME.test(release) || release.length > 53) throw new LocalizedError('helm.run.name');
  const base = await mkdtemp(join(tmpdir(), 'ce-helm-'));
  const chart = join(base, 'chart');
  try {
    for (const file of files) {
      const path = join(chart, file.path);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.content);
    }
    const env = {
      PATH: process.env.PATH ?? '', HOME: base, LANG: 'C',
      HELM_CACHE_HOME: join(base, 'cache'), HELM_CONFIG_HOME: join(base, 'config'), HELM_DATA_HOME: join(base, 'data'),
    };
    const args = action === 'lint' ? ['lint', chart] : ['template', release, chart, '--namespace', namespace, '--include-crds'];
    const started = Date.now();
    const result = await run(args, base, env, timeout);
    log('info', `${action}: files=${files.length} code=${result.code} ms=${Date.now() - started}`);
    return result;
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

/** Findings of Helm in the shape of the page: [{ severity, file, line, text }] */
export function readOutput(action, result) {
  const found = [];
  const lines = `${result.stderr}\n${result.stdout}`.split('\n');
  const locate = (text) => {
    const m = /\(([^()]*?templates\/[^():]+):(\d+)(?::\d+)?\)/.exec(text) ?? /(templates\/[^\s:()]+):(\d+)/.exec(text);
    if (m) return { file: m[1].slice(m[1].indexOf('templates/')), line: Number(m[2]) };
    // "templates/a.yaml: unable to parse YAML ..." names the file only
    const file = /(?:^|\s)(templates\/[^\s:()]+):/.exec(text)?.[1];
    return file ? { file } : {};
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (action === 'lint') {
      const m = /^\[(ERROR|WARNING|INFO)\]\s*(.*)$/.exec(line);
      if (m) found.push({ severity: m[1].toLowerCase() === 'warning' ? 'warning' : m[1].toLowerCase(), text: m[2].replace(/^[^:]*chart\//, ''), ...locate(m[2]), ...(/^Chart\.yaml\b/.test(m[2]) ? { file: 'Chart.yaml' } : {}), ...(/^values\.yaml\b/.test(m[2]) ? { file: 'values.yaml' } : {}) });
    } else if (/^Error:/.test(line)) {
      // The reason is on the lines that follow, up to the blank line.
      const more = [];
      while (i + 1 < lines.length && lines[i + 1].trim() && !/^Use --debug/.test(lines[i + 1].trim())) more.push(lines[++i].trim());
      const text = [line.replace(/^Error:\s*/, ''), ...more].join(' ');
      found.push({ severity: 'error', text, ...locate(text) });
    }
  }
  return found;
}
