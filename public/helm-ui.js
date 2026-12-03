// The "Helm chart" card of the Kubernetes page: the facts of Chart.yaml, the values of values.yaml
// (you choose which), a look at every file, and the download as .tgz.

import { createTar } from './core/tar.js';

const LIMIT = 120;

/**
 * @param root  element to draw into
 * @param helm  createHelm(YAML)
 * @param text  () => the YAML of the editor
 */
export function createHelmCard({ root, h, t, helm, text, toast }) {
  // choice is null while the recommended values are used; after the first tick it is the set of ids.
  // Which parts are open, and the file being looked at, survive every redraw.
  const draft = { name: '', version: '0.1.0', appVersion: '', description: '', tagFromChart: false, choice: null, filter: '', openChoose: false, openFiles: false, file: 'values.yaml' };
  let focused = null;

  async function download(chart) {
    if (typeof CompressionStream === 'undefined') { toast(t('k8s.ui.helm.unsupported')); return; }
    const tar = createTar(chart.files.map((f) => ({ ...f, path: `${chart.chart.name}/${f.path}` })));
    const gz = await new Response(new Blob([tar]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    const url = URL.createObjectURL(gz);
    h('a', { href: url, download: `${chart.chart.name}-${chart.chart.version}.tgz` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const options = () => ({
    name: draft.name.trim(), version: draft.version.trim() || '0.1.0', choose: draft.choice,
    appVersion: draft.appVersion.trim(), description: draft.description.trim(), tagFromChart: draft.tagFromChart,
  });

  function candidateList(chart) {
    const needle = draft.filter.trim().toLowerCase();
    const shown = chart.candidates.filter((c) => !needle || `${c.kind} ${c.name} ${c.label} ${c.value}`.toLowerCase().includes(needle));
    // Recommended ones first. The order never depends on what is ticked, so a row stays where it is.
    shown.sort((a, b) => Number(b.recommended) - Number(a.recommended));
    const rows = shown.slice(0, LIMIT).map((c) => {
      const box = h('input', { type: 'checkbox', checked: c.on, disabled: c.locked, 'aria-label': `${c.kind} ${c.name} ${c.label}` });
      box.addEventListener('change', () => {
        const ids = new Set((draft.choice ?? new Set(chart.candidates.filter((x) => x.on).map((x) => x.id))));
        if (box.checked) ids.add(c.id); else ids.delete(c.id);
        draft.choice = ids;
        render();
      });
      return h('label', { class: `candidate${c.on ? ' on' : ''}` }, box,
        h('span', { class: 'who' }, `${c.kind} ${c.name}`),
        h('code', { class: 'what' }, c.label),
        h('span', { class: 'muted value', title: String(c.value) }, c.locked ? t('k8s.ui.helm.locked') : String(c.value).slice(0, 60)));
    });
    return [
      ...(rows.length ? rows : [h('div', { class: 'muted' }, t('k8s.ui.helm.empty'))]),
      shown.length > LIMIT ? h('div', { class: 'muted' }, t('k8s.ui.helm.more', { n: shown.length - LIMIT })) : null,
    ];
  }

  /** What a file is for, in words. */
  function role(file) {
    if (file.path === 'Chart.yaml') return t('k8s.ui.helm.roleChart');
    if (file.path === 'values.yaml') return t('k8s.ui.helm.roleValues');
    if (file.path === 'templates/NOTES.txt') return t('k8s.ui.helm.roleNotes');
    if (file.path === '.helmignore') return t('k8s.ui.helm.roleIgnore');
    return t('k8s.ui.helm.roleTemplate', { name: file.path.replace('templates/', '').replace(/\.yaml$/, '') });
  }

  function filesPart(chart) {
    if (!chart.files.some((f) => f.path === draft.file)) draft.file = 'values.yaml';
    const current = chart.files.find((f) => f.path === draft.file);
    return h('details', { open: draft.openFiles || undefined, ontoggle: (e) => { draft.openFiles = e.target.open; } },
      h('summary', {}, t('k8s.ui.helm.filesTitle', { n: chart.files.length })),
      h('div', { class: 'helm-files' }, chart.files.map((f) => h('button', {
        class: `file${f.path === draft.file ? ' current' : ''}`, onclick: () => { draft.file = f.path; draft.openFiles = true; render(); },
      }, h('code', {}, f.path), h('span', { class: 'muted' }, role(f))))),
      h('pre', { class: 'block mono' }, current.content));
  }

  function render() {
    let chart = null;
    let problem = null;
    try {
      chart = helm.build(text(), options());
    } catch (e) {
      problem = e.key ? t(e.key, e.params) : e.message;
    }
    const field = (key, label, placeholder = '') => {
      const input = h('input', { class: 'mono', value: draft[key], placeholder, 'aria-label': label, title: label, spellcheck: false });
      // A new chart is made when a field is left, so typing is never interrupted.
      input.addEventListener('input', () => { draft[key] = input.value; });
      input.addEventListener('change', render);
      return input;
    };
    const tag = h('input', { type: 'checkbox', checked: draft.tagFromChart });
    tag.addEventListener('change', () => { draft.tagFromChart = tag.checked; render(); });
    let choose = null;
    if (chart) {
      const preset = (label, ids) => h('button', { class: 'link', onclick: () => { draft.choice = ids(); render(); } }, label);
      const filter = h('input', { class: 'mono', value: draft.filter, placeholder: t('k8s.ui.helm.filter'), 'aria-label': t('k8s.ui.helm.filter'), spellcheck: false });
      filter.dataset.key = 'helm-filter';
      filter.addEventListener('input', () => { draft.filter = filter.value; focused = 'helm-filter'; render(); });
      const all = chart.candidates;
      choose = h('details', { open: draft.openChoose || undefined, ontoggle: (e) => { draft.openChoose = e.target.open; } },
        h('summary', {}, t('k8s.ui.helm.choose', { on: all.filter((c) => c.on).length, total: all.length })),
        h('div', { class: 'muted' }, t('k8s.ui.helm.chooseHint')),
        h('div', { class: 'row' },
          preset(t('k8s.ui.helm.recommended'), () => null),
          preset(t('k8s.ui.helm.all'), () => new Set(all.map((c) => c.id))),
          preset(t('k8s.ui.helm.none'), () => new Set()),
          filter),
        h('div', { class: 'candidates' }, candidateList(chart)));
    }
    root.replaceChildren(h('div', { class: 'card' },
      h('h2', {}, t('k8s.ui.helm.title')),
      h('div', { class: 'muted' }, t('k8s.ui.helm.intro')),
      h('div', { class: 'muted' }, t('k8s.ui.helm.split')),
      h('div', { class: 'row' }, field('name', t('k8s.ui.helm.name'), chart?.chart.name ?? ''), field('version', t('k8s.ui.helm.version'))),
      h('div', { class: 'row' }, field('appVersion', t('k8s.ui.helm.appVersion'), chart?.chart.appVersion ?? ''), field('description', t('k8s.ui.helm.description'))),
      h('label', { class: 'toggle' }, tag, t('k8s.ui.helm.tagFromChart')),
      problem ? h('div', { class: 'text-warning' }, problem) : [
        choose,
        h('ul', { class: 'helm-notes' }, chart.warnings.map((w) => h('li', {}, t(w.key, w.params)))),
        filesPart(chart),
        h('button', { class: 'primary', onclick: () => download(chart) }, t('k8s.ui.helm.download')),
        h('div', { class: 'muted mono' }, t('k8s.ui.helm.install', { file: `${chart.chart.name}-${chart.chart.version}.tgz` })),
      ]));
    if (focused) {
      const again = root.querySelector(`[data-key="${focused}"]`);
      again?.focus();
      if (again) again.setSelectionRange(again.value.length, again.value.length);
      focused = null;
    }
  }
  return render;
}
