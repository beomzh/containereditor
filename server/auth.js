// Registry logins from an auth file written by "podman login --authfile" or "docker login".
// Opt-in: only the file named by CONTAINEREDITOR_AUTH_FILE is read. Credentials stay in memory,
// are never logged, and are only sent to the registry they belong to.

import { readFileSync } from 'node:fs';
import { logger } from './log.js';

const log = logger('AUTH');
const DOCKER_HUB = 'registry-1.docker.io';

/** "https://index.docker.io/v1/" -> "registry-1.docker.io"; "Harbor.example.com/team" keeps its path. */
export function normalizeKey(key) {
  const [host, ...path] = key.replace(/^https?:\/\//i, '').replace(/\/(v1|v2)?\/?$/, '').split('/');
  const name = host.toLowerCase();
  return [['docker.io', 'index.docker.io'].includes(name) ? DOCKER_HUB : name, ...path].join('/');
}

export function parseAuth(text) {
  const entries = new Map();
  const skipped = [];
  for (const [key, value] of Object.entries(JSON.parse(text)?.auths ?? {})) {
    const encoded = typeof value?.auth === 'string' ? value.auth
      : value?.username && value?.password ? Buffer.from(`${value.username}:${value.password}`).toString('base64') : '';
    if (/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) entries.set(normalizeKey(key), encoded);
    else skipped.push(normalizeKey(key));
  }
  return {
    entries,
    skipped,
    hosts: [...new Set([...entries.keys()].map((key) => key.split('/')[0]))],
    /** The Basic credential for a repository: the most specific entry wins. */
    credential(host, repository = '') {
      const parts = [host.toLowerCase(), ...repository.split('/').filter(Boolean)];
      for (let n = parts.length; n > 0; n--) {
        const found = entries.get(parts.slice(0, n).join('/'));
        if (found) return found;
      }
      return null;
    },
  };
}

export const NO_AUTH = parseAuth('{}');

export function loadAuth(path = process.env.CONTAINEREDITOR_AUTH_FILE) {
  if (!path) return NO_AUTH;
  try {
    const auth = parseAuth(readFileSync(path, 'utf8'));
    for (const host of auth.skipped) log('warn', `no usable password for ${host} (credential helpers are not supported; use "podman login --authfile")`);
    if (auth.entries.size) log('warn', `registry logins loaded for ${auth.hosts.join(', ')}: anyone who can use this editor can look up their images`);
    else log('warn', `no registry logins in ${path}`);
    return auth;
  } catch (e) {
    // The message of a JSON error may quote the file, which holds passwords.
    log('error', `cannot read CONTAINEREDITOR_AUTH_FILE: ${e.code ?? e.name}`);
    return NO_AUTH;
  }
}
