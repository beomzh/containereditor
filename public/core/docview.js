// Showing only some documents of a multi-document YAML file, and writing edits back into the whole.
// A segment is one document with the comments around it; `sep` is the "---" line in front of it.

const SEPARATOR = /^---(\s.*)?$/;
const hasContent = (body) => body.split('\n').some((line) => line.trim() && !line.trim().startsWith('#') && line.trim() !== '...');

export function splitDocuments(text) {
  const raw = [{ sep: '', lines: [] }];
  for (const line of text.split('\n')) {
    if (SEPARATOR.test(line)) raw.push({ sep: line, lines: [] });
    else raw.at(-1).lines.push(line);
  }
  // A trailing newline is not a line of its own.
  if (raw.at(-1).lines.at(-1) === '') raw.at(-1).lines.pop();

  // Pieces without a document (a leading comment, a doubled "---") belong to the following one.
  const segments = [];
  let carried = [];
  for (const piece of raw) {
    const body = piece.lines.join('\n');
    if (!hasContent(body)) {
      if (piece.sep) carried.push(piece.sep);
      carried.push(...piece.lines);
      continue;
    }
    const prefix = carried.length ? [...carried, ...(piece.sep ? [piece.sep] : [])] : null;
    segments.push(prefix
      ? { sep: '', lines: [...prefix, ...piece.lines] }
      : { sep: piece.sep, lines: piece.lines });
    carried = [];
  }
  if (carried.length) {
    if (segments.length) segments.at(-1).lines.push(...carried);
    else segments.push({ sep: '', lines: carried });
  }
  return segments.map((s) => ({ sep: s.sep, body: s.lines.join('\n') }));
}

function join(segments) {
  const text = segments.map((s, i) => {
    const sep = s.sep || (i > 0 ? '---' : '');
    return sep ? `${sep}\n${s.body}` : s.body;
  }).join('\n');
  return text ? `${text.replace(/\n+$/, '')}\n` : '';
}

const lineCount = (text) => (text === '' ? 0 : text.split('\n').length);

/**
 * The visible documents as one text, with a line map to translate between the two.
 * `visible` is a sorted list of segment indexes.
 */
export function makeView(full, visible) {
  const segments = splitDocuments(full);
  const starts = [];
  let at = 1;
  for (const [i, s] of segments.entries()) {
    const sep = s.sep || (i > 0 ? '---' : '');
    if (sep) at++;
    starts.push(at);
    at += lineCount(s.body);
  }
  const map = [];
  const parts = [];
  let viewLine = 1;
  for (const index of visible) {
    if (!segments[index]) continue;
    if (parts.length) viewLine++; // the "---" between two shown documents
    const lines = lineCount(segments[index].body);
    map.push({ index, view: viewLine, full: starts[index], lines });
    parts.push(parts.length ? { sep: segments[index].sep || '---', body: segments[index].body } : { sep: '', body: segments[index].body });
    viewLine += lines;
  }
  const translate = (line, from, to) => {
    const part = map.find((m) => line >= m[from] && line < m[from] + Math.max(m.lines, 1));
    return part ? part[to] + (line - part[from]) : null;
  };
  return {
    text: join(parts),
    toView: (line) => translate(line, 'full', 'view'),
    toFull: (line) => translate(line, 'view', 'full'),
  };
}

/**
 * Puts an edited view back. Returns the whole text and which segment indexes are shown now:
 * documents added in the view appear after the last shown one, removed ones disappear.
 */
export function mergeView(full, visible, edited) {
  const segments = splitDocuments(full);
  const shown = visible.filter((i) => segments[i]);
  const next = edited.trim() ? splitDocuments(edited) : [];
  const result = [];
  const indexes = [];
  let used = 0;
  const take = (original) => {
    indexes.push(result.length);
    // The separator written in the file (it may carry a comment) is kept.
    result.push({ sep: original?.sep || next[used].sep, body: next[used].body });
    used++;
  };
  for (const [i, segment] of segments.entries()) {
    if (!shown.includes(i)) {
      result.push(segment);
      continue;
    }
    if (used < next.length) take(segment);
    if (i === shown.at(-1)) while (used < next.length) take();
  }
  if (!shown.length) while (used < next.length) take();
  const text = join(result);
  // Keep a final newline only where the edit had one, so typing at the end is not disturbed.
  return { text, visible: indexes };
}
