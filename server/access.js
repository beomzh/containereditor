// Remote access: which Host names are accepted and the user name and password (HTTP Basic) that
// guard the editor. Without allowed hosts or any-IP mode nothing changes: loopback only.
// Any-IP mode accepts IPv4 literals only: DNS rebinding needs a domain name, so it stays blocked.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { LocalizedError } from '../public/core/i18n.js';
import { logger } from './log.js';

const log = logger('ACCESS');
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const HOST_NAME = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
export const MIN_TOKEN = 16;
export const MIN_PASSWORD = 8;
export const DEFAULT_USER = 'admin';
// After this many wrong passwords from one address, it has to wait.
export const MAX_FAILURES = 10;
export const FAILURE_WINDOW_MS = 60_000;

export const hostOf = (header) => String(header ?? '').replace(/:\d+$/, '').toLowerCase();
export const isLoopback = (address) => /^(::1|(::ffff:)?127\.)/.test(address ?? '');

/** Validates --allow-host values (host names or IPv4 addresses, no port, no wildcard). */
export function normalizeHosts(values = []) {
  const hosts = values.flatMap((v) => v.split(',')).map((v) => v.trim().toLowerCase()).filter(Boolean);
  for (const host of hosts) {
    if (!HOST_NAME.test(host) || host === '0.0.0.0') throw new LocalizedError('remote.badHost', { value: host.slice(0, 80) });
  }
  return [...new Set(hosts)];
}

/** This machine's current IPv4 addresses, for printing. */
export const localAddresses = (interfaces = networkInterfaces()) => Object.values(interfaces).flat()
  .filter((i) => i && !i.internal && (i.family === 'IPv4' || i.family === 4) && !i.address.startsWith('169.254.'))
  .map((i) => i.address);

/** A token such as the registry admin token: the one given, or a new random one. */
export function secretToken(given, name) {
  if (!given) return randomBytes(24).toString('hex');
  if (given.length < MIN_TOKEN || !/^[\w.~-]+$/.test(given)) throw new LocalizedError('remote.badToken', { name, min: MIN_TOKEN });
  return given;
}

/** { user, password } from CONTAINEREDITOR_USER and CONTAINEREDITOR_PASSWORD, or null without a password. */
export function loginFrom(env) {
  const password = env.CONTAINEREDITOR_PASSWORD ?? '';
  const user = env.CONTAINEREDITOR_USER || DEFAULT_USER;
  if (!password) return null;
  if (/[:\u0000-\u001f]/.test(user)) throw new LocalizedError('remote.badUser');
  if ([...password].length < MIN_PASSWORD) throw new LocalizedError('remote.shortPassword', { min: MIN_PASSWORD });
  return { user, password };
}

/**
 * Compares what was sent with the expected bytes in a time that does not depend on how much of it
 * is right: the input is copied into a buffer of the expected length first, and the length is
 * checked afterwards. Nothing is stored, so no password hash is involved.
 */
function sameBytes(given, expected) {
  const sized = Buffer.alloc(expected.length);
  given.copy(sized);
  const equal = timingSafeEqual(sized, expected);
  return equal && given.length === expected.length;
}

export function createGate({ allowHosts = [], anyIp = false, login = null, now = Date.now } = {}) {
  const remote = anyIp || allowHosts.length > 0;
  if (remote && !login) throw new Error('remote access needs a user name and password');
  const hosts = new Set([...LOCAL_HOSTS, ...allowHosts]);
  const expected = login ? Buffer.from(`${login.user}:${login.password}`, 'utf8') : null;
  const failures = new Map(); // client address -> { count, since }

  const answer = (res, status, headers, text) => {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(`${text}\n`);
    return false;
  };

  return {
    remote,
    hostAllowed: (header) => hosts.has(hostOf(header)) || (anyIp && isIPv4(hostOf(header))),

    /** Returns true when the request may continue. Otherwise it has been answered with 401 or 429. */
    admit(req, res) {
      if (!login) return true;
      const from = req.socket.remoteAddress ?? '?';
      let record = failures.get(from);
      if (record && now() - record.since >= FAILURE_WINDOW_MS) {
        failures.delete(from);
        record = undefined;
      }
      if (record?.count >= MAX_FAILURES) {
        return answer(res, 429, { 'Retry-After': String(Math.ceil(FAILURE_WINDOW_MS / 1000)) }, 'Too many failed sign-ins. Wait a minute.');
      }
      const challenge = { 'WWW-Authenticate': 'Basic realm="Container Editor", charset="UTF-8"' };
      const given = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(req.headers.authorization ?? '')?.[1];
      // A browser first asks without a password; that is not a failed attempt.
      if (!given) return answer(res, 401, challenge, 'Sign in with the user name and password of this editor.');
      if (sameBytes(Buffer.from(given, 'base64'), expected)) {
        failures.delete(from);
        return true;
      }
      if (failures.size >= 10_000) failures.clear();
      failures.set(from, { count: (record?.count ?? 0) + 1, since: record?.since ?? now() });
      // Not the name that was typed: people type passwords into the wrong field.
      log('warn', `sign-in failed from ${from}`);
      return answer(res, 401, challenge, 'Wrong user name or password.');
    },
  };
}
