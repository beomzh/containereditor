// Remote access: which Host names are accepted and the access token that guards them.
// Without allowed hosts or any-IP mode nothing changes: loopback only, no token.
// Any-IP mode accepts IPv4 literals only: DNS rebinding needs a domain name, so it stays blocked.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { LocalizedError } from '../public/core/i18n.js';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const HOST_NAME = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
export const MIN_TOKEN = 16;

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

export function accessToken(given, name = 'CONTAINEREDITOR_ACCESS_TOKEN') {
  if (!given) return randomBytes(24).toString('hex');
  // It travels in a URL and a cookie.
  if (given.length < MIN_TOKEN || !/^[\w.~-]+$/.test(given)) throw new LocalizedError('remote.badToken', { name, min: MIN_TOKEN });
  return given;
}

function matches(given, expected) {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createGate({ allowHosts = [], anyIp = false, token = null } = {}) {
  const remote = anyIp || allowHosts.length > 0;
  if (remote && !token) throw new Error('remote access needs a token');
  const hosts = new Set([...LOCAL_HOSTS, ...allowHosts]);

  return {
    remote,
    hostAllowed: (header) => hosts.has(hostOf(header)) || (anyIp && isIPv4(hostOf(header))),

    /**
     * Returns true when the request may continue. Otherwise it has been answered:
     * a valid ?access= token is turned into a cookie, anything else gets 401.
     */
    admit(req, res, url) {
      if (!remote) return true;
      // Cookies are shared between ports of a host, so the name carries the port.
      const name = `ce_access_${req.socket.localPort}`;
      const cookie = String(req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).find(([key]) => key === name)?.[1];
      const given = url.searchParams.get('access');
      if (given !== null && matches(given, token)) {
        url.searchParams.delete('access');
        res.writeHead(303, {
          Location: `${url.pathname.replace(/^\/+/, '/')}${url.search}`,
          'Set-Cookie': `${name}=${token}; HttpOnly; SameSite=Strict; Path=/`,
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
        });
        res.end();
        return false;
      }
      if (given === null && cookie && matches(cookie, token)) return true;
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end('Access token required. Open the full address printed by the server (it contains ?access=...).\n');
      return false;
    },
  };
}
