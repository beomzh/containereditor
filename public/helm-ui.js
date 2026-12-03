// The "Helm chart" card of the Kubernetes page: make a chart of the YAML and download it as .tgz.

import { createTar } from './core/tar.js';

/**
 * @param root     element to draw into
 * @param helm     createHelm(YAML)
 * @param text     () => the YAML of the editor
 * @param filename () => the file name of the editor, used for the chart name
 */
export function createHelmCard({ root, h, t, helm, text, toast }) {
  const draft = { name: '', version: '0.1.0' };

  async function download(chart) {
    if (typeof CompressionStream === 'undefined') { toast(t('k8s.ui.helm.unsupported')); return; }
    const tar = createTar(chart.files.map((f) => ({ ...f, path: `${chart.chart.name}/${f.path}` })));
    const gz = await new Response(new Blob([tar]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    const url = URL.createObjectURL(gz);
    h('a', { href: url, download: `${chart.chart.name}-${chart.chart.version}.tgz` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function render() {
    let chart = null;
    let problem = null;
    try {
      chart = helm.build(text(), { name: draft.name.trim(), version: draft.version.trim() || '0.1.0' });
    } catch (e) {
      problem = e.key ? t(e.key, e.params) : e.message;
    }
    const name = h('input', { class: 'mono', value: draft.name, placeholder: chart?.chart.name ?? '', 'aria-label': t('k8s.ui.helm.name'), spellcheck: false });
    const version = h('input', { class: 'mono', value: draft.version, 'aria-label': t('k8s.ui.helm.version'), spellcheck: false });
    // A new chart is made when a field is left, so typing is never interrupted.
    for (const [input, key] of [[name, 'name'], [version, 'version']]) {
      input.addEventListener('input', () => { draft[key] = input.value; });
      input.addEventListener('change', render);
    }
    root.replaceChildren(h('div', { class: 'card' },
      h('h2', {}, t('k8s.ui.helm.title')),
      h('div', { class: 'muted' }, t('k8s.ui.helm.intro')),
      h('div', { class: 'row' }, name, version),
      problem ? h('div', { class: 'text-warning' }, problem) : [
        h('ul', { class: 'helm-notes' }, chart.warnings.map((w) => h('li', {}, t(w.key, w.params)))),
        h('details', {}, h('summary', {}, `${t('k8s.ui.helm.values')} · ${t('k8s.ui.helm.files', { n: chart.files.length })}`),
          h('pre', { class: 'block mono' }, chart.files.find((f) => f.path === 'values.yaml').content)),
        h('button', { class: 'primary', onclick: () => download(chart) }, t('k8s.ui.helm.download')),
        h('div', { class: 'muted mono' }, t('k8s.ui.helm.install', { file: `${chart.chart.name}-${chart.chart.version}.tgz` })),
      ]));
  }
  return render;
}
