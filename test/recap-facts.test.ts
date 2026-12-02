import { describe, expect, test } from "bun:test";
import { completeFacts, laterFacts, recapFacts } from "../src/digest/facts";
import { normalizeSubgenre } from "../src/tags/subgenre";
import type { TagInput } from "../src/tags/schema";
import { upsertTags } from "../src/tags/service";
import { play, seed, testDb, track, uri } from "./helpers";

const MARCH = { from: "2026-03-01", to: "2026-03-31" };
const tag = (id: string, subgenre: string | null): TagInput => ({ uri: uri(id), genres: ["pop"], subgenre, moods: ["chill"], energy: 3, valence: 3, language: "en", model: "test", confidence: "high" });
const at = (day: string, hour = 20) => `${day}T${String(hour).padStart(2, "0")}:00:00Z`;

describe("later recap facts", () => {
  test("an album counts only once enough of its songs were listened to", () => {
    const db = testDb();
    const songs = ["a1", "a2", "a3", "a4", "b1", "b2", "b3"];
    seed(
      db,
      songs.map((id) => track(id, `Song ${id}`, "Frank Ocean", id.startsWith("a") ? "Blonde" : "Endless")),
      songs.flatMap((id, i) => [play(at("2026-03-02", i), uri(id), 200_000), play(at("2026-03-03", i), uri(id), 200_000)]),
    );

    const facts = laterFacts(db, "monthly", MARCH, ["Frank Ocean"]);

    expect(facts.albums.map((a) => [a.album, a.songs])).toEqual([["Blonde", 4]]);
  });

  test("styles merge spellings, count a style from two songs, and share the tagged hours", () => {
    const db = testDb();
    seed(db, ["s1", "s2", "s3"].map((id) => track(id, id, "Daniel Caesar", "Never Enough")), [
      play(at("2026-03-02"), uri("s1"), 300_000),
      play(at("2026-03-03"), uri("s2"), 100_000),
      play(at("2026-03-04"), uri("s3"), 100_000),
    ]);
    upsertTags(db, [tag("s1", "Alt R&B"), tag("s2", "alternative rnb"), tag("s3", "neo-soul")]);

    const styles = laterFacts(db, "monthly", MARCH, []).styles;

    expect(styles).toEqual({ count: 1, coverage: 1, top: [{ value: "alternative r&b", share: 0.8 }, { value: "neo soul", share: 0.2 }] });
  });

  test("styles are null when nothing in the period is tagged", () => {
    const db = testDb();
    seed(db, [track("s1", "s1", "Joji", null)], [play(at("2026-03-02"), uri("s1"), 200_000)]);

    expect(laterFacts(db, "monthly", MARCH, []).styles).toBeNull();
  });

  test("a year's race gives each top artist its place in every month, none where it had no plays", () => {
    const db = testDb();
    seed(db, [track("m", "m", "Mac Miller", null), track("k", "k", "Kendrick Lamar", null)], [
      play(at("2026-01-05"), uri("m"), 400_000),
      play(at("2026-01-06"), uri("k"), 200_000),
      play(at("2026-02-05"), uri("k"), 200_000),
    ]);

    const race = laterFacts(db, "yearly", { from: "2026-01-01", to: "2026-12-31" }, ["Mac Miller", "Kendrick Lamar"]).race;

    expect(race).toEqual({ months: ["2026-01", "2026-02"], artists: [{ artist: "Mac Miller", ranks: [1, null] }, { artist: "Kendrick Lamar", ranks: [2, 1] }] });
  });

  test("days name the first song, the day with the most first listens, and a song on repeat from five listens", () => {
    const db = testDb();
    seed(db, ["x", "y", "z"].map((id) => track(id, `Song ${id}`, "Joji", null)), [
      play(at("2026-02-27"), uri("y"), 200_000),
      play(at("2026-03-01", 9), uri("x"), 200_000),
      ...Array.from({ length: 5 }, (_, i) => play(at("2026-03-02", 10 + i), uri("y"), 200_000)),
      play(at("2026-03-03"), uri("z"), 200_000),
      play(at("2026-03-03", 21), uri("x"), 10_000),
    ]);

    const days = laterFacts(db, "monthly", MARCH, []).days!;

    expect([days.first?.song.name, days.discovery, days.loop && [days.loop.day, days.loop.listens, days.loop.song.name]]).toEqual([
      "Song x",
      { day: "2026-03-01", songs: 1 },
      ["2026-03-02", 5, "Song y"],
    ]);
  });

  test("a stored recap without the later facts gains them; a complete one is left alone", () => {
    const db = testDb();
    seed(db, [track("s1", "s1", "Joji", "Nectar")], [play(at("2026-03-02"), uri("s1"), 200_000)]);
    const full = recapFacts(db, "monthly", { ...MARCH, inProgress: false }, null);
    const { albums: _a, styles: _s, race: _r, days: _d, ...stored } = full;

    expect([completeFacts(db, "monthly", stored)?.days?.first?.song.name, completeFacts(db, "monthly", full)]).toEqual(["s1", null]);
  });
});

describe("subgenre spellings", () => {
  test("one key per style, whatever the tagger wrote", () => {
    expect(["Alt R&B", "alternative  rnb", "Neo-Soul", "Hip-Hop", "  ", "UK rap"].map(normalizeSubgenre)).toEqual(["alternative r&b", "alternative r&b", "neo soul", "hip hop", null, "uk rap"]);
  });
});
