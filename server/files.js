// Open and save editor files in one folder on the server (serve --allow-files). Off by default.
// Only Dockerfile and YAML/JSON names directly inside the folder; symbolic links are never followed.

import { constants } from 'node:fs';
import { lstat, open, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { LocalizedError } from '../public/core/i18n.js';
import { logger } from './log.js';

const log = logger('FILES');
export const MAX_FILE_BYTES = 512 * 1024;
const MAX_LISTED = 500;
const NAME = /^[\p{L}\p{N}_][\p{L}\p{M}\p{N}._-]{0,127}$/u;
const KIND = /^((Dockerfile|Containerfile)([._-].*)?|.*\.(dockerfile|containerfile|ya?ml|json))$/i;

export const isEditorFile = (name) => NAME.test(String(name)) && KIND.test(String(name));

function checkName(name) {
  if (!isEditorFile(name)) throw new LocalizedError('files.badName', { name: String(name ?? '').slice(0, 80) });
  return String(name);
}

// The reason only: error messages carry full paths of the server.
function failed(action, name, e) {
  if (e instanceof LocalizedError) return e;
  log('warn', `${action} failed: name=${name} reason=${e.code ?? e.name}`);
  if (e.code === 'ENOENT') return new LocalizedError('files.missing', { name });
  if (['EACCES', 'EPERM', 'EROFS'].includes(e.code)) return new LocalizedError('files.denied', { reason: e.code });
  return new LocalizedError('files.failed', { reason: e.code ?? e.name });
}

export async function listFiles(folder) {
  try {
    const entries = (await readdir(folder, { withFileTypes: true })).filter((d) => d.isFile() && isEditorFile(d.name)).slice(0, MAX_LISTED);
    const files = await Promise.all(entries.map(async (d) => {
      const info = await lstat(join(folder, d.name)).catch(() => null);
      return info?.isFile() ? { name: d.name, size: info.size, modified: info.mtime.toISOString() } : null;
    }));
    return files.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  } catch (e) {
    throw failed('list', '.', e);
  }
}

export async function readEditorFile(folder, name) {
  const file = checkName(name);
  const path = join(folder, file);
  try {
    if (!(await lstat(path)).isFile()) throw new LocalizedError('files.notFile', { name: file });
    // O_NOFOLLOW also covers a link put there between the two calls (not available on Windows).
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      if ((await handle.stat()).size > MAX_FILE_BYTES) throw new LocalizedError('files.tooBig', { name: file });
      return await handle.readFile('utf8');
    } finally {
      await handle.close();
    }
  } catch (e) {
    throw failed('read', file, e);
  }
}

/** Saves `content`; an existing file is replaced only with `overwrite`. */
export async function saveEditorFile(folder, name, content, { overwrite = false } = {}) {
  const file = checkName(name);
  if (typeof content !== 'string' || Buffer.byteLength(content) > MAX_FILE_BYTES) throw new LocalizedError('files.tooBig', { name: file });
  const path = join(folder, file);
  const temporary = join(folder, `.${randomBytes(8).toString('hex')}.tmp`);
  try {
    const existing = await lstat(path).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
    if (existing && !existing.isFile()) throw new LocalizedError('files.notFile', { name: file });
    if (existing && !overwrite) throw new LocalizedError('files.exists', { name: file });
    // Written beside the target and renamed over it, so a failure leaves the old file whole.
    const handle = await open(temporary, 'wx', existing ? existing.mode & 0o777 : 0o644);
    try {
      await handle.writeFile(content);
    } finally {
      await handle.close();
    }
    await rename(temporary, path);
    log('info', `saved name=${file} bytes=${Buffer.byteLength(content)}${existing ? ' replaced=true' : ''}`);
  } catch (e) {
    await rm(temporary, { force: true }).catch(() => {});
    throw failed('save', file, e);
  }
}
