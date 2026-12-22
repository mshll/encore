import type { CatalogSong } from "../library/catalog";
import { normalizeSubgenre } from "../tags/subgenre";

/** One of the sounds the owner listens to: its share of what they come back to, and the songs that stand for it, one per artist. */
export type Lane = { genre: string; share: number; styles: string[]; songs: CatalogSong[] };

const LANE_LIMITS = { songs: 6, styles: 3 };

/** The owner's taste split by genre, strongest first, from tagged songs weighted by affinity. */
export function tasteLanes(songs: Iterable<CatalogSong>, limit: number): Lane[] {
  const groups = new Map<string, CatalogSong[]>();
  let total = 0;
  for (const song of songs) {
    const genre = song.tags?.genres[0];
    if (!genre || song.affinity.score === 0) continue;
    total += song.affinity.score;
    groups.set(genre, [...(groups.get(genre) ?? []), song]);
  }
  const weight = (group: CatalogSong[]) => group.reduce((sum, s) => sum + s.affinity.score, 0);
  return [...groups]
    .map(([genre, group]) => ({ genre, share: weight(group) / total, styles: topStyles(group), songs: onePerArtist(group) }))
    .sort((a, b) => b.share - a.share || a.genre.localeCompare(b.genre))
    .slice(0, limit);
}

function topStyles(group: CatalogSong[]): string[] {
  const styles = new Map<string, number>();
  for (const s of group) {
    const style = s.tags?.subgenre ? normalizeSubgenre(s.tags.subgenre) : null;
    if (style) styles.set(style, (styles.get(style) ?? 0) + s.affinity.score);
  }
  return [...styles]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, LANE_LIMITS.styles)
    .map(([style]) => style);
}

function onePerArtist(group: CatalogSong[]): CatalogSong[] {
  const artists = new Set<string>();
  return group
    .toSorted((a, b) => b.affinity.score - a.affinity.score || a.songKey.localeCompare(b.songKey))
    .filter((s) => !artists.has(s.artist) && artists.add(s.artist))
    .slice(0, LANE_LIMITS.songs);
}
