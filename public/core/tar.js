// A tar archive in memory (USTAR), enough for a Helm chart: regular files, no directories needed.
// Helm reads a gzip-compressed one directly: `helm install name chart.tgz`.

const encoder = new TextEncoder();
const BLOCK = 512;

const octal = (value, length) => `${value.toString(8).padStart(length - 1, '0')}\0`;

function header(path, size, mtime) {
  const bytes = encoder.encode(path);
  let name = path;
  let prefix = '';
  if (bytes.length > 100) {
    // Split at a "/" so that the name fits in 100 bytes and the rest in the 155-byte prefix.
    const at = [...path.matchAll(/\//g)].map((m) => m.index).find((i) => encoder.encode(path.slice(i + 1)).length <= 100 && encoder.encode(path.slice(0, i)).length <= 155);
    if (at === undefined) throw new RangeError(`path too long for tar: ${path.slice(0, 60)}`);
    prefix = path.slice(0, at);
    name = path.slice(at + 1);
  }
  const block = new Uint8Array(BLOCK);
  const put = (text, offset) => block.set(encoder.encode(text), offset);
  put(name, 0);
  put(octal(0o644, 8), 100);
  put(octal(0, 8), 108);
  put(octal(0, 8), 116);
  put(octal(size, 12), 124);
  put(octal(mtime, 12), 136);
  put('        ', 148); // the checksum counts these as spaces
  put('0', 156);
  put('ustar\0', 257);
  put('00', 263);
  put(prefix, 345);
  const sum = block.reduce((total, byte) => total + byte, 0);
  put(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return block;
}

/** @param files [{ path, content }] with text contents; paths use "/" */
export function createTar(files, { mtime = Math.floor(Date.now() / 1000) } = {}) {
  const parts = [];
  for (const { path, content } of files) {
    const data = encoder.encode(content);
    parts.push(header(path, data.length, mtime), data, new Uint8Array((BLOCK - (data.length % BLOCK)) % BLOCK));
  }
  parts.push(new Uint8Array(BLOCK * 2)); // end of archive
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const decoder = new TextDecoder();
const field = (block, offset, length) => {
  const bytes = block.subarray(offset, offset + length);
  const end = bytes.indexOf(0);
  return decoder.decode(end < 0 ? bytes : bytes.subarray(0, end));
};

/**
 * The regular files of a tar archive (USTAR, with the long names of PAX and GNU).
 * @returns [{ path, data: Uint8Array }]
 */
export function readTar(bytes, { maxFiles = 2000 } = {}) {
  const files = [];
  let longName = null;
  for (let at = 0; at + BLOCK <= bytes.length;) {
    const block = bytes.subarray(at, at + BLOCK);
    if (block.every((b) => b === 0)) break;
    const size = parseInt(field(block, 124, 12).trim() || '0', 8);
    if (!Number.isInteger(size) || size < 0 || at + BLOCK + size > bytes.length) throw new RangeError('not a tar archive');
    const type = String.fromCharCode(block[156] || 48);
    const data = bytes.subarray(at + BLOCK, at + BLOCK + size);
    at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
    if (type === 'L') { longName = field(data, 0, data.length); continue; }
    if (type === 'x') {
      // PAX records: "<length> key=value\n"
      longName = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(decoder.decode(data))?.[1] ?? longName;
      continue;
    }
    const prefix = field(block, 257, 5) === 'ustar' ? field(block, 345, 155) : '';
    const path = longName ?? (prefix ? `${prefix}/${field(block, 0, 100)}` : field(block, 0, 100));
    longName = null;
    if (type !== '0' && type !== '7') continue; // folders, links and other entries
    if (files.length >= maxFiles) throw new RangeError('too many files');
    files.push({ path: path.replace(/^(\.\/)+/, ''), data });
  }
  return files;
}
