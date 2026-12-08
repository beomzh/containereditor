// Makes the files of a chart out of an unpacked archive or a chosen folder.

import { isChartPath } from './helm-path.js';
import { readTar } from './tar.js';

export const MAX_FILE = 256 * 1024;
export const MAX_FILES = 200;
export const MAX_UNPACKED = 20 * 1024 * 1024;
export const PACKED_SUBCHART = /(^|\/)charts\/[^/]+\.(tgz|tar\.gz)$/i;

// Left by operating systems and version control; not worth mentioning.
const NOISE = /(^|\/)(\.git\/|\.svn\/|\.DS_Store$|\._|Thumbs\.db$)/;

/**
 * Unpacks the subcharts kept as charts/name.tgz (as `helm dependency update` leaves them) into
 * folders, which Helm reads the same way. One that cannot be read stays and is reported as skipped.
 * @param gunzip async (Uint8Array) => Uint8Array
 */
export async function expandSubcharts(entries, gunzip, depth = 3) {
  const out = [];
  let total = 0;
  for (const entry of entries) {
    if (!depth || !PACKED_SUBCHART.test(entry.path) || NOISE.test(entry.path)) { out.push(entry); continue; }
    try {
      const archive = await gunzip(entry.data);
      total += archive.length;
      if (total > MAX_UNPACKED) throw new RangeError('subcharts too big');
      const folder = entry.path.slice(0, entry.path.lastIndexOf('/') + 1);
      const inner = readTar(archive).map((f) => ({ path: folder + f.path, data: f.data }));
      out.push(...await expandSubcharts(inner, gunzip, depth - 1));
    } catch {
      out.push(entry);
    }
  }
  return out;
}

// When there are more files than fit, the ones a chart cannot do without come first.
const weight = (path) => (path === 'Chart.yaml' ? 0 : path === 'values.yaml' ? 1 : path.startsWith('templates/') ? 2 : path.startsWith('crds/') ? 3 : path.startsWith('charts/') ? 4 : 5);

function asText(data) {
  if (data.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data).replace(/\r\n?/g, '\n');
  } catch {
    return null;
  }
}

/**
 * @param entries [{ path, size?, data: Uint8Array }]
 * The chart is the folder of the Chart.yaml closest to the top.
 * @returns { files: [{ path, content }], skipped: string[] } or null when there is no Chart.yaml
 */
export function chartFromEntries(entries) {
  const charts = entries.map((e) => e.path).filter((p) => /(^|\/)Chart\.yaml$/.test(p) && !NOISE.test(p));
  if (!charts.length) return null;
  const top = charts.sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))[0];
  const root = top.slice(0, -'Chart.yaml'.length);
  const files = [];
  const skipped = [];
  const seen = new Set();
  const inside = entries.filter((e) => e.path.startsWith(root) && !NOISE.test(e.path))
    .map((e) => ({ path: e.path.slice(root.length), data: e.data }))
    .sort((a, b) => weight(a.path) - weight(b.path));
  for (const entry of inside) {
    const { path } = entry;
    if (!path || seen.has(path)) continue;
    seen.add(path);
    const content = isChartPath(path) && entry.data.length <= MAX_FILE && files.length < MAX_FILES ? asText(entry.data) : null;
    if (content === null) skipped.push(path); else files.push({ path, content });
  }
  return files.some((f) => f.path === 'Chart.yaml') ? { files, skipped } : null;
}
