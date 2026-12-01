// Logs go to stderr so CLI output on stdout stays clean, and also to a file when
// CONTAINEREDITOR_LOG_FILE is set. The file is rotated by size: name -> name.1 -> name.2 ...
// Warnings and errors always print; progress messages only in server mode or with CONTAINEREDITOR_DEBUG.
// Tokens and passwords are never passed to the logger.

import { appendFileSync, mkdirSync, renameSync, rmSync, statSync, truncateSync } from 'node:fs';
import { dirname } from 'node:path';

const UNITS = { '': 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3 };
export const DEFAULT_MAX_BYTES = 10 * 1024 ** 2;
export const DEFAULT_KEEP = 5;

/** "10m", "512k", "2048" -> bytes, or null when it is not a size of at least 1 KiB. */
export function parseSize(value) {
  const m = /^(\d{1,9})\s*([kmg]?)i?b?$/i.exec(String(value ?? '').trim());
  const bytes = m ? Number(m[1]) * UNITS[m[2].toLowerCase()] : 0;
  return bytes >= 1024 ? bytes : null;
}

/** Appends lines to `path`, keeping `keep` older files of at most about `maxBytes` each. */
export function createFileSink({ path, maxBytes = DEFAULT_MAX_BYTES, keep = DEFAULT_KEEP, report = console.error }) {
  let size = null; // unknown until the first write
  let failing = false;
  const older = (n) => `${path}.${n}`;
  const move = (from, to) => {
    try {
      renameSync(from, to);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  };

  function rotate() {
    if (keep === 0) truncateSync(path);
    else {
      rmSync(older(keep), { force: true });
      for (let n = keep - 1; n >= 1; n--) move(older(n), older(n + 1));
      move(path, older(1));
    }
    size = 0;
  }

  return (line) => {
    const text = `${line}\n`;
    const bytes = Buffer.byteLength(text);
    try {
      if (size === null) {
        mkdirSync(dirname(path), { recursive: true });
        size = statSync(path, { throwIfNoEntry: false })?.size ?? 0;
      }
      if (size > 0 && size + bytes > maxBytes) rotate();
      // Addresses and image names are in here, so only the owner may read it.
      appendFileSync(path, text, { mode: 0o600 });
      size += bytes;
      failing = false;
    } catch (e) {
      // Logging must never stop the editor; say it once until a write works again.
      size = null;
      if (!failing) report(`${new Date().toISOString()} [LOG] error cannot write the log file: ${e.code ?? e.message}`);
      failing = true;
    }
  };
}

/** The file settings from the environment: { path, maxBytes, keep, problems } or null without a file. */
export function fileSettings(env = process.env) {
  const path = env.CONTAINEREDITOR_LOG_FILE;
  if (!path) return null;
  const problems = [];
  const read = (name, parse, fallback) => {
    if (!env[name]) return fallback;
    const value = parse(env[name]);
    if (value === null) problems.push(name);
    return value ?? fallback;
  };
  const count = (v) => (/^\d{1,3}$/.test(v) && Number(v) <= 100 ? Number(v) : null);
  return {
    path,
    maxBytes: read('CONTAINEREDITOR_LOG_MAX_SIZE', parseSize, DEFAULT_MAX_BYTES),
    keep: read('CONTAINEREDITOR_LOG_MAX_FILES', count, DEFAULT_KEEP),
    problems,
  };
}

const settings = fileSettings();
const toFile = settings ? createFileSink(settings) : null;

let verbose = Boolean(process.env.CONTAINEREDITOR_DEBUG);
export const setVerbose = (value) => { verbose = verbose || value; };

// Control characters and line separators.
const BREAKS = new RegExp('[\u0000-\u001f\u007f\u2028\u2029]+', 'g');

export const logger = (tag) => (level, message) => {
  if (!verbose && (level === 'info' || level === 'debug')) return;
  // One event is one line, whatever a file or a request put into the message.
  const line = `${new Date().toISOString()} [${tag}] ${level} ${String(message).replace(BREAKS, ' ')}`;
  console.error(line);
  toFile?.(line);
};

/** One line at server start saying where logs are kept. */
export function describeLogFile() {
  const log = logger('SERVER');
  if (!settings) return;
  for (const name of settings.problems) log('warn', `ignored an invalid value of ${name}`);
  log('info', `log file: ${settings.path} (up to ${settings.maxBytes} bytes, ${settings.keep} older files)`);
}
