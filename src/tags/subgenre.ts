/** Spellings the tagger used for one style, merged so a style is counted once. */
const SPELLINGS: [RegExp, string][] = [
  [/\balt\b/g, "alternative"],
  [/\br ?n ?b\b/g, "r&b"],
  [/\bhip-hop\b/g, "hip hop"],
  [/\bneo-soul\b/g, "neo soul"],
  [/\bsynth-pop\b/g, "synthpop"],
  [/\blo fi\b/g, "lo-fi"],
];

/** A free-form subgenre from the tagger as one key: lower case, single spaces, one spelling per style. */
export function normalizeSubgenre(value: string): string | null {
  let key = value.toLowerCase().replace(/\s+/g, " ").trim();
  for (const [pattern, spelling] of SPELLINGS) key = key.replace(pattern, spelling);
  return key || null;
}
