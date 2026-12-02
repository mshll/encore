import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { hours, LISTEN, MS, MUSIC, musicWhere, periodExpr, rate, type Period, type Range } from "./common";

const TAGGED = sql.raw("plays p join tracks t on t.uri = p.track_uri join track_tags tg on tg.song_key = t.song_key");

function bySeries(db: Db, column: "genres" | "moods", range: Range, period: Period) {
  const rows = db.all<{ period: string; value: string; ms: number; plays: number }>(sql`
    select ${periodExpr(period)} as period, j.value as value, sum(${MS}) as ms, count(*) as plays
    from ${TAGGED}, json_each(tg.${sql.raw(column)}) j
    where ${musicWhere(range)} group by period, j.value order by period, j.value`);
  const totals = new Map<string, { ms: number; plays: number }>();
  for (const r of rows) {
    const t = totals.get(r.value) ?? { ms: 0, plays: 0 };
    t.ms += r.ms;
    t.plays += r.plays;
    totals.set(r.value, t);
  }
  return {
    period,
    coverage: tagCoverage(db, range),
    totals: [...totals.entries()].map(([value, t]) => ({ value, hours: hours(t.ms), plays: t.plays })).sort((a, b) => b.hours - a.hours),
    series: rows.map((r) => ({ period: r.period, value: r.value, hours: hours(r.ms), plays: r.plays })),
  };
}

function tagCoverage(db: Db, range: Range) {
  const row = db.all<{ ms: number | null; tagged_ms: number | null }>(sql`
    select sum(${MS}) as ms, sum(case when tg.song_key is not null then ${MS} else 0 end) as tagged_ms
    from ${MUSIC} left join track_tags tg on tg.song_key = t.song_key where ${musicWhere(range)}`)[0]!;
  return { hoursTagged: hours(row.tagged_ms ?? 0), hoursTotal: hours(row.ms ?? 0), share: rate(row.tagged_ms ?? 0, row.ms ?? 0) };
}

/** Each genre's or mood's share (0 to 1) of the range's tagged hours. A song with two tags counts toward both. */
export function tagShares(db: Db, column: "genres" | "moods", range: Range): Map<string, number> {
  const rows = db.all<{ value: string; ms: number }>(sql`
    select j.value as value, sum(${MS}) as ms from ${TAGGED}, json_each(tg.${sql.raw(column)}) j
    where ${musicWhere(range)} group by j.value`);
  const total = db.all<{ ms: number | null }>(sql`select sum(${MS}) as ms from ${TAGGED} where ${musicWhere(range)}`)[0]?.ms ?? 0;
  return new Map(rows.map((r) => [r.value, total ? r.ms / total : 0]));
}

export const genreSeries =(db: Db, { range, period }: { range: Range; period: Period }) => bySeries(db, "genres", range, period);
export const moodSeries = (db: Db, { range, period }: { range: Range; period: Period }) => bySeries(db, "moods", range, period);

/**
 * An hour is judged once it has listens on `minDays` days. It stands out when it is `minDifference` or more from the range's
 * average and `minZ` standard errors away. The error is taken over days, not listens, because one day's songs run alike:
 * with hours shuffled across days on the owner's history, an error counted per listen let chance make an hour stand out.
 */
export const ENERGY_RULES = { minDays: 20, minDifference: 0.25, minZ: 3, minJudgedHours: 12 } as const;

export type EnergyVerdict = "varies" | "level" | "unknown";

type EnergyBlock = { hour: number; energy: number; listens: number };

export function energyVerdict(blocks: EnergyBlock[], rules = ENERGY_RULES) {
  const sum = new Array<number>(24).fill(0);
  const listens = new Array<number>(24).fill(0);
  const days = new Array<number>(24).fill(0);
  for (const b of blocks) {
    sum[b.hour]! += b.energy;
    listens[b.hour]! += b.listens;
    days[b.hour]!++;
  }
  const total = listens.reduce((a, n) => a + n, 0);
  const average = total > 0 ? sum.reduce((a, s) => a + s, 0) / total : null;
  const spread = new Array<number>(24).fill(0);
  for (const b of blocks) spread[b.hour]! += (b.energy - b.listens * (sum[b.hour]! / listens[b.hour]!)) ** 2;
  const hours = Array.from({ length: 24 }, (_, hour) => {
    if (average === null || days[hour]! < rules.minDays) return { hour, days: days[hour]!, difference: null, standsOut: false };
    const difference = sum[hour]! / listens[hour]! - average;
    const error = Math.sqrt(spread[hour]!) / listens[hour]!;
    const standsOut = Math.abs(difference) >= rules.minDifference && Math.abs(difference) >= rules.minZ * error;
    return { hour, days: days[hour]!, difference: Math.round(difference * 100) / 100, standsOut };
  });
  const judged = hours.filter((h) => h.difference !== null).length;
  const verdict: EnergyVerdict = hours.some((h) => h.standsOut) ? "varies" : judged >= rules.minJudgedHours ? "level" : "unknown";
  return { average: average === null ? null : Math.round(average * 100) / 100, verdict, hours };
}

export function energyByHour(db: Db, { range }: { range: Range }) {
  const rows = db.all<{ hour: number; energy: number; valence: number; listens: number }>(sql`
    select p.hour, avg(tg.energy) as energy, avg(tg.valence) as valence, count(*) as listens
    from ${TAGGED} where ${musicWhere(range)} and ${LISTEN}
    group by p.hour`);
  const blocks = db.all<EnergyBlock>(sql`
    select p.hour, sum(tg.energy) as energy, count(*) as listens
    from ${TAGGED} where ${musicWhere(range)} and ${LISTEN}
    group by p.day, p.hour`);
  const judged = energyVerdict(blocks);
  return {
    coverage: tagCoverage(db, range),
    average: judged.average,
    verdict: judged.verdict,
    rules: ENERGY_RULES,
    hours: Array.from({ length: 24 }, (_, hour) => {
      const r = rows.find((x) => x.hour === hour);
      const h = judged.hours[hour]!;
      return {
        hour,
        energy: r ? Math.round(r.energy * 100) / 100 : null,
        valence: r ? Math.round(r.valence * 100) / 100 : null,
        listens: r?.listens ?? 0,
        days: h.days,
        difference: h.difference,
        standsOut: h.standsOut,
      };
    }),
  };
}
