import { eq, sql, type SQL } from "drizzle-orm";
import { listAliases } from "../artists/aliases";
import type { Db } from "../db/client";
import { tracks } from "../db/schema";
import { hours, iso, LISTEN, MS, MUSIC, musicWhere, periodExpr, type Period, type Range, songStatsSql, songWithStats, STATS, stats, type SongRow, type StatsRow, withArtistImages } from "./common";
import { classify, skipProfile, type ContextDimension, type ContextStat } from "./skips";
import { monthRange } from "./top";

type EntityParams = { range: Range; period: Period; weekendDays: readonly number[] };

function base(db: Db, where: SQL, { period, weekendDays }: Pick<EntityParams, "period" | "weekendDays">) {
  const totals = db.all<StatsRow>(sql`select ${STATS} from ${MUSIC} where ${where}`)[0]!;
  if (totals.plays === 0) return null;
  const timeline = db.all<{ period: string; ms: number; plays: number; listens: number }>(sql`
    select ${periodExpr(period)} as period, sum(${MS}) as ms, count(*) as plays, sum(${LISTEN}) as listens
    from ${MUSIC} where ${where} group by period order by period`);
  return {
    totals: stats(totals),
    timeline: timeline.map((t) => ({ period: t.period, hours: hours(t.ms), plays: t.plays, listens: t.listens })),
    skipProfile: skipProfile(db, where, weekendDays),
  };
}

type SongOrder = "hours" | "listens";

function songs(db: Db, where: SQL, order: SongOrder = "hours", limit = 50) {
  const by = sql.raw(order === "listens" ? "listens desc, ms desc" : "ms desc");
  return db.all<SongRow>(sql`select * from (${songStatsSql(where)}) order by ${by}, song_key limit ${limit}`).map(songWithStats);
}

/** How one artist, album or song is keyed among its peers (null: in no group), and the figure that ranks them. */
type Ranked = { key: SQL; value: string; by: "ms" | "listens" };

const RANKED = {
  artist: (artist: string): Ranked => ({ key: sql`t.artist`, value: artist, by: "ms" }),
  album: (artist: string, album: string): Ranked => ({ key: sql`t.artist || char(31) || t.album`, value: `${artist}\u001f${album}`, by: "ms" }),
  song: (songKey: string): Ranked => ({ key: sql`t.song_key`, value: songKey, by: "listens" }),
};

type StandingRow = { month: string; ms: number; listens: number; first_ts: number; last_ts: number; month_rank: number | null; rank: number | null; all_ms: number; last_month: string };

/**
 * Where an entity stands in all listening, all time: its rank among its peers, its share of all hours, its peak
 * month, its first and last play, and its rank in every month from its first month to the last month of listening.
 * Ranks are competition ranks (ties share the better rank); a month or lifetime with nothing to rank by has none.
 */
function standing(db: Db, { key, value, by }: Ranked) {
  const metric = sql.raw(by);
  const rows = db.all<StandingRow>(sql`
    with per as (
      select ${periodExpr("month")} as month, ${key} as k, sum(${MS}) as ms, coalesce(sum(${LISTEN}), 0) as listens, min(p.ts) as first_ts, max(p.ts) as last_ts
      from ${MUSIC} where ${musicWhere({})} group by month, k
    ),
    monthly as (
      select *, case when ${metric} > 0 then rank() over (partition by month order by ${metric} desc) end as month_rank from per where k is not null
    ),
    overall as (
      select k, case when ${metric} > 0 then rank() over (order by ${metric} desc) end as rank
      from (select k, sum(ms) as ms, sum(listens) as listens from per where k is not null group by k)
    )
    select m.month, m.ms, m.listens, m.first_ts, m.last_ts, m.month_rank, o.rank, (select sum(ms) from per) as all_ms, (select max(month) from per) as last_month
    from monthly m join overall o on o.k = m.k where m.k = ${value} order by m.month`);
  if (rows.length === 0) return null;
  const first = rows[0]!;
  const ms = rows.reduce((sum, r) => sum + r.ms, 0);
  const peak = rows.reduce((best, r) => (r.ms > best.ms ? r : best));
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  return {
    rank: first.rank,
    share: first.all_ms > 0 ? ms / first.all_ms : null,
    firstPlayed: iso(Math.min(...rows.map((r) => r.first_ts))),
    lastPlayed: iso(Math.max(...rows.map((r) => r.last_ts))),
    peakMonth: peak.ms > 0 ? { month: peak.month, hours: hours(peak.ms) } : null,
    months: monthRange([first.month, first.last_month]).map((month) => {
      const r = byMonth.get(month);
      return { month, rank: r?.month_rank ?? null, hours: hours(r?.ms ?? 0), listens: r?.listens ?? 0 };
    }),
  };
}

export function artistPage(db: Db, { artist, range, period, weekendDays }: EntityParams & { artist: string }) {
  const where = musicWhere(range, sql`t.artist = ${artist}`);
  const page = base(db, where, { period, weekendDays });
  if (!page) return null;
  const albums = db.all<StatsRow & { album: string; album_art_url: string | null }>(sql`
    select t.album, max(t.album_art_url) as album_art_url, ${STATS} from ${MUSIC}
    where ${where} and t.album is not null group by t.album order by ms desc`);
  return {
    artist,
    imageUrl: withArtistImages(db, [{ artist }])[0]!.imageUrl,
    alsoCounts: listAliases(db, artist).map((a) => a.alias),
    ...page,
    standing: standing(db, RANKED.artist(artist))!,
    tracks: songs(db, where, "listens"),
    albums: albums.map((a) => ({ album: a.album, albumArtUrl: a.album_art_url, ...stats(a) })),
  };
}

export function albumPage(db: Db, { artist, album, range, period, weekendDays }: EntityParams & { artist: string; album: string }) {
  const where = musicWhere(range, sql`t.artist = ${artist}`, sql`t.album = ${album}`);
  const page = base(db, where, { period, weekendDays });
  if (!page) return null;
  const art = db.all<{ url: string | null }>(sql`select max(album_art_url) as url from tracks where artist = ${artist} and album = ${album}`)[0]?.url ?? null;
  return { album, artist, albumArtUrl: art, ...page, standing: standing(db, RANKED.album(artist, album))!, tracks: songs(db, where) };
}

export function trackPage(db: Db, { songKey, uri, range, period, weekendDays }: EntityParams & { songKey?: string; uri?: string }) {
  const key = songKey ?? (uri ? db.select({ songKey: tracks.songKey }).from(tracks).where(eq(tracks.uri, uri)).get()?.songKey : undefined);
  if (!key) return null;
  const where = musicWhere(range, sql`t.song_key = ${key}`);
  const page = base(db, where, { period, weekendDays });
  if (!page) return null;
  const rep = db.all<SongRow>(songStatsSql(where))[0]!;
  const uris = db.all<{ uri: string; name: string; album: string | null; plays: number }>(sql`
    select t.uri, t.name, t.album, count(*) as plays from ${MUSIC} where ${where} group by t.uri order by plays desc`);
  const contexts: ContextStat[] = Object.entries(page.skipProfile).flatMap(([dimension, values]) =>
    values.filter((v) => v.plays >= 3).map((v) => ({ dimension: dimension as ContextDimension, value: v.value, plays: v.plays, skips: v.skips, skipRate: v.skips / v.plays })),
  );
  const known = rep.skip_known;
  return {
    ...songWithStats(rep),
    ...page,
    standing: standing(db, RANKED.song(key))!,
    class: known >= 8 ? classify(rep.skips / known, contexts) : null,
    uris,
  };
}
