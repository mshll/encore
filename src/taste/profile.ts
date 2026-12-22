import { sql } from "drizzle-orm";
import type { HourBucket } from "../analytics/affinity";
import { LISTEN, MS, MUSIC, musicWhere } from "../analytics/common";
import { devices, overview } from "../analytics/overview";
import { encoreFinds } from "../analytics/rotation";
import { topArtists, topTracks } from "../analytics/top";
import type { Db } from "../db/client";
import { loadCatalog, type CatalogSong } from "../library/catalog";
import { listBlocks } from "../library/blocks";
import { localTime, type Locale } from "../plays/localTime";
import { pickOutcomeSummary } from "../picks/outcomes";
import { tasteLanes } from "./lanes";

const pct = (n: number | null | undefined) => (n == null ? "n/a" : `${Math.round(n * 100)}%`);
const h = (hours: number) => `${Math.round(hours)}h`;
const DISCOVERY = { days: 90, minListenDays: 3 };
const byScore = (a: CatalogSong, b: CatalogSong) => b.affinity.score - a.affinity.score || a.songKey.localeCompare(b.songKey);
const title = (s: { name: string; artist: string }) => `${s.name} - ${s.artist}`;

function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function tagShares(db: Db, column: "genres" | "moods", from: string | undefined) {
  const rows = db.all<{ value: string; ms: number }>(sql`
    select j.value as value, sum(${MS}) as ms
    from ${MUSIC} join track_tags tg on tg.song_key = t.song_key, json_each(tg.${sql.raw(column)}) j
    where ${musicWhere({ from })} group by j.value order by ms desc`);
  const tagged = db.all<{ ms: number }>(sql`
    select sum(${MS}) as ms from ${MUSIC} join track_tags tg on tg.song_key = t.song_key where ${musicWhere({ from })}`)[0]?.ms ?? 0;
  return rows.slice(0, 10).map((r) => `${r.value} ${pct(tagged ? r.ms / tagged : 0)}`).join(", ");
}

function moodByBucket(db: Db, from: string) {
  const rows = db.all<{ bucket: HourBucket; energy: number; valence: number; listens: number }>(sql`
    select case when p.hour < 6 then 'night' when p.hour < 12 then 'morning' when p.hour < 18 then 'afternoon' else 'evening' end as bucket,
      avg(tg.energy) as energy, avg(tg.valence) as valence, count(*) as listens
    from ${MUSIC} join track_tags tg on tg.song_key = t.song_key
    where ${musicWhere({ from })} and ${LISTEN} group by bucket`);
  const order: HourBucket[] = ["morning", "afternoon", "evening", "night"];
  return order
    .map((b) => rows.find((r) => r.bucket === b))
    .filter((r) => r !== undefined)
    .map((r) => `${r.bucket} energy ${r.energy.toFixed(1)} valence ${r.valence.toFixed(1)} (${r.listens} listens)`)
    .join("; ");
}

function languages(db: Db) {
  const rows = db.all<{ language: string; ms: number }>(sql`
    select tg.language, sum(${MS}) as ms from ${MUSIC} join track_tags tg on tg.song_key = t.song_key
    where ${musicWhere({})} group by tg.language order by ms desc limit 6`);
  const total = rows.reduce((s, r) => s + r.ms, 0);
  return rows.map((r) => `${r.language} ${pct(total ? r.ms / total : 0)}`).join(", ");
}

/** Deterministic, compact summary of the owner's taste. Stable for a given data state and day so it caches as a prompt prefix. */
export function buildTasteProfile(db: Db, { timezone, weekendDays }: Locale, now: number): string {
  const today = localTime(now, timezone).day;
  const all = overview(db, { range: {} });
  if (all.plays === 0) return "# Taste profile\n\nNo listening history yet.";
  const lines: string[] = [`# Taste profile (as of ${today}, local time ${timezone})`, ""];
  const deviceShares = devices(db, { range: {}, period: "year" })
    .totals.slice(0, 3)
    .map((d) => `${d.device} ${pct(d.share)}`)
    .join(", ");
  lines.push(
    "## Summary",
    `History ${all.firstPlayed?.slice(0, 10)} to ${all.lastPlayed?.slice(0, 10)}: ${h(all.hours)}, ${all.plays} plays, ${all.uniqueTracks} songs, ${all.uniqueArtists} artists.`,
    `Devices by hours: ${deviceShares}.`,
    "What the owner loves shows in what they come back to: the days they listened to a song, picking it by hand, saving it, keeping it in a playlist. Skips are left out on purpose: the owner mostly shuffles and presses next to look for a song, so a skip says nothing about the song.",
    "",
    "## Eras: top artists by hours per year",
  );
  const firstYear = Number(all.firstPlayed!.slice(0, 4));
  const lastYear = Number(today.slice(0, 4));
  for (let year = firstYear; year <= lastYear; year++) {
    const top = topArtists(db, { range: { from: `${year}-01-01`, to: `${year}-12-31` }, limit: 6 });
    if (top.length) lines.push(`${year}: ${top.map((a) => `${a.artist} ${h(a.hours)}`).join(", ")}`);
  }
  const songLine = (s: { name: string; artist: string; listens: number }) => `${title(s)} (${s.listens})`;
  lines.push(
    "",
    "## Top artists, all time (hours)",
    topArtists(db, { range: {}, limit: 20 })
      .map((a) => `${a.artist} ${h(a.hours)}`)
      .join(", "),
    "",
    "## Top artists, last 90 days (hours)",
    topArtists(db, { range: { from: shiftDay(today, -90) }, limit: 12 })
      .map((a) => `${a.artist} ${Math.round(a.hours * 10) / 10}h`)
      .join(", "),
    "",
    "## Top songs, all time (listens)",
    topTracks(db, { range: {}, limit: 20, sort: "listens" }).map(songLine).join("; "),
    "",
    "## Current rotation, last 30 days (listens)",
    topTracks(db, { range: { from: shiftDay(today, -30) }, limit: 15, sort: "listens" }).map(songLine).join("; "),
    "",
  );

  const catalog = loadCatalog(db, weekendDays);
  const songs = [...catalog.songs.values()];
  const tagged = songs.filter((s) => s.tags).length;
  lines.push(
    `## Tags (LLM-generated, ${tagged} of ${songs.length} songs tagged; energy and valence are 1-5)`,
    `Genres all time: ${tagShares(db, "genres", undefined)}`,
    `Genres last 12 months: ${tagShares(db, "genres", shiftDay(today, -365))}`,
    `Moods last 12 months: ${tagShares(db, "moods", shiftDay(today, -365))}`,
    `Languages: ${languages(db)}`,
    `Energy and valence by time of day, last 12 months: ${moodByBucket(db, shiftDay(today, -365))}`,
    "",
  );

  const loved = (standing: CatalogSong["affinity"]["standing"], limit: number) => songs.filter((s) => s.affinity.standing === standing).sort(byScore).slice(0, limit);
  const lasting = songs.filter((s) => s.affinity.standing === "lasting").sort((a, b) => b.affinity.listenDays - a.affinity.listenDays || a.songKey.localeCompare(b.songKey));
  const since = now - DISCOVERY.days * 86_400_000;
  const kept = songs.filter((s) => s.firstPlayed >= since && s.affinity.listenDays >= DISCOVERY.minListenDays).sort(byScore);
  const finds = encoreFinds(db, { range: {}, timezone, limit: 15 });
  lines.push(
    "## Lanes: the sounds the owner comes back to, by share, with songs that stand for each",
    ...tasteLanes(songs, 9).map((l) => `${l.genre} ${pct(l.share)}${l.styles.length ? ` (${l.styles.join(", ")})` : ""}: ${l.songs.map(title).join("; ")}`),
    "",
    "## Favourites right now (they keep returning to these)",
    loved("current", 40).map(title).join("; ") || "none yet",
    "",
    "## Long-time favourites, not in heavy rotation now (days listened)",
    lasting.slice(0, 25).map((s) => `${title(s)} (${s.affinity.listenDays})`).join("; ") || "none yet",
    "",
    `## New to them in the last ${DISCOVERY.days} days and kept (where their taste is heading)`,
    kept.slice(0, 20).map(title).join("; ") || "none",
    "",
  );

  const blocks = listBlocks(db);
  lines.push(
    "## Blocked by the owner (never suggest)",
    blocks.length ? blocks.map((b) => `${b.kind}: ${b.label}`).join("; ") : "none",
    "",
    "## How past suggestions landed",
    finds.items.length
      ? `New songs encore suggested that the owner took up (listens since): ${finds.items.map((f) => `${title(f)} (${f.listens})`).join("; ")}. Suggest more that sound like these.`
      : "The owner has not taken up a suggested song yet.",
    pickOutcomeSummary(db),
  );
  return lines.join("\n");
}

let cached: { db: Db; key: string; text: string } | null = null;

export function tasteProfile(db: Db, locale: Locale, now: number): string {
  const blocks = db.all<{ n: number; o: number }>(
    sql`select (select count(*) from blocks) as n, (select coalesce(max(state_at), 0) from picks) + (select coalesce(sum(plays_after), 0) from set_items) as o`,
  )[0]!;
  const key = `${localTime(now, locale.timezone).day}:${locale.timezone}:${loadCatalog(db, locale.weekendDays).version}:${blocks.n}:${blocks.o}`;
  if (cached?.db !== db || cached.key !== key) cached = { db, key, text: buildTasteProfile(db, locale, now) };
  return cached.text;
}
