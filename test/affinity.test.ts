import { describe, expect, test } from "bun:test";
import { affinities, momentFit, momentScore, NO_AFFINITY, type ListenTimes } from "../src/analytics/affinity";
import { savedTracks } from "../src/db/schema";
import { loadCatalog } from "../src/library/catalog";
import { songKey } from "../src/plays/song";
import { tasteLanes } from "../src/taste/lanes";
import { tasteProfile } from "../src/taste/profile";
import { play, seed, testDb, track, TZ, uri, WEEKEND } from "./helpers";
import { featureCtx, seedLibrary } from "./llmFakes";

const key = (name: string) => songKey(name, name);
const day = (d: number, hour = 10) => `2026-01-${String(d).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00Z`;

describe("affinity", () => {
  test("days listened count, recent ones more; skips count for nothing either way", () => {
    const db = testDb();
    const songs = ["Recent", "Early", "OneDay", "Skipped"];
    seed(db, songs.map((s) => track(s, s, s, null, { durationMs: 200_000 })), [
      ...[28, 29, 30].map((d) => play(day(d), uri("Recent"), 200_000)),
      ...Array.from({ length: 9 }, (_, i) => play(day(20 + i, 5), uri("Recent"), 5_000, { skipped: true, reasonEnd: "fwdbtn" })),
      ...[1, 2, 3].map((d) => play(day(d), uri("Early"), 200_000)),
      ...[8, 9, 10].map((h) => play(day(30, h), uri("OneDay"), 200_000)),
      play(day(30, 5), uri("Skipped"), 5_000, { skipped: true, reasonEnd: "fwdbtn" }),
    ]);

    const scores = affinities(db);
    const score = (name: string) => scores.get(key(name))?.score ?? 0;

    expect(score("Recent")).toBeGreaterThan(score("Early"));
    expect(score("Early")).toBeGreaterThan(score("OneDay"));
    expect(scores.get(key("OneDay"))).toMatchObject({ listenDays: 1, standing: "light" });
    expect(score("Skipped")).toBe(0);
  });

  test("a hand-picked play and a save raise a song above one only heard", () => {
    const db = testDb();
    seed(db, ["Heard", "Chosen", "Saved"].map((s) => track(s, s, s, null, { durationMs: 200_000 })), [
      play(day(30), uri("Heard"), 200_000, { reasonStart: "trackdone" }),
      play(day(30), uri("Chosen"), 200_000, { reasonStart: "clickrow" }),
      play(day(30), uri("Saved"), 200_000, { reasonStart: "trackdone" }),
    ]);
    db.insert(savedTracks).values({ uri: uri("Saved"), addedAt: 0, syncedAt: 0 }).run();

    const scores = affinities(db);

    expect(["Heard", "Chosen", "Saved"].map((s) => scores.get(key(s))!.score)).toEqual([1, 2, 1.5]);
    expect(scores.get(key("Saved"))!.saved).toBe(true);
  });
});

describe("fit to a moment", () => {
  const all: ListenTimes = { listens: 100, hourBucket: { night: 25, evening: 75 }, dayType: {} };
  const night: ListenTimes = { listens: 20, hourBucket: { night: 20 }, dayType: {} };
  const evening: ListenTimes = { listens: 20, hourBucket: { evening: 20 }, dayType: {} };

  test("a song heard mostly at night fits the night, and an unheard one is neutral", () => {
    expect(momentFit(night, all, { hourBucket: "night" })).toBe(1);
    expect(momentFit(evening, all, { hourBucket: "night" })).toBeLessThan(0.5);
    expect(momentFit({ listens: 0, hourBucket: {}, dayType: {} }, all, { hourBucket: "night" })).toBe(0.5);
  });

  test("two listens at night do not make a night song", () => {
    expect(momentFit({ listens: 2, hourBucket: { night: 2 }, dayType: {} }, all, { hourBucket: "night" })).toBeLessThan(1);
  });

  test("the moment orders songs loved equally, and does not lift one barely played over a favourite", () => {
    const at = (times: ListenTimes, score: number) => momentScore({ ...times, affinity: { ...NO_AFFINITY, score } }, all, { hourBucket: "night" });
    expect(at(night, 5)).toBeGreaterThan(at(evening, 5));
    expect(at(evening, 20)).toBeGreaterThan(at(night, 2));
  });
});

describe("taste for the model", () => {
  test("lanes follow what the owner comes back to, one song per artist", () => {
    const { db } = featureCtx(null);
    seedLibrary(db);
    const lanes = tasteLanes(loadCatalog(db, WEEKEND).songs.values(), 5);
    expect(lanes.map((l) => l.genre)).toEqual(["hip-hop"]);
    expect(lanes[0]!.share).toBe(1);
    expect(lanes[0]!.songs).toHaveLength(1);
  });

  test("the profile names favourites and carries no skip rate", () => {
    const { db } = featureCtx(null);
    seedLibrary(db);
    const profile = tasteProfile(db, { timezone: TZ, weekendDays: WEEKEND }, Date.parse("2026-02-01T10:00:00Z"));
    expect(profile).toContain("## Favourites right now (they keep returning to these)\nWoods - Mac Miller; Surf - Mac Miller");
    expect(profile).not.toMatch(/skip rate|\d% skipped|skips \d/i);
  });
});
