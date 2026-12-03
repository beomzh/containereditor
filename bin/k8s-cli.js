// `containereditor k8s <new|validate|check|set> ...`

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { resolve, dirname, basename } from 'node:path';
import * as YAML from 'yaml';
import { createK8s, KINDS } from '../public/core/k8s.js';
import { createHelm } from '../public/core/helm.js';
import { createTar } from '../public/core/tar.js';
import { simulate } from '../public/core/simulator.js';
import { LocalizedError } from '../public/core/i18n.js';

const k8s = createK8s(YAML);
const helm = createHelm(YAML);

/** What the manifest checks need to know about the image built from a Dockerfile. */
export function imageInfo(dockerfile) {
  const sim = simulate(dockerfile);
  const final = sim.stages[sim.targetIndex];
  if (!final) return null;
  const argv = (c) => (!c ? null : c.form === 'exec' ? c.value : ['/bin/sh', '-c', c.value]);
  return {
    expose: [...final.state.expose], user: final.state.user,
    entrypoint: argv(final.state.entrypoint), cmd: argv(final.state.cmd), known: final.baseKnown,
  };
}

/** "spec.template.spec.containers.0.image" or with quoted keys: metadata.labels."app.kubernetes.io/name" */
export function parsePath(text) {
  const parts = [...text.matchAll(/"([^"]*)"|([^."]+)/g)].map((m) => m[1] ?? (/^\d+$/.test(m[2]) ? Number(m[2]) : m[2]));
  if (!parts.length) throw new LocalizedError('cli.missingArg', { what: 'path' });
  return parts;
}

export async function k8sCommand(args, { values, t, out, err, raw, cwd, load, writeNew, writeBack, checkImage, need }) {
  const [action, ...rest] = args;

  if (action === 'new') {
    const kind = KINDS.find((k) => k.toLowerCase() === need(rest[0], KINDS.join(', ')).toLowerCase());
    if (!kind) throw new LocalizedError('cli.missingArg', { what: KINDS.join(', ') });
    const text = k8s.template(kind, values.name ? { name: values.name } : {});
    if (values.stdout) raw(text);
    else await writeNew(values.out ?? 'k8s.yaml', text);
    return 0;
  }

  if (action === 'validate') {
    const file = await load(rest[0] ?? 'k8s.yaml');
    const image = values.dockerfile ? imageInfo(await readFile(resolve(cwd, values.dockerfile), 'utf8')) : null;
    const diagnostics = k8s.validate(file.text, { lang: values.lang, image });
    const count = (s) => diagnostics.filter((d) => d.severity === s).length;
    if (values.json) out(JSON.stringify({ file: file.name, diagnostics }, null, 2));
    else {
      for (const d of diagnostics) out(`${file.name}:${d.line}: ${t(`ui.${d.severity}`)}: ${d.message}`);
      out(t('cli.summary', { path: file.name, e: count('error'), w: count('warning'), i: count('info') }));
    }
    return count('error') || (values.strict && count('warning')) ? 1 : 0;
  }

  if (action === 'check') {
    const file = await load(rest[0] ?? 'k8s.yaml');
    const refs = [...new Set(k8s.images(file.text).map((i) => i.ref))];
    if (!refs.length) { out(t('ui.nothingToCheck')); return 0; }
    let failed = false;
    for (const ref of refs) {
      const result = await checkImage(ref, values.platform?.split(',')[0] ?? 'linux/amd64');
      if (result.status === 'exists' && !result.platformMissing) out(`✓ ${t('ui.exists', { ref })}`);
      else if (result.status === 'blocked') out(`? ${ref}: ${t(result.key, result.params)}`);
      else {
        failed = true;
        err(`✗ ${ref}: ${result.platformMissing ? t('diag.platformMissing', { ref, platform: values.platform ?? 'linux/amd64' }) : t(result.key, result.params)}`);
      }
    }
    return failed ? 1 : 0;
  }

  if (action === 'helm') {
    const file = await load(rest[0] ?? 'k8s.yaml');
    const options = {
      name: values['chart-name'] ?? '', version: values['chart-version'] ?? '0.1.0',
      appVersion: values['app-version'] ?? '', description: values.description ?? '', tagFromChart: Boolean(values['tag-from-app-version']),
    };
    const first = helm.build(file.text, options);
    const mode = values.values ?? 'recommended';
    if (!['recommended', 'all', 'none'].includes(mode)) throw new LocalizedError('cli.missingArg', { what: '--values recommended|all|none' });
    // --param KIND/NAME:PATH adds a plain value, for example Deployment/web:spec.template.spec.containers.0.env.0.value
    const wanted = new Set(mode === 'all' ? first.candidates.map((c) => c.id) : mode === 'none' ? [] : first.candidates.filter((c) => c.recommended).map((c) => c.id));
    for (const spec of values.param ?? []) {
      const at = spec.indexOf(':');
      const [kind, name] = (at < 0 ? spec : spec.slice(0, at)).split('/');
      const path = at < 0 ? [] : parsePath(spec.slice(at + 1)).join('/');
      const found = first.candidates.find((c) => c.kind === kind && c.name === name && (c.id.endsWith(`:${path}`) || c.label === spec.slice(at + 1)));
      if (!found) throw new LocalizedError('cli.missingArg', { what: `--param KIND/NAME:PATH (${spec.slice(0, 80)})` });
      wanted.add(found.id);
    }
    if (values.list) {
      for (const c of first.candidates) out(`${wanted.has(c.id) || c.locked ? '[x]' : '[ ]'} ${c.kind}/${c.name}:${c.id.startsWith('p:') ? c.id.split(':').slice(2).join(':').replaceAll('/', '.') : c.label}  ${String(c.value).slice(0, 50)}`);
      return 0;
    }
    const chart = helm.build(file.text, { ...options, choose: wanted });
    const target = values.out ?? chart.chart.name;
    if (/\.(tgz|tar\.gz)$/i.test(target)) {
      const archive = gzipSync(createTar(chart.files.map((f) => ({ ...f, path: `${chart.chart.name}/${f.path}` }))));
      const path = resolve(cwd, target);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, archive, { flag: values.force ? 'w' : 'wx' }).catch((e) => {
        if (e.code === 'EEXIST') throw new LocalizedError('cli.exists', { path: target });
        throw e;
      });
    } else {
      const folder = resolve(cwd, target);
      // Never write into a folder that already has something in it, unless told to.
      if (!values.force && (await readdir(folder).catch(() => [])).length) throw new LocalizedError('cli.exists', { path: target });
      for (const f of chart.files) {
        const path = resolve(folder, f.path);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, f.content);
      }
    }
    out(t('cli.written', { path: target }));
    for (const w of chart.warnings) err(`! ${t(w.key, w.params)}`);
    out(t('k8s.ui.helm.install', { file: basename(target) }));
    return 0;
  }

  if (action === 'set') {
    const file = await load(need(rest[0], 'file'));
    const path = parsePath(need(rest[1], 'path'));
    const given = need(rest[2], 'value');
    // Plain YAML scalars keep their type: 3 is a number, true a boolean, "3" a string.
    let value = given;
    if (/^(true|false|-?\d+)$/.test(given)) value = YAML.parse(given);
    else if (/^".*"$/.test(given)) value = given.slice(1, -1);
    const result = k8s.setValue(file.text, Number(values.doc ?? 0), path, value);
    if (values.stdout) raw(result);
    else await writeBack(file, result);
    return 0;
  }

  throw new LocalizedError('cli.unknownCommand', { value: `k8s ${action ?? ''}` });
}
