// The "Server files" window: open, save and download files of the folder the server was given.

const element = (tag, props = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key in el) el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
};

/**
 * @param current () => ({ name, content }) of the editor
 * @param load    (name, content) puts a server file into the editor
 * @param fits    (name) whether this page can edit that file
 */
export function attachServerFiles(button, t, { current, load, fits }) {
  const dialog = element('dialog', { class: 'window files' });
  document.body.append(dialog);
  let state = null; // { enabled, folder, files }
  let message = null; // { text, bad }
  let busy = false;
  let saveAs = '';

  async function call(path, body) {
    const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Editor-Request': '1' }, body: JSON.stringify(body) } : {});
    const answer = await res.json();
    if (!res.ok) throw Object.assign(new Error(answer.message ?? `HTTP ${res.status}`), { key: answer.key, params: answer.params });
    return answer;
  }

  async function run(action) {
    busy = true;
    message = null;
    draw();
    try {
      await action();
    } catch (e) {
      console.warn('[FILES] request failed:', e.key ?? e.message);
      message = { bad: true, text: e.key ? t(e.key, e.params) : t('ui.serverDown') };
    }
    busy = false;
    draw();
  }

  const refresh = async () => { state = await call('/api/files'); };
  const contentOf = async (name) => (await call(`/api/files/content?name=${encodeURIComponent(name)}`)).content;

  const openFile = (name) => run(async () => {
    load(name, await contentOf(name));
    dialog.close();
  });

  const download = (name) => run(async () => {
    const url = URL.createObjectURL(new Blob([await contentOf(name)], { type: 'text/plain' }));
    element('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  const save = () => run(async () => {
    const name = saveAs.trim();
    const { content } = current();
    try {
      await call('/api/files/save', { name, content });
    } catch (e) {
      if (e.key !== 'files.exists' || !confirm(t('files.ui.confirmOverwrite', { name }))) throw e;
      await call('/api/files/save', { name, content, overwrite: true });
    }
    await refresh();
    message = { text: t('files.ui.saved', { path: `${state.folder.replace(/\/$/, '')}/${name}` }) };
  });

  function list() {
    const files = state.files.filter((f) => fits(f.name));
    if (!files.length) return element('div', { class: 'muted' }, t('files.ui.empty'));
    return element('table', {}, element('tbody', {}, files.map((file) => element('tr', {},
      element('td', {}, element('button', { class: 'link mono', disabled: busy, onclick: () => openFile(file.name) }, file.name),
        element('div', { class: 'muted' }, `${(file.size / 1024).toFixed(1)} KB · ${new Date(file.modified).toLocaleString()}`)),
      element('td', {}, element('button', { class: 'link', disabled: busy, onclick: () => openFile(file.name) }, t('files.ui.open')),
        element('button', { class: 'link', disabled: busy, onclick: () => download(file.name) }, t('files.ui.download')))))));
  }

  function saveForm() {
    const name = element('input', { class: 'mono', value: saveAs, 'aria-label': t('ui.fileName'), spellcheck: false });
    name.addEventListener('input', () => { saveAs = name.value; });
    return element('form', { class: 'add', onsubmit: (e) => { e.preventDefault(); save(); } },
      element('div', { class: 'title' }, t('files.ui.saveCurrent')), name,
      element('button', { type: 'submit', class: 'primary', disabled: busy }, t('files.ui.save')));
  }

  function draw() {
    let body;
    if (!state) body = [element('div', { class: 'muted' }, element('span', { class: 'spinner' }), t('ui.checking'))];
    else if (!state.enabled) body = [element('p', {}, t('files.disabled')), element('pre', { class: 'block mono' }, 'serve --allow-files --workspace /work')];
    else body = [element('div', { class: 'muted' }, t('files.ui.folder', { path: state.folder })), saveForm(), list()];
    dialog.replaceChildren(...[
      element('h2', {}, t('files.ui.title')),
      message ? element('p', { class: message.bad ? 'text-error' : 'text-ok', role: 'status' }, message.text) : null,
      ...body,
      element('button', { onclick: () => dialog.close() }, t('k.closeWindow')),
    ].filter(Boolean));
  }

  button.addEventListener('click', () => {
    message = null;
    saveAs = current().name;
    draw();
    dialog.showModal();
    run(refresh);
  });
}
