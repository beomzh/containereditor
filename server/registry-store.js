// Registries and logins added while the editor runs. Kept in memory, and in the file named by
// CONTAINEREDITOR_REGISTRY_FILE when one is given. Passwords are never logged or sent to the browser.
// The file holds them base64 encoded, not encrypted, so it is written readable by its owner only.

import { readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { normalizeKey } from './auth.js';
import { LocalizedError } from '../public/core/i18n.js';
import { logger } from './log.js';

const log = logger('REGISTRY');
const HOST = /^(?=.{1,253}(:|$))[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/;
const MAX_ENTRIES = 50;

/** "https://Harbor.example.com/" -> "harbor.example.com". A path or anything else is refused. */
export function registryName(value) {
  const name = normalizeKey(String(value ?? '').trim()).toLowerCase();
  if (!HOST.test(name)) throw new LocalizedError('admin.badHost', { value: String(value ?? '').slice(0, 80) });
  return name;
}

/** The Basic credential for a user name and password, or null when neither is given. */
export function basicCredential(username, password) {
  const user = String(username ?? '').trim();
  const secret = String(password ?? '');
  if (!user && !secret) return null;
  if (!user || !secret || user.includes(':') || user.length > 256 || secret.length > 8192) throw new LocalizedError('admin.badLogin');
  return Buffer.from(`${user}:${secret}`).toString('base64');
}

const userOf = (credential) => Buffer.from(credential, 'base64').toString('utf8').split(':')[0];

export function createStore({ file = null } = {}) {
  const entries = new Map(); // host -> Basic credential or null

  if (file) {
    try {
      for (const [host, value] of Object.entries(JSON.parse(readFileSync(file, 'utf8'))?.registries ?? {})) {
        const auth = typeof value?.auth === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(value.auth) ? value.auth : null;
        entries.set(registryName(host), auth);
      }
      if (entries.size) log('info', `added registries loaded: ${[...entries.keys()].join(', ')}`);
    } catch (e) {
      // A missing file is normal before the first registry is added. Error messages may quote the file.
      if (e.code !== 'ENOENT') log('error', `cannot read CONTAINEREDITOR_REGISTRY_FILE: ${e.code ?? e.name}`);
    }
  }

  function save(next) {
    if (!file) return;
    const registries = Object.fromEntries([...next].map(([host, auth]) => [host, auth ? { auth } : {}]));
    const temporary = `${file}.${process.pid}.tmp`;
    try {
      writeFileSync(temporary, `${JSON.stringify({ registries }, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
      renameSync(temporary, file);
    } catch (e) {
      rmSync(temporary, { force: true });
      log('error', `cannot write CONTAINEREDITOR_REGISTRY_FILE: ${e.code ?? e.name}`);
      throw new LocalizedError('admin.notSaved', { reason: e.code ?? e.name });
    }
  }

  // The file is written first, so memory never claims something that a restart would lose.
  function change(apply) {
    const next = new Map(entries);
    apply(next);
    save(next);
    entries.clear();
    for (const [host, auth] of next) entries.set(host, auth);
  }

  return {
    persisted: Boolean(file),
    has: (host) => entries.has(String(host).toLowerCase()),
    credential: (host) => entries.get(String(host).toLowerCase()) ?? null,
    list: () => [...entries].map(([host, auth]) => ({ host, username: auth ? userOf(auth) : null })),
    add(host, credential) {
      if (!entries.has(host) && entries.size >= MAX_ENTRIES) throw new LocalizedError('admin.full', { max: MAX_ENTRIES });
      change((next) => next.set(host, credential));
    },
    remove(host) {
      if (!entries.has(host)) return false;
      change((next) => next.delete(host));
      return true;
    },
  };
}
