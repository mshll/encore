import { sql } from "drizzle-orm";
import { z } from "zod";
import { momentScore, STANDINGS, STANDING_WORDS, type Moment } from "../analytics/affinity";
import { musicWhere, songStatsSql, type SongRow } from "../analytics/common";
import type { Db } from "../db/client";
import { tool, ToolError, type AgentTool } from "../llm/agent";
import { SpotifyBlockedError, SpotifyNotConnectedError, SpotifyApiError } from "../spotify/errors";
import { GENRES, MOODS } from "../tags/vocabulary";
import { artistKey, isBlocked, type Blocked } from "./blocks";
import { SearchLimitError, type CandidateVerifier } from "./candidates";
import { loadCatalog, type CatalogSong } from "./catalog";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const HOUR_BUCKETS = ["night", "morning", "afternoon", "evening"] as const;
const STANDING_ORDER = STANDINGS.map((s) => STANDING_WORDS[s]);
const standingOf = (s: CatalogSong) => STANDING_WORDS[s.affinity.standing];

export const findSongsInput = z.strictObject({
  artists: z.array(z.string()).optional().describe("Exact artist names (case-insensitive)."),
  text: z.string().optional().describe("Case-insensitive substring of song, artist or album name."),
  genres: z.array(z.enum(GENRES)).optional().describe("Match songs tagged with any of these genres."),
  moods: z.array(z.enum(MOODS)).optional().describe("Match songs tagged with any of these moods."),
  energyMin: z.number().int().min(1).max(5).optional(),
  energyMax: z.number().int().min(1).max(5).optional(),
  valenceMin: z.number().int().min(1).max(5).optional(),
  valenceMax: z.number().int().min(1).max(5).optional(),
  language: z.string().optional().describe("ISO 639-1 code or 'instrumental'."),
  playedFrom: day.optional().describe("Only songs listened to on or after this local day (YYYY-MM-DD); stats then cover this window."),
  playedTo: day.optional().describe("Only songs listened to on or before this local day; stats then cover this window."),
  standings: z.array(z.enum(STANDING_ORDER)).optional().describe("How much the owner comes back to the song."),
  kept: z.boolean().optional().describe("true: only songs the owner saved or keeps in a playlist."),
  minListens: z.number().int().min(0).optional(),
  notPlayedForDays: z.number().int().min(1).optional().describe("Only songs not played in the last N days."),
  hourBucket: z.enum(HOUR_BUCKETS).optional().describe("A time of day to fit: night 00-05, morning 06-11, afternoon 12-17, evening 18-23. Adds listensThen and sorts by fit; it leaves no song out."),
  dayType: z.enum(["weekday", "weekend"]).optional().describe("Weekdays or weekends (the owner's weekend days) to fit, like hourBucket."),
  sort: z
    .enum(["listens", "favourites_now", "favourites_ever", "moment_fit", "recent", "least_recent"])
    .optional()
    .describe("favourites_now: what they come back to lately. favourites_ever: most days listened, over all time. moment_fit (default with hourBucket or dayType): favourites they listen to most at that time. Default: listens."),
  limit: z.number().int().min(1).max(40).optional(),
});

type FindSongsInput = z.infer<typeof findSongsInput>;

const iso = (ts: number) => new Date(ts).toISOString().slice(0, 10);

function windowStats(db: Db, from: string | undefined, to: string | undefined) {
  const rows = db.all<SongRow>(songStatsSql(musicWhere({ from, to })));
  return new Map(rows.map((r) => [r.song_key, r]));
}

export function findSongs(db: Db, blocked: Blocked, input: FindSongsInput, now: number, weekendDays: readonly number[]) {
  const catalog = loadCatalog(db, weekendDays);
  const window = input.playedFrom || input.playedTo ? windowStats(db, input.playedFrom, input.playedTo) : null;
  const artists = input.artists?.map(artistKey);
  const text = input.text?.toLowerCase();
  const cutoff = input.notPlayedForDays ? now - input.notPlayedForDays * 86_400_000 : null;
  const moment: Moment = { hourBucket: input.hourBucket, dayType: input.dayType };
  const timed = Boolean(input.hourBucket || input.dayType);
  const matches = [...catalog.songs.values()].filter((s) => {
    if (isBlocked(blocked, s.songKey, [s.artist])) return false;
    if (window && !window.get(s.songKey)?.listens) return false;
    if (artists && !artists.includes(artistKey(s.artist))) return false;
    if (text && ![s.name, s.artist, s.album ?? ""].some((v) => v.toLowerCase().includes(text))) return false;
    const t = s.tags;
    if ((input.genres || input.moods || input.language || input.energyMin || input.energyMax || input.valenceMin || input.valenceMax) && !t) return false;
    if (t) {
      if (input.genres && !input.genres.some((g) => t.genres.includes(g))) return false;
      if (input.moods && !input.moods.some((m) => t.moods.includes(m))) return false;
      if (input.language && t.language !== input.language) return false;
      if (input.energyMin && t.energy < input.energyMin) return false;
      if (input.energyMax && t.energy > input.energyMax) return false;
      if (input.valenceMin && t.valence < input.valenceMin) return false;
      if (input.valenceMax && t.valence > input.valenceMax) return false;
    }
    if (input.standings && !input.standings.includes(standingOf(s))) return false;
    if (input.kept && !s.affinity.saved && s.affinity.playlists === 0) return false;
    if (input.minListens !== undefined && (window?.get(s.songKey)?.listens ?? s.listens) < input.minListens) return false;
    if (cutoff !== null && s.lastPlayed >= cutoff) return false;
    return true;
  });
  const listens = (s: CatalogSong) => window?.get(s.songKey)?.listens ?? s.listens;
  const sorters: Record<string, (a: CatalogSong, b: CatalogSong) => number> = {
    listens: (a, b) => listens(b) - listens(a),
    recent: (a, b) => b.lastPlayed - a.lastPlayed,
    least_recent: (a, b) => a.lastPlayed - b.lastPlayed,
    favourites_now: (a, b) => b.affinity.score - a.affinity.score,
    favourites_ever: (a, b) => b.affinity.listenDays - a.affinity.listenDays,
    moment_fit: (a, b) => momentScore(b, catalog.all, moment) - momentScore(a, catalog.all, moment),
  };
  const sort = input.sort ?? (timed ? "moment_fit" : "listens");
  matches.sort((a, b) => sorters[sort]!(a, b) || a.songKey.localeCompare(b.songKey));
  return {
    matched: matches.length,
    songs: matches.slice(0, input.limit ?? 25).map((s) => ({
      songKey: s.songKey,
      name: s.name,
      artist: s.artist,
      album: s.album,
      listens: listens(s),
      ...(window ? { listensAllTime: s.listens } : {}),
      standing: standingOf(s),
      daysListened: s.affinity.listenDays,
      pickedByHand: s.affinity.chosen,
      saved: s.affinity.saved,
      inPlaylists: s.affinity.playlists,
      ...(input.hourBucket ? { listensThen: s.hourBucket[input.hourBucket] ?? 0 } : {}),
      ...(input.dayType ? { listensThoseDays: s.dayType[input.dayType] ?? 0 } : {}),
      firstPlayed: iso(s.firstPlayed),
      lastPlayed: iso(s.lastPlayed),
      tags: s.tags && { genres: s.tags.genres, subgenre: s.tags.subgenre, moods: s.tags.moods, energy: s.tags.energy, valence: s.tags.valence, language: s.tags.language },
    })),
  };
}

export function artistProfile(db: Db, name: string, weekendDays: readonly number[]) {
  const songs = [...loadCatalog(db, weekendDays).songs.values()].filter((s) => artistKey(s.artist) === artistKey(name));
  if (songs.length === 0) {
    const similar = db.all<{ artist: string }>(sql`select distinct artist from tracks where artist like ${`%${name.replace(/[\\%_]/g, "")}%`} limit 5`);
    return { known: false, suggestions: similar.map((r) => r.artist) };
  }
  const by = <K extends string>(pick: (s: CatalogSong) => K[]) => {
    const counts = new Map<K, number>();
    for (const s of songs) for (const k of pick(s)) counts.set(k, (counts.get(k) ?? 0) + s.listens);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k);
  };
  return {
    known: true,
    artist: songs[0]!.artist,
    songs: songs.length,
    listens: songs.reduce((n, s) => n + s.listens, 0),
    hours: Math.round(songs.reduce((n, s) => n + s.hours, 0) * 10) / 10,
    favouritesNow: songs.filter((s) => s.affinity.standing === "current").length,
    longTimeFavourites: songs.filter((s) => s.affinity.standing === "lasting").length,
    saved: songs.filter((s) => s.affinity.saved).length,
    firstPlayed: iso(Math.min(...songs.map((s) => s.firstPlayed))),
    lastPlayed: iso(Math.max(...songs.map((s) => s.lastPlayed))),
    topGenres: by((s) => (s.tags?.genres ?? []) as string[]),
    topMoods: by((s) => (s.tags?.moods ?? []) as string[]),
    topSongs: songs
      .sort((a, b) => b.listens - a.listens)
      .slice(0, 12)
      .map((s) => ({ songKey: s.songKey, name: s.name, album: s.album, listens: s.listens, daysListened: s.affinity.listenDays, standing: standingOf(s), saved: s.affinity.saved })),
  };
}

export function libraryTools(db: Db, blocked: Blocked, now: number, weekendDays: readonly number[]): AgentTool[] {
  return [
    tool({
      name: "find_songs",
      description:
        "Search the owner's own listening history (songs they have played). Use it to find songs that fit a request by tags, artist, era, how much they come back to it or time of day, and to check what the owner already knows. Filters combine with AND. Returns at most 40 songs plus the total match count. standing says how much the owner comes back to a song, from the days they listened, picking it by hand, saving it and keeping it in a playlist.",
      schema: findSongsInput,
      run: (input) => findSongs(db, blocked, input, now, weekendDays),
    }),
    tool({
      name: "artist_profile",
      description: "Summarise how the owner listens to one artist: songs played, listens, hours, favourites, first and last play, top songs. Use it before leaning on an artist.",
      schema: z.strictObject({ artist: z.string().min(1) }),
      run: ({ artist }) => artistProfile(db, artist, weekendDays),
    }),
  ];
}

export function verifyTool(verifier: CandidateVerifier): AgentTool {
  return tool({
    strict: true,
    name: "verify_new_song",
    description:
      "Check that a song exists on Spotify with an exact title and artist match and whether the owner has ever played it. Call it for every song you want to suggest that is not from find_songs. Live, remix, karaoke, acoustic and similar variants are rejected unless allowVariant is true; set it only when the owner asked for such a version. Only songs this tool returns as ok can be suggested.",
    schema: z.strictObject({
      title: z.string().min(1).describe("Song title only, without featured artists."),
      artist: z.string().min(1).describe("Primary artist."),
      allowVariant: z.boolean().optional(),
    }),
    run: async ({ title, artist, allowVariant }) => {
      try {
        const result = await verifier.verify(title, artist, allowVariant ?? false);
        if (!result.ok) return result;
        const { songKey: _key, ...song } = result.song;
        return { ok: true, song };
      } catch (error) {
        if (error instanceof SearchLimitError || error instanceof SpotifyBlockedError || error instanceof SpotifyNotConnectedError || error instanceof SpotifyApiError) {
          throw new ToolError(`Spotify lookup unavailable: ${error.message}`);
        }
        throw error;
      }
    },
  });
}
