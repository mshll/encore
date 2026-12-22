import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { LISTEN, MUSIC, musicWhere, START_KIND } from "./common";

/**
 * How much the owner comes back to a song, from positive evidence only: the days they listened to it (recent days count
 * more), the times they picked it by hand, and whether they saved it or keep it in a playlist. Skips are left out: most
 * plays are shuffled, where next is pressed to look for a song, so a skip rate describes the search and not the song.
 */
export const AFFINITY = {
  halfLifeDays: 30,
  chosenHalfLifeDays: 60,
  saved: 0.5,
  inPlaylist: 0.5,
  current: { top: 150, minScore: 2 },
  lasting: { top: 300, minListenDays: 8 },
  regularListenDays: 3,
} as const;

export const STANDINGS = ["current", "lasting", "regular", "light"] as const;
export type Standing = (typeof STANDINGS)[number];
/** Standings in the words the model reads and may repeat to the owner. */
export const STANDING_WORDS: Record<Standing, string> = {
  current: "a favourite right now",
  lasting: "a long-time favourite",
  regular: "played now and then",
  light: "heard a few times",
};

export type Affinity = { score: number; listenDays: number; chosen: number; saved: boolean; playlists: number; standing: Standing };

export const NO_AFFINITY: Affinity = { score: 0, listenDays: 0, chosen: 0, saved: false, playlists: 0, standing: "light" };

const DAY_MS = 86_400_000;

/** Affinity by song key, as of the latest listen, so the same data always gives the same scores. */
export function affinities(db: Db): Map<string, Affinity> {
  const days = db.all<{ song_key: string; ts: number; chosen: number }>(sql`
    select t.song_key, max(p.ts) as ts, coalesce(sum(${START_KIND} = 'chosen'), 0) as chosen
    from ${MUSIC} where ${musicWhere({}, LISTEN)} group by t.song_key, p.day`);
  const saved = db.all<{ song_key: string }>(sql`select distinct t.song_key from saved_tracks s join tracks t on t.uri = s.uri`);
  const listed = db.all<{ song_key: string; playlists: number }>(sql`
    select t.song_key, count(distinct i.playlist_id) as playlists from playlist_items i join tracks t on t.uri = i.uri group by t.song_key`);

  const songs = new Map<string, Affinity>();
  const of = (key: string): Affinity => {
    const known = songs.get(key);
    if (known) return known;
    const fresh = { ...NO_AFFINITY };
    songs.set(key, fresh);
    return fresh;
  };
  const asOf = days.reduce((latest, d) => Math.max(latest, d.ts), 0);
  const decay = (ts: number, halfLife: number) => 2 ** (-(asOf - ts) / DAY_MS / halfLife);
  for (const d of days) {
    const song = of(d.song_key);
    song.listenDays++;
    song.chosen += d.chosen;
    song.score += decay(d.ts, AFFINITY.halfLifeDays) + d.chosen * decay(d.ts, AFFINITY.chosenHalfLifeDays);
  }
  for (const s of saved) {
    const song = of(s.song_key);
    song.saved = true;
    song.score += AFFINITY.saved;
  }
  for (const l of listed) {
    const song = of(l.song_key);
    song.playlists = l.playlists;
    song.score += AFFINITY.inPlaylist;
  }
  rankStandings(songs);
  return songs;
}

function rankStandings(songs: Map<string, Affinity>) {
  const ranked = (by: (a: Affinity) => number, top: number) => [...songs.values()].sort((a, b) => by(b) - by(a)).slice(0, top);
  for (const song of songs.values()) if (song.listenDays >= AFFINITY.regularListenDays) song.standing = "regular";
  for (const song of ranked((a) => a.listenDays, AFFINITY.lasting.top)) if (song.listenDays >= AFFINITY.lasting.minListenDays) song.standing = "lasting";
  for (const song of ranked((a) => a.score, AFFINITY.current.top)) if (song.score >= AFFINITY.current.minScore) song.standing = "current";
}

export type HourBucket = "night" | "morning" | "afternoon" | "evening";
export type DayType = "weekday" | "weekend";
export type Moment = { hourBucket?: HourBucket; dayType?: DayType };
/** Listens in total and by when they happened, for one song or for everything the owner plays. */
export type ListenTimes = { listens: number; hourBucket: Partial<Record<HourBucket, number>>; dayType: Partial<Record<DayType, number>> };

/** Listens a song is assumed to have at the owner's usual times, so a song heard twice at night is not a night song. */
const PRIOR_LISTENS = 12;

type Share = { song: number; usual: number };

function momentShares(song: ListenTimes, all: ListenTimes, moment: Moment): Share[] {
  if (all.listens === 0) return [];
  const share = (inSong: number, inAll: number): Share => {
    const usual = inAll / all.listens;
    return { song: (inSong + PRIOR_LISTENS * usual) / (song.listens + PRIOR_LISTENS), usual };
  };
  return [
    ...(moment.hourBucket ? [share(song.hourBucket[moment.hourBucket] ?? 0, all.hourBucket[moment.hourBucket] ?? 0)] : []),
    ...(moment.dayType ? [share(song.dayType[moment.dayType] ?? 0, all.dayType[moment.dayType] ?? 0)] : []),
  ];
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Affinity weighted by how much of the song's listening falls in the moment. */
export function momentScore(song: ListenTimes & { affinity: Affinity }, all: ListenTimes, moment: Moment): number {
  const shares = momentShares(song, all, moment);
  return shares.length ? song.affinity.score * mean(shares.map((s) => 0.5 + s.song)) : song.affinity.score;
}

/** How well a song suits a moment, 0 to 1: 0.5 is as often as the owner listens then, 1 is at least twice as often. */
export function momentFit(song: ListenTimes, all: ListenTimes, moment: Moment): number {
  const shares = momentShares(song, all, moment).filter((s) => s.usual > 0);
  return shares.length ? mean(shares.map((s) => Math.min(1, s.song / s.usual / 2))) : 0.5;
}
