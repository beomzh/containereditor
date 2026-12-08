// Checks of the files of a Helm chart that need no Helm: Chart.yaml, values.yaml, and the Go
// template actions ({{ }}) of the templates. It finds what is plainly wrong (unclosed braces,
// a missing "end", an undefined template) and warns about what is probably wrong (a value that
// values.yaml does not have). Rendering is left to Helm itself.

const CHART_NAME = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const USABLE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/; // not the recommended form, but Helm takes it
const SEMVER = /^v?\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const OPENERS = new Set(['if', 'range', 'with', 'define', 'block']);
const KNOWN = {
  Chart: ['Name', 'Version', 'AppVersion', 'Description', 'Home', 'Icon', 'Type', 'KubeVersion', 'Keywords', 'Sources', 'Maintainers', 'Annotations', 'APIVersion', 'Dependencies', 'Deprecated'],
  Release: ['Name', 'Namespace', 'Service', 'IsUpgrade', 'IsInstall', 'Revision'],
  Template: ['Name', 'BasePath'],
};
const SAFE_VALUE_WORDS = /\b(default|required|hasKey|kindIs|typeIs|empty|coalesce|ternary|dig|get|pluck)\b/;

const lineAt = (source, offset) => source.slice(0, offset).split('\n').length;

/** The actions of a template: [{ start, end, line, body, keyword }] and the problems met on the way. */
export function actionsOf(source) {
  const actions = [];
  const problems = [];
  let at = 0;
  while (at < source.length) {
    const start = source.indexOf('{{', at);
    if (start < 0) break;
    let i = start + 2;
    let closed = false;
    while (i < source.length) {
      const c = source[i];
      if (c === '"' || c === '\'') {
        // an interpreted string; \" does not end it
        i++;
        while (i < source.length && source[i] !== c && source[i] !== '\n') i += source[i] === '\\' ? 2 : 1;
        i++;
      } else if (c === '`') {
        i = source.indexOf('`', i + 1);
        if (i < 0) break;
        i++;
      } else if (source.startsWith('/*', i)) {
        const end = source.indexOf('*/', i + 2);
        if (end < 0) break;
        i = end + 2;
      } else if (source.startsWith('}}', i)) {
        closed = true;
        break;
      } else {
        i++;
      }
    }
    if (!closed) {
      problems.push({ code: 'unclosedAction', line: lineAt(source, start), severity: 'error' });
      break;
    }
    const raw = source.slice(start + 2, i);
    const body = raw.replace(/^-\s/, '').replace(/\s-$/, '').trim();
    const isComment = /^\/\*[\s\S]*\*\/$/.test(body);
    actions.push({ start, end: i + 2, line: lineAt(source, start), body, comment: isComment, keyword: isComment ? 'comment' : (/^(else if|else with|else|end|break|continue|[a-z]+)\b/.exec(body)?.[1] ?? '') });
    at = i + 2;
  }
  // A "}}" that belongs to no action.
  let rest = source;
  for (const a of actions) rest = rest.slice(0, a.start) + ' '.repeat(a.end - a.start) + rest.slice(a.end);
  const stray = rest.indexOf('}}');
  if (stray >= 0 && !problems.length) problems.push({ code: 'strayClose', line: lineAt(source, stray), severity: 'warning' });
  return { actions, problems };
}

function lookup(values, path) {
  let node = values;
  for (const key of path) {
    if (node === null || typeof node !== 'object' || Array.isArray(node)) return { found: true, opaque: true }; // a list or a scalar: not checked
    if (!Object.hasOwn(node, key)) return { found: false };
    node = node[key];
  }
  return { found: true };
}

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * What the subcharts under charts/ put into .Values, besides values.yaml itself.
 * @returns { sources: [{ at: [keys], file, values }], unknown: Set of keys, missing: boolean }
 *   unknown holds the names of dependencies that are declared but whose files are not here.
 */
export function subchartValues(YAML, files) {
  const read = (path) => {
    const file = files.find((f) => f.path === path);
    if (!file) return null;
    const doc = YAML.parseDocument(file.content, { uniqueKeys: false, logLevel: 'error' });
    if (doc.errors.length) return null;
    const js = doc.toJS({ maxAliasCount: 100 });
    return isMap(js) ? js : null;
  };
  const out = { sources: [], unknown: new Set(), missing: false };
  const visit = (dir, at) => {
    const declared = read(`${dir}Chart.yaml`)?.dependencies;
    const dependencies = Array.isArray(declared) ? declared.filter(isMap) : [];
    const here = new Map(); // chart name -> its folder
    for (const f of files) {
      if (!f.path.startsWith(`${dir}charts/`)) continue;
      const folder = f.path.slice(dir.length + 'charts/'.length).split('/');
      if (folder.length !== 2 || folder[1] !== 'Chart.yaml') continue;
      here.set(String(read(f.path)?.name ?? folder[0]), `${dir}charts/${folder[0]}/`);
    }
    for (const d of dependencies) {
      if (here.has(String(d.name))) continue;
      out.missing = true;
      if (!at.length) out.unknown.add(String(d.alias ?? d.name));
    }
    for (const [name, folder] of here) {
      const uses = dependencies.filter((d) => String(d.name) === name);
      const values = read(`${folder}values.yaml`);
      for (const use of uses.length ? uses : [{}]) {
        const key = String(use.alias ?? name);
        if (values) {
          out.sources.push({ at: [...at, key], file: `${folder}values.yaml`, values });
          // import-values copies a part of the subchart's values into the parent.
          for (const item of Array.isArray(use['import-values']) ? use['import-values'] : []) {
            const child = typeof item === 'string' ? ['exports', item] : String(item?.child ?? '').split('.');
            const parent = typeof item === 'string' || !item?.parent || item.parent === '.' ? [] : String(item.parent).split('.');
            const part = child.reduce((node, k) => (isMap(node) ? node[k] : undefined), values);
            if (isMap(part)) out.sources.push({ at: [...at, ...parent], file: `${folder}values.yaml`, values: part, within: child });
          }
        }
        visit(folder, [...at, key]);
      }
    }
  };
  visit('', []);
  return out;
}

/** Where a subchart gives the value of .Values.<path>: { file, path } or null. */
export function fromSubchart({ sources }, path) {
  for (const { at, file, values, within = [] } of sources) {
    if (path.length <= at.length || at.some((k, i) => path[i] !== k)) continue;
    const rest = path.slice(at.length);
    if (lookup(values, rest).found) return { file, path: [...within, ...rest] };
  }
  return null;
}

export function createHelmCheck(YAML) {
  const parse = (text) => {
    const doc = YAML.parseDocument(text, { uniqueKeys: false, logLevel: 'error' });
    return { doc, errors: doc.errors, js: doc.errors.length ? null : doc.toJS({ maxAliasCount: 100 }) };
  };
  const errorLine = (text, error) => (error.linePos?.[0]?.line ?? lineAt(text, error.pos?.[0] ?? 0));

  /** @param files [{ path, content }] @returns [{ file, line, severity, code, params }] */
  function check(files) {
    const out = [];
    const add = (file, line, severity, code, params = {}) => out.push({ file, line, severity, code, params });
    const find = (path) => files.find((f) => f.path === path);

    // ----- Chart.yaml -----
    const chartFile = find('Chart.yaml');
    if (!chartFile) add('Chart.yaml', 1, 'error', 'chartMissing');
    else {
      const { errors, js } = parse(chartFile.content);
      errors.slice(0, 3).forEach((e) => add('Chart.yaml', errorLine(chartFile.content, e), 'error', 'yamlSyntax', { detail: e.message.split('\n')[0].slice(0, 100) }));
      if (js && (typeof js !== 'object' || Array.isArray(js))) add('Chart.yaml', 1, 'error', 'chartNotMap');
      else if (js) {
        const where = (key) => lineAt(chartFile.content, Math.max(0, chartFile.content.search(new RegExp(`^${key}:`, 'm'))));
        if (js.apiVersion !== 'v2') add('Chart.yaml', where('apiVersion'), js.apiVersion === 'v1' ? 'warning' : 'error', 'chartApiVersion', { value: String(js.apiVersion ?? '') });
        if (typeof js.name !== 'string' || !CHART_NAME.test(js.name)) add('Chart.yaml', where('name'), typeof js.name === 'string' && USABLE_NAME.test(js.name) ? 'warning' : 'error', 'chartName', { value: String(js.name ?? '') });
        if (typeof js.version !== 'string' || !SEMVER.test(js.version)) add('Chart.yaml', where('version'), 'error', 'chartVersion', { value: String(js.version ?? '') });
        if (js.appVersion !== undefined && typeof js.appVersion !== 'string') add('Chart.yaml', where('appVersion'), 'warning', 'chartAppVersionType', { value: String(js.appVersion) });
        if (js.type !== undefined && !['application', 'library'].includes(js.type)) add('Chart.yaml', where('type'), 'error', 'chartType', { value: String(js.type) });
      }
    }

    // ----- values.yaml -----
    let values = {};
    const valuesFile = find('values.yaml');
    if (valuesFile) {
      const { errors, js } = parse(valuesFile.content);
      errors.slice(0, 3).forEach((e) => add('values.yaml', errorLine(valuesFile.content, e), 'error', 'yamlSyntax', { detail: e.message.split('\n')[0].slice(0, 100) }));
      if (js && typeof js === 'object' && !Array.isArray(js)) values = js;
      else if (js !== null && js !== undefined) add('values.yaml', 1, 'error', 'valuesNotMap');
    }

    // ----- templates -----
    const templates = files.filter((f) => /^templates\/.+\.(ya?ml|tpl|txt|json)$/i.test(f.path));
    const parsed = templates.map((f) => ({ f, ...actionsOf(f.content) }));
    // A template may be defined in a subchart (a library chart, most often).
    const subTemplates = files.filter((f) => /^(charts\/[^/]+\/)+templates\/.+\.(ya?ml|tpl|txt|json)$/i.test(f.path));
    const defined = new Set();
    for (const { actions } of [...parsed, ...subTemplates.map((f) => actionsOf(f.content))]) {
      for (const a of actions) {
        const m = /^(?:define|block)\s+"([^"]+)"/.exec(a.body);
        if (m) defined.add(m[1]);
      }
    }
    const subcharts = subchartValues(YAML, files);
    for (const { f, actions, problems } of parsed) {
      for (const p of problems) add(f.path, p.line, p.severity, p.code);
      const stack = [];
      for (const a of actions) {
        if (a.comment) continue;
        if (OPENERS.has(a.keyword)) stack.push(a);
        else if (a.keyword === 'else' || a.keyword === 'else if' || a.keyword === 'else with') {
          if (!stack.length || stack.at(-1).keyword === 'define' || stack.at(-1).keyword === 'block') add(f.path, a.line, 'error', 'strayElse');
        } else if (a.keyword === 'end') {
          if (!stack.length) add(f.path, a.line, 'error', 'strayEnd');
          else stack.pop();
        }
        if (OPENERS.has(a.keyword) && a.keyword !== 'define' && a.keyword !== 'block' && a.body === a.keyword) add(f.path, a.line, 'error', 'emptyCondition', { keyword: a.keyword });
        // an undefined template
        const used = /^(?:template|include|block)\s+"([^"]+)"/.exec(a.body)?.[1] ?? /\binclude\s+"([^"]+)"/.exec(a.body)?.[1];
        if (used && !defined.has(used) && !subcharts.missing) add(f.path, a.line, 'warning', 'undefinedTemplate', { name: used });
        // what the action refers to
        for (const m of a.body.matchAll(/(?<![\w.])\.(Chart|Release|Template)\.([A-Za-z]+)/g)) {
          if (!KNOWN[m[1]].includes(m[2])) add(f.path, a.line, 'warning', 'unknownField', { path: `.${m[1]}.${m[2]}` });
        }
        const printing = !['if', 'else', 'else if', 'range', 'with', 'define', 'block', 'end', 'template'].includes(a.keyword);
        if (printing && !SAFE_VALUE_WORDS.test(a.body)) {
          // A value an enclosing if or with already asked about is meant to be optional.
          const asked = new Set(stack.filter((o) => o.keyword === 'if' || o.keyword === 'with').flatMap((o) => o.body.match(/\.Values(\.[A-Za-z_][A-Za-z0-9_]*)+/g) ?? []));
          for (const m of a.body.matchAll(/(?<![\w.$])\.Values((?:\.[A-Za-z_][A-Za-z0-9_]*)+)/g)) {
            if (asked.has(`.Values${m[1]}`)) continue;
            const path = m[1].slice(1).split('.');
            if (!lookup(values, path).found && !subcharts.unknown.has(path[0]) && !fromSubchart(subcharts, path)) add(f.path, a.line, 'warning', 'missingValue', { path: `.Values.${path.join('.')}` });
          }
        }
      }
      for (const a of stack) add(f.path, a.line, 'error', 'missingEnd', { keyword: a.keyword });
      if (!problems.length && /\.ya?ml$/i.test(f.path) && /^[ \t]*$/.test(f.content) === false && !actions.length && !/^\s*(#|apiVersion:|kind:|---)/m.test(f.content)) add(f.path, 1, 'info', 'noObject');
    }
    return out.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file.localeCompare(b.file)));
  }

  return { check };
}
