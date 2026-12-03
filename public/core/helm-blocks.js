// Small questions about {{ }} while typing.

const OPENER = /^\s*\{\{-?\s*(if|range|with|define|block)\b[^{}]*\}\}\s*$/;

/** True when the line just finished opens a block that has no end yet. */
export function needsEnd(text, line) {
  if (!OPENER.test(line)) return false;
  let depth = 0;
  for (const m of text.matchAll(/\{\{-?\s*(if|range|with|define|block|end)\b/g)) depth += m[1] === 'end' ? -1 : 1;
  return depth > 0;
}
