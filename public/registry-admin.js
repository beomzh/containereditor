// The "Registries" window: add and remove registries and logins while the editor runs.
// The server only accepts changes with the admin token it printed (serve --allow-registry-admin).

const TOKEN_KEY = 'containereditor.adminToken';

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

// Kept for this tab only, so a reload does not ask again.
const remembered = {
  get: () => { try { return sessionStorage.getItem(TOKEN_KEY) ?? ''; } catch { return ''; } },
  set: (value) => { try { if (value) sessionStorage.setItem(TOKEN_KEY, value); else sessionStorage.removeItem(TOKEN_KEY); } catch (e) { console.warn('[REGISTRY] token not kept:', e.message); } },
};

export function attachRegistryAdmin(button, t, onChange) {
  const dialog = element('dialog', { class: 'window registries' });
  document.body.append(dialog);
  let token = remembered.get();
  let data = null; // what the server listed
  let enabled = null;
  let message = null; // { text, bad }
  let busy = false;
  const draft = { host: '', username: '' };

  async function call(path, body = {}) {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token }, body: JSON.stringify(body) });
    const answer = await res.json();
    if (!res.ok) throw Object.assign(new Error(answer.message ?? `HTTP ${res.status}`), { key: answer.key, params: answer.params, status: res.status });
    return answer;
  }
  const fail = (e) => {
    console.warn('[REGISTRY] request failed:', e.key ?? e.message);
    if (e.status === 401) { token = ''; data = null; remembered.set(''); }
    message = { bad: true, text: e.key ? t(e.key, e.params) : t('ui.serverDown') };
  };

  async function run(action) {
    busy = true;
    message = null;
    draw();
    try {
      await action();
    } catch (e) {
      fail(e);
    }
    busy = false;
    draw();
  }

  const open = () => run(async () => {
    enabled = Boolean((await (await fetch('/api/info')).json()).registryAdmin);
    if (enabled && token) data = await call('/api/registries');
  });

  const remove = (host) => run(async () => {
    data = await call('/api/registries/remove', { host });
    message = { text: t('reg.ui.removed', { host }) };
    onChange();
  });

  function tokenForm() {
    const input = element('input', { type: 'password', class: 'mono', placeholder: t('reg.ui.token'), 'aria-label': t('reg.ui.token'), autocomplete: 'off' });
    return element('form', {
      class: 'add',
      onsubmit: (e) => {
        e.preventDefault();
        token = input.value.trim();
        run(async () => { data = await call('/api/registries'); remembered.set(token); });
      },
    }, element('div', { class: 'muted' }, t('reg.ui.tokenWhere')), input, element('button', { type: 'submit', class: 'primary', disabled: busy }, t('reg.ui.open')));
  }

  function list() {
    const rows = [
      ...data.added.map(({ host, username }) => element('tr', {},
        element('td', { class: 'mono' }, host),
        element('td', {}, username ? t('reg.ui.loginAs', { user: username }) : t('reg.ui.noLogin')),
        element('td', {}, element('button', { class: 'link danger', disabled: busy, onclick: () => remove(host) }, t('ui.delete'))))),
      ...data.fixed.map(({ host, login }) => element('tr', {},
        element('td', { class: 'mono' }, host),
        element('td', {}, login ? t('reg.ui.fromFile') : t('reg.ui.fromEnv')),
        element('td', { class: 'muted' }, t('reg.ui.atStart')))),
    ];
    return rows.length ? element('table', {}, element('tbody', {}, rows)) : element('div', { class: 'muted' }, t('reg.ui.empty'));
  }

  function addForm() {
    const field = (name, type, label, autocomplete) => {
      const input = element('input', { type, class: 'mono', placeholder: label, 'aria-label': label, value: draft[name] ?? '', autocomplete, spellcheck: false });
      if (name) input.addEventListener('input', () => { draft[name] = input.value; });
      return input;
    };
    const host = field('host', 'text', t('reg.ui.host'), 'off');
    const username = field('username', 'text', t('reg.ui.user'), 'off');
    // The password is never kept anywhere in the page.
    const password = element('input', { type: 'password', class: 'mono', placeholder: t('reg.ui.password'), 'aria-label': t('reg.ui.password'), autocomplete: 'new-password' });
    return element('form', {
      class: 'add',
      onsubmit: (e) => {
        e.preventDefault();
        const body = { host: host.value.trim(), username: username.value.trim(), password: password.value };
        run(async () => {
          data = await call('/api/registries/add', body);
          draft.host = '';
          draft.username = '';
          message = { text: t(`reg.ui.done_${data.result.login}`, { host: data.result.host }) };
          onChange();
        });
      },
    }, element('div', { class: 'title' }, t('reg.ui.add')), host, username, password,
    element('button', { type: 'submit', class: 'primary', disabled: busy }, busy ? [element('span', { class: 'spinner' }), t('reg.ui.verifying')] : t('reg.ui.verifyAdd')));
  }

  function draw() {
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    let body;
    if (enabled === null) body = [element('div', { class: 'muted' }, element('span', { class: 'spinner' }), t('ui.checking'))];
    else if (!enabled) body = [element('p', {}, t('admin.disabled')), element('pre', { class: 'block mono' }, 'serve --allow-registry-admin'), element('p', { class: 'muted' }, t('reg.ui.seeHelp'))];
    else if (!data) body = [tokenForm()];
    else body = [list(), addForm(), element('div', { class: 'muted' }, t(data.persisted ? 'reg.ui.persisted' : 'reg.ui.memoryOnly'))];
    dialog.replaceChildren(...[
      element('h2', {}, t('reg.ui.title')),
      enabled && location.protocol !== 'https:' && !local ? element('p', { class: 'text-warning' }, t('admin.plainHttp')) : null,
      message ? element('p', { class: message.bad ? 'text-error' : 'text-ok', role: 'status' }, message.text) : null,
      ...body,
      element('button', { onclick: () => dialog.close() }, t('k.closeWindow')),
    ].filter(Boolean));
  }

  button.addEventListener('click', () => {
    message = null;
    draw();
    dialog.showModal();
    open();
  });
}
