const SPECIAL: Record<string, string> = { rnb: "R&B", "hip-hop": "Hip hop", "k-pop": "K-pop", "lo-fi": "Lo-fi" };

/** A genre or mood tag as people write it: "rnb" is R&B, "singer-songwriter" keeps its hyphen. */
export const tagLabel = (tag: string): string => SPECIAL[tag] ?? tag.charAt(0).toUpperCase() + tag.slice(1);

/** A subgenre key as a label: "alternative r&b" is "Alternative R&B". */
export const styleLabel = (style: string): string => (style.charAt(0).toUpperCase() + style.slice(1)).replace(/r&b/g, "R&B").replace(/\buk\b/gi, "UK");
