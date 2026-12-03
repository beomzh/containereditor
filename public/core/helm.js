// Turns Kubernetes YAML into a Helm chart. The chart renders to the same objects as the YAML,
// with the values people usually change (images, replicas, resources, hosts, sizes, Secret data)
// moved to values.yaml. Secret values are never copied: values.yaml has empty places for them.

import { LocalizedError } from './i18n.js';

const POD_PATHS = {
  Deployment: ['spec', 'template', 'spec'],
  StatefulSet: ['spec', 'template', 'spec'],
  DaemonSet: ['spec', 'template', 'spec'],
  ReplicaSet: ['spec', 'template', 'spec'],
  Job: ['spec', 'template', 'spec'],
  CronJob: ['spec', 'jobTemplate', 'spec', 'template', 'spec'],
  Pod: ['spec'],
};
const WITH_REPLICAS = ['Deployment', 'StatefulSet', 'ReplicaSet'];
const BINDINGS = ['RoleBinding', 'ClusterRoleBinding'];
const CHART_NAME = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v : null);

/** "my-app" -> "myApp": a key that can be written after a dot in a template. */
function camel(name) {
  const joined = String(name).split(/[^A-Za-z0-9]+/).filter(Boolean)
    .map((part, i) => (i === 0 ? part[0].toLowerCase() + part.slice(1) : part[0].toUpperCase() + part.slice(1))).join('');
  return /^[0-9]/.test(joined) ? `n${joined}` : joined || 'item';
}

/** `.Values.a.b`, or `(index .Values "a" "b.c")` when a part is not a plain identifier. */
function access(...parts) {
  if (parts.every((p) => IDENTIFIER.test(p))) return `.Values.${parts.join('.')}`;
  return `(index .Values ${parts.map((p) => JSON.stringify(p)).join(' ')})`;
}

function splitImage(ref) {
  if (ref.includes('@')) return { repository: ref, tag: '' };
  const colon = ref.lastIndexOf(':');
  return colon > ref.lastIndexOf('/') ? { repository: ref.slice(0, colon), tag: ref.slice(colon + 1) } : { repository: ref, tag: '' };
}

const escapeBraces = (source) => source.replaceAll('{{', '{{ "{{" }}');

export function createHelm(YAML) {
  /**
   * @param input  the YAML text, one or several documents
   * @param options { name, version, description, appVersion } for Chart.yaml; `tagFromChart` lets the image tag
   *                follow appVersion (values.yaml then has an empty tag); and `choose`: the ids of the candidates to move to
   *                values.yaml (null: the recommended ones)
   * @returns { chart, files: [{ path, content }], values, warnings: [{ key, params }], candidates }
   *          candidates: every value that could go to values.yaml, with `on` telling whether it does
   */
  function build(input, { name = '', version = '0.1.0', choose = null, description = '', appVersion: appVersionOption = '', tagFromChart = false } = {}) {
    const documents = YAML.parseAllDocuments(String(input ?? ''), { uniqueKeys: false, merge: true, logLevel: 'error' })
      .filter((doc) => doc.contents !== null);
    for (const doc of documents) {
      if (doc.errors.length) throw new LocalizedError('k8s.err.helmSyntax', { detail: doc.errors[0].message.split('\n')[0].slice(0, 120) });
    }
    const objects = documents.map((doc) => ({ doc, js: doc.toJS({ maxAliasCount: 100 }) })).filter(({ js }) => isMap(js) && text(js.kind));
    if (!objects.length) throw new LocalizedError('k8s.err.helmEmpty');

    const warnings = [];
    const namespaces = new Set();
    for (const { js } of objects) {
      if (text(js.metadata?.namespace)) namespaces.add(js.metadata.namespace);
      if (js.kind === 'Namespace' && text(js.metadata?.name)) namespaces.add(js.metadata.name);
    }

    const values = {};
    const candidates = [];
    // A candidate is something that could be a value; the answer is whether it becomes one.
    const offer = (id, info, { recommended = true, locked = false } = {}) => {
      const on = locked || (choose ? choose.has(id) : recommended);
      candidates.push({ id, recommended, locked, on, ...info });
      return on;
    };
    const used = new Set();
    const owners = new Map(); // values key -> the object it comes from
    const keyFor = (object, byName) => {
      const base = camel(object.js.metadata?.name ?? object.js.kind) + (byName ? '' : object.js.kind);
      let key = base;
      for (let n = 2; used.has(key); n++) key = `${base}${n}`;
      used.add(key);
      owners.set(key, object.js);
      return key;
    };

    const files = [];
    const filenames = new Set();
    const secretNames = [];
    const omitted = [];
    // The version of the application: given, or the tag of the first image. It belongs to Chart.yaml.
    let derived = '';
    for (const { js } of objects) {
      const path = POD_PATHS[js.kind];
      const first = path && (path.reduce((node, part) => node?.[part], js)?.containers ?? []).find((c) => isMap(c) && text(c.image));
      if (first) { derived = splitImage(first.image).tag; break; }
    }
    const appVersion = String(appVersionOption || derived || '1.0.0');

    for (const [di, object] of objects.entries()) {
      const { doc, js } = object;
      const kind = js.kind;
      const objectName = text(js.metadata?.name) ?? 'unnamed';
      if (kind === 'Namespace') {
        omitted.push(objectName);
        continue;
      }
      const replacements = []; // { token, expression, block }
      const replace = (path, expression, { block = false } = {}) => {
        const token = `__HELM_${replacements.length}__`;
        replacements.push({ token, expression, block });
        // A new node: a quoted original would keep its quotes around the token.
        doc.setIn(path, doc.createNode(token));
      };

      // Helm puts objects into the namespace of the release.
      if (js.metadata && 'namespace' in js.metadata) doc.deleteIn(['metadata', 'namespace']);

      const info = (label, value) => ({ kind, name: objectName, label, value });
      const taken = []; // paths of the recommended values: not offered a second time as plain fields
      const take = (path) => taken.push(path.join('/'));
      let keyMemo = null;
      const objectKey = (byName) => { keyMemo ??= keyFor(object, byName); return keyMemo; };

      const podPath = POD_PATHS[kind];
      if (podPath) {
        const key = objectKey(true);
        const mine = {};
        if (WITH_REPLICAS.includes(kind) && Number.isInteger(js.spec?.replicas)) {
          take(['spec', 'replicas']);
          if (offer(`r:${di}:replicas`, info('replicas', js.spec.replicas))) {
            mine.replicas = js.spec.replicas;
            replace(['spec', 'replicas'], `{{ ${access(key, 'replicas')} }}`);
          }
        }
        const pod = podPath.reduce((node, part) => node?.[part], js);
        for (const list of ['containers', 'initContainers']) {
          const group = {};
          const names = new Set();
          (Array.isArray(pod?.[list]) ? pod[list] : []).forEach((container, index) => {
            if (!isMap(container) || !text(container.image)) return;
            let cKey = camel(container.name ?? `container${index}`);
            for (let n = 2; names.has(cKey); n++) cKey = `${camel(container.name ?? 'container')}${n}`;
            names.add(cKey);
            const where = [...podPath, list, index];
            const image = splitImage(container.image);
            const entry = {};
            const repo = access(key, list, cKey, 'image', 'repository');
            const tag = access(key, list, cKey, 'image', 'tag');
            take([...where, 'image']);
            if (offer(`r:${di}:${list}.${cKey}.image`, info(`${list}[${container.name ?? index}].image`, container.image))) {
              // The tag of the application may live in Chart.yaml (appVersion) instead of values.yaml.
              const fromChart = tagFromChart && image.tag !== '' && image.tag === appVersion;
              entry.image = fromChart ? { repository: image.repository, tag: '' } : image;
              replace([...where, 'image'], `"{{ ${repo} }}{{ with ${fromChart ? `(${tag} | default .Chart.AppVersion)` : tag} }}:{{ . }}{{ end }}"`);
            }
            if (isMap(container.resources) && Object.keys(container.resources).length) {
              take([...where, 'resources']);
              if (offer(`r:${di}:${list}.${cKey}.resources`, info(`${list}[${container.name ?? index}].resources`, JSON.stringify(container.resources)))) {
                entry.resources = container.resources;
                replace([...where, 'resources'], `{{- toYaml ${access(key, list, cKey, 'resources')} | nindent __COLUMN__ }}`, { block: true });
              }
            }
            if (Object.keys(entry).length) group[cKey] = entry;
          });
          if (Object.keys(group).length) mine[list] = group;
        }
        if (Object.keys(mine).length) values[key] = mine;
      } else if (kind === 'Service' && text(js.spec?.type)) {
        take(['spec', 'type']);
        if (offer(`r:${di}:type`, info('spec.type', js.spec.type))) {
          const key = objectKey(false);
          values[key] = { type: js.spec.type };
          replace(['spec', 'type'], `{{ ${access(key, 'type')} | quote }}`);
        }
      } else if (kind === 'Ingress' && isMap(js.spec)) {
        const hosts = [];
        for (const rule of js.spec.rules ?? []) if (text(rule?.host) && !hosts.includes(rule.host)) hosts.push(rule.host);
        (js.spec.rules ?? []).forEach((rule, i) => { if (text(rule?.host)) take(['spec', 'rules', i, 'host']); });
        (js.spec.tls ?? []).forEach((tls, i) => (tls?.hosts ?? []).forEach((host, j) => take(['spec', 'tls', i, 'hosts', j])));
        if (text(js.spec.ingressClassName)) take(['spec', 'ingressClassName']);
        const key = objectKey(false);
        const mine = {};
        if (hosts.length && offer(`r:${di}:hosts`, info('hosts', hosts.join(', ')))) {
          (js.spec.rules ?? []).forEach((rule, i) => {
            if (text(rule?.host)) replace(['spec', 'rules', i, 'host'], `{{ index ${access(key, 'hosts')} ${hosts.indexOf(rule.host)} | quote }}`);
          });
          (js.spec.tls ?? []).forEach((tls, i) => (tls?.hosts ?? []).forEach((host, j) => {
            if (hosts.includes(host)) replace(['spec', 'tls', i, 'hosts', j], `{{ index ${access(key, 'hosts')} ${hosts.indexOf(host)} | quote }}`);
          }));
          mine.hosts = hosts;
        }
        if (text(js.spec.ingressClassName) && offer(`r:${di}:className`, info('spec.ingressClassName', js.spec.ingressClassName))) {
          mine.className = js.spec.ingressClassName;
          replace(['spec', 'ingressClassName'], `{{ ${access(key, 'className')} | quote }}`);
        }
        if (Object.keys(mine).length) values[key] = mine;
      } else if (kind === 'Route' && text(js.spec?.host)) {
        take(['spec', 'host']);
        if (offer(`r:${di}:host`, info('spec.host', js.spec.host))) {
          const key = objectKey(false);
          values[key] = { host: js.spec.host };
          replace(['spec', 'host'], `{{ ${access(key, 'host')} | quote }}`);
        }
      } else if (kind === 'PersistentVolumeClaim' && text(js.spec?.resources?.requests?.storage)) {
        take(['spec', 'resources', 'requests', 'storage']);
        if (offer(`r:${di}:storage`, info('spec.resources.requests.storage', js.spec.resources.requests.storage))) {
          const key = objectKey(false);
          values[key] = { storage: js.spec.resources.requests.storage };
          replace(['spec', 'resources', 'requests', 'storage'], `{{ ${access(key, 'storage')} | quote }}`);
        }
      } else if (kind === 'Secret') {
        const key = objectKey(false);
        const mine = {};
        for (const field of ['data', 'stringData']) {
          for (const dataKey of Object.keys(isMap(js[field]) ? js[field] : {})) {
            take([field, dataKey]);
            // Secret values always go to values.yaml, empty: they are never kept in the templates.
            offer(`s:${di}:${field}.${dataKey}`, info(`${field}.${dataKey}`, ''), { locked: true });
            mine[dataKey] = '';
            const expression = `{{ required ${JSON.stringify(`Set ${key}.${dataKey}: the value of Secret ${objectName}`)} ${access(key, dataKey)}${field === 'data' ? ' | b64enc' : ''} | quote }}`;
            replace([field, dataKey], expression);
          }
        }
        if (Object.keys(mine).length) {
          values[key] = mine;
          secretNames.push(objectName);
        }
      } else if (BINDINGS.includes(kind) && Array.isArray(js.subjects)) {
        js.subjects.forEach((subject, i) => {
          if (isMap(subject) && subject.kind === 'ServiceAccount' && namespaces.has(subject.namespace)) {
            replace(['subjects', i, 'namespace'], '"{{ .Release.Namespace }}"');
          }
        });
      }

      // Any other plain value of the object can be chosen too.
      const leaves = [];
      const walk = (node, path, readable) => {
        if (Array.isArray(node)) {
          node.forEach((item, i) => walk(item, [...path, i], [...readable, isMap(item) && text(item.name) ? item.name : i]));
        } else if (isMap(node)) {
          for (const [k, v] of Object.entries(node)) walk(v, [...path, k], [...readable, k]);
        } else if (['string', 'number', 'boolean'].includes(typeof node)) {
          leaves.push({ path, readable, value: node });
        }
      };
      walk(js, [], []);
      const leafNames = new Set();
      for (const leaf of leaves) {
        const joined = leaf.path.join('/');
        if (['apiVersion', 'kind', 'metadata/name', 'metadata/namespace'].includes(joined)) continue;
        if (kind === 'Secret' && /^(data|stringData)\//.test(joined)) continue;
        if (BINDINGS.includes(kind) && /^subjects\/\d+\/namespace$/.test(joined)) continue;
        if (taken.some((t) => joined === t || joined.startsWith(`${t}/`))) continue;
        const label = leaf.readable.map((r, i) => (typeof r === 'number' || (typeof leaf.path[i] === 'number') ? `[${r}]` : `${i ? '.' : ''}${r}`)).join('');
        if (!offer(`p:${di}:${joined}`, info(label, leaf.value), { recommended: false })) continue;
        const names = leaf.readable.map(String);
        let from = Math.max(0, names.length - 3);
        while (from > 0 && /^\d+$/.test(names[from])) from--; // a name never starts with a list position
        const base = (names.at(-1) === 'value' && names.at(-3) === 'env' ? `env_${names.at(-2)}` : names.slice(from).join('_')).replace(/[^A-Za-z0-9_]+/g, '_');
        let leafName = base;
        for (let n = 2; leafNames.has(leafName); n++) leafName = `${base}${n}`;
        leafNames.add(leafName);
        const key = objectKey(POD_PATHS[kind] !== undefined);
        values[key] = { ...(values[key] ?? {}), params: { ...(values[key]?.params ?? {}), [leafName]: leaf.value } };
        replace(leaf.path, `{{ ${access(key, 'params', leafName)}${typeof leaf.value === 'string' ? ' | quote' : ''} }}`);
      }

      // A document start marker of the source is not needed in a template file of its own.
      let body = escapeBraces(doc.toString({ lineWidth: 0 }).replace(/^---[ \t]*\n/, ''));
      for (const { token, expression, block } of replacements) {
        if (block) {
          const line = new RegExp(`^([ \\t]*(?:- )?)([A-Za-z]+): ${token}[ \\t]*$`, 'm');
          body = body.replace(line, (_, prefix, field) => `${prefix}${field}: ${expression.replace('__COLUMN__', String(prefix.length + 2))}`);
        } else {
          body = body.replaceAll(token, () => expression);
        }
      }
      if (/__HELM_\d+__/.test(body)) throw new LocalizedError('k8s.err.helmSyntax', { detail: `${kind} ${objectName}` });
      let file = `templates/${kind.toLowerCase()}-${objectName.toLowerCase().replace(/[^a-z0-9.-]+/g, '-')}.yaml`;
      for (let n = 2; filenames.has(file); n++) file = file.replace(/(-\d+)?\.yaml$/, `-${n}.yaml`);
      filenames.add(file);
      files.push({ path: file, content: `${body.endsWith('\n') ? body : `${body}\n`}` });
    }
    if (!files.length) throw new LocalizedError('k8s.err.helmEmpty');

    if (namespaces.size) warnings.push({ key: 'k8s.diag.helmNamespace', params: { names: [...namespaces].join(', ') } });
    if (omitted.length) warnings.push({ key: 'k8s.diag.helmNamespaceObject', params: { names: omitted.join(', ') } });
    if (secretNames.length) warnings.push({ key: 'k8s.diag.helmSecrets', params: { names: secretNames.join(', ') } });

    const first = objects.find(({ js }) => POD_PATHS[js.kind]) ?? objects.find(({ js }) => js.kind !== 'Namespace');
    const chartName = name || String(first.js.metadata?.name ?? 'app').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 53) || 'app';
    if (!CHART_NAME.test(chartName) || chartName.length > 53) throw new LocalizedError('k8s.err.helmName', { name: String(chartName).slice(0, 60) });
    if (!SEMVER.test(version)) throw new LocalizedError('k8s.err.helmVersion', { version: String(version).slice(0, 40) });

    const chart = [
      'apiVersion: v2',
      `name: ${chartName}`,
      `description: ${JSON.stringify(description || 'Made from Kubernetes YAML by Container Editor')}`,
      'type: application',
      `version: ${version}`,
      `appVersion: ${JSON.stringify(appVersion)}`,
      '',
    ].join('\n');

    const valuesDoc = new YAML.Document(values);
    if (YAML.isMap(valuesDoc.contents)) {
      for (const pair of valuesDoc.contents.items) {
        const owner = owners.get(String(pair.key.value));
        pair.key.commentBefore = ` ${owner ? `${owner.kind} ${owner.metadata?.name ?? ''}`.trim() : pair.key.value}`;
      }
    }
    const valuesText = `# Values of the chart ${chartName}. Change them with --set or -f my-values.yaml.\n${Object.keys(values).length ? valuesDoc.toString({ lineWidth: 0 }) : '{}\n'}`;

    const notes = `${chartName} ${'{{ .Chart.Version }}'} is installed as release {{ .Release.Name }} in {{ .Release.Namespace }}.\n\nObjects:\n${files.map((f) => `  ${f.path.replace('templates/', '').replace(/\.yaml$/, '')}`).join('\n')}\n`;

    return {
      chart: { name: chartName, version, appVersion, description: description || 'Made from Kubernetes YAML by Container Editor' },
      files: [
        { path: 'Chart.yaml', content: chart },
        { path: 'values.yaml', content: valuesText },
        { path: '.helmignore', content: '.git\n*.swp\n' },
        { path: 'templates/NOTES.txt', content: notes },
        ...files,
      ],
      values,
      warnings,
      candidates,
    };
  }

  return { build };
}
