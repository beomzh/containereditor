// Makes the files of a chart out of an unpacked archive or a chosen folder.

import { isChartPath } from './helm-path.js';

export const MAX_FILE = 256 * 1024;
export const MAX_FILES = 200;

// Left by operating systems and version control; not worth mentioning.
const NOISE = /(^|\/)(\.git\/|\.svn\/|\.DS_Store$|\._|Thumbs\.db$)/;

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
  for (const entry of entries) {
    if (!entry.path.startsWith(root) || NOISE.test(entry.path)) continue;
    const path = entry.path.slice(root.length);
    if (!path || seen.has(path)) continue;
    seen.add(path);
    const content = isChartPath(path) && entry.data.length <= MAX_FILE && files.length < MAX_FILES ? asText(entry.data) : null;
    if (content === null) skipped.push(path); else files.push({ path, content });
  }
  return files.some((f) => f.path === 'Chart.yaml') ? { files, skipped } : null;
}
