import { sql } from "drizzle-orm";
import { affinities, NO_AFFINITY, type Affinity, type DayType, type HourBucket, type ListenTimes } from "../analytics/affinity";
import { HOUR_BUCKET, dayTypeSql, LISTEN, MUSIC, musicWhere, songStatsSql, type SongRow } from "../analytics/common";
import type { Db } from "../db/client";

export type CatalogSong = ListenTimes & {
  songKey: string;
  uri: string;
  name: string;
  artist: string;
  album: string | null;
  plays: number;
  hours: number;
  firstPlayed: number;
  lastPlayed: number;
  tags: { genres: string[]; subgenre: string | null; moods: string[]; energy: number; valence: number; language: string } | null;
  affinity: Affinity;
};

/** Every song played. `all` holds the listens of the whole history by when they happened. */
export type Catalog = { version: string; songs: Map<string, CatalogSong>; all: ListenTimes };

let cached: { db: Db; catalog: Catalog } | null = null;

function dataVersion(db: Db): string {
  const row = db.all<{ plays: number; played: number; tags: number; tagged: number; lengths: number; library: string }>(
    sql`select (select max(id) from plays) as plays, (select count(*) from plays) as played, (select count(*) from track_tags) as tags, (select max(tagged_at) from track_tags) as tagged,
      (select count(*) from tracks where duration_ms > 0) as lengths,
      (select count(*) || '/' || coalesce(sum(added_at), 0) from saved_tracks) || '/' || (select count(*) || '/' || coalesce(sum(added_at), 0) from playlist_items) as library`,
  )[0]!;
  return `${row.plays}:${row.played}:${row.tags}:${row.tagged}:${row.lengths}:${row.library}`;
}

export function loadCatalog(db: Db, weekendDays: readonly number[]): Catalog {
  const version = `${dataVersion(db)}:${weekendDays.join(",")}`;
  if (cached?.db === db && cached.catalog.version === version) return cached.catalog;
  const songs = new Map<string, CatalogSong>();
  const affinity = affinities(db);
  for (const r of db.all<SongRow>(songStatsSql(musicWhere({})))) {
    songs.set(r.song_key, {
      songKey: r.song_key,
      uri: r.uri,
      name: r.name,
      artist: r.artist,
      album: r.album,
      plays: r.plays,
      listens: r.listens,
      hours: Math.round(r.ms / 36_000) / 100,
      firstPlayed: r.first_ts!,
      lastPlayed: r.last_ts!,
      tags: null,
      affinity: affinity.get(r.song_key) ?? NO_AFFINITY,
      hourBucket: {},
      dayType: {},
    });
  }
  const tags = db.all<{ song_key: string; genres: string; subgenre: string | null; moods: string; energy: number; valence: number; language: string }>(
    sql`select song_key, genres, subgenre, moods, energy, valence, language from track_tags`,
  );
  for (const t of tags) {
    const song = songs.get(t.song_key);
    if (song) song.tags = { genres: JSON.parse(t.genres), subgenre: t.subgenre, moods: JSON.parse(t.moods), energy: t.energy, valence: t.valence, language: t.language };
  }
  const all: ListenTimes = { listens: 0, hourBucket: {}, dayType: {} };
  const times = db.all<{ song_key: string; hour: HourBucket; day: DayType; listens: number }>(sql`
    select t.song_key, ${HOUR_BUCKET} as hour, ${dayTypeSql(weekendDays)} as day, count(*) as listens
    from ${MUSIC} where ${musicWhere({}, LISTEN)} group by t.song_key, hour, day`);
  for (const t of times) {
    const song = songs.get(t.song_key);
    for (const target of song ? [song, all] : [all]) {
      target.hourBucket[t.hour] = (target.hourBucket[t.hour] ?? 0) + t.listens;
      target.dayType[t.day] = (target.dayType[t.day] ?? 0) + t.listens;
    }
    all.listens += t.listens;
  }
  const catalog = { version, songs, all };
  cached = { db, catalog };
  return catalog;
}

export function hourBucketOf(hour: number): HourBucket {
  if (hour < 6) return "night";
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

export const dayTypeOf = (weekday: number, weekendDays: readonly number[]): DayType => (weekendDays.includes(weekday) ? "weekend" : "weekday");
