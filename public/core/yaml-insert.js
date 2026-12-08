// Adds one key to a YAML file by inserting its lines only. Writing the parsed document out again
// would reindent lists, move comments and rewrap long lines all over the user's file.

const indentOf = (line) => line.length - line.trimStart().length;

/** Equality of parsed YAML, whatever the order of the keys. */
const canonical = (value) => JSON.stringify(value, (_, v) => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  : v));

/** The offset after the last line that belongs under the key whose line starts at `from`. */
function blockEnd(text, from, indent) {
  const first = text.indexOf('\n', from);
  if (first < 0) return text.length;
  let end = first + 1;
  for (let at = end; at < text.length;) {
    const next = text.indexOf('\n', at);
    const stop = next < 0 ? text.length : next + 1;
    const line = text.slice(at, stop).replace(/\n$/, '');
    if (line.trim()) {
      if (indentOf(line) > indent) end = stop;
      else if (!line.trimStart().startsWith('#')) break;
    }
    at = stop;
  }
  return end;
}

const render = (YAML, key, value, indent) => YAML.stringify({ [key]: value }, { lineWidth: 0 })
  .replace(/^(?=.)/gm, ' '.repeat(indent));

const glue = (head, block, tail) => `${head}${head && !head.endsWith('\n') ? '\n' : ''}${block}${tail}`;

function insert(YAML, text, doc, path, value) {
  let map = doc.contents;
  let pair = null; // the pair that holds `map`
  let depth = 0;
  while (depth < path.length - 1 && YAML.isMap(map)) {
    const found = map.items.find((p) => String(p.key?.value ?? p.key) === path[depth]);
    if (!found) break;
    pair = found;
    map = found.value;
    depth++;
  }
  const key = path[depth];
  const nested = path.slice(depth + 1).reduceRight((inner, k) => ({ [k]: inner }), value);

  if (!pair) {
    if (map && !YAML.isMap(map)) return null; // a list or a scalar at the top
    if (map?.flow) return map.items.length ? null : glue(text.slice(0, map.range[0]), render(YAML, key, nested, 0), text.slice(map.range[1]).replace(/^\n/, ''));
    return glue(text, render(YAML, key, nested, 0), '');
  }

  const keyStart = pair.key.range[0];
  const lineStart = text.lastIndexOf('\n', keyStart - 1) + 1;
  const indent = keyStart - lineStart;

  if (YAML.isMap(map) && map.flow && map.items.length) { // {a: 1} -> {a: 1, b: ""}
    const brace = map.range[1] - 1;
    const entry = YAML.stringify({ [key]: nested }, { collectionStyle: 'flow', lineWidth: 0 }).trim().replace(/^\{\s*|\s*\}$/g, '');
    return `${text.slice(0, brace).replace(/[ \t,]*$/, '')}, ${entry}${text.slice(brace)}`;
  }

  if (YAML.isMap(map) && !map.flow) {
    const column = map.items[0].key.range[0] - (text.lastIndexOf('\n', map.items[0].key.range[0] - 1) + 1);
    const end = blockEnd(text, lineStart, indent);
    return glue(text.slice(0, end), render(YAML, key, nested, column), text.slice(end));
  }

  const empty = !map || (YAML.isMap(map) && !map.items.length) || (YAML.isScalar(map) && map.value === null);
  if (!empty) return null;
  // "key: {}", "key: ~" or "key:" gets the new entry underneath; the empty value goes away.
  let head = text;
  if (map?.range && map.range[1] > map.range[0]) head = text.slice(0, map.range[0]).replace(/[ \t]+$/, '') + text.slice(map.range[1]);
  const end = blockEnd(head, lineStart, indent);
  return glue(head.slice(0, end), render(YAML, key, nested, indent + 2), head.slice(end));
}

/**
 * The text with `path` set to `value`, every other line as it was. null when the file has a YAML
 * error, already has the path, or has something there that cannot take it.
 */
export function insertKey(YAML, text, path, value) {
  const windows = text.includes('\r\n');
  const source = windows ? text.replaceAll('\r\n', '\n') : text;
  const doc = YAML.parseDocument(source);
  if (doc.errors.length || !path.length || doc.hasIn(path)) return null;
  const out = insert(YAML, source, doc, path, value);
  if (out === null) return null;

  // Whatever the layout of the file, the result must be the old data plus this one key.
  const next = YAML.parseDocument(out);
  if (next.errors.length) return null;
  const expected = doc.toJS({ maxAliasCount: 100 }) ?? {};
  let node = expected;
  for (const k of path.slice(0, -1)) {
    if (!Object.hasOwn(node, k) || node[k] === null) node[k] = {};
    node = node[k];
    if (typeof node !== 'object' || Array.isArray(node)) return null;
  }
  node[path.at(-1)] = value;
  if (canonical(next.toJS({ maxAliasCount: 100 })) !== canonical(expected)) return null;
  return windows ? out.replaceAll('\n', '\r\n') : out;
}
