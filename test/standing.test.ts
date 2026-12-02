import { describe, expect, test } from "bun:test";
import { hours as h } from "../src/analytics/common";
import { albumPage, artistPage, trackPage } from "../src/analytics/entities";
import { songKey } from "../src/plays/song";
import { play, seed, testDb, track, uri, WEEKEND } from "./helpers";

const page = { range: {}, period: "month" as const, weekendDays: WEEKEND };

function fixture() {
  const db = testDb();
  seed(
    db,
    [
      track("a", "Song A", "Artist X", "Album 1"),
      track("b", "Song B", "Artist Y", "Album 1"),
      track("c", "Song C", "Artist Z", "Album 3"),
      track("d", "Song D", "Artist W", "Album 4"),
      track("e", "Song E", "Artist X", "Album 1"),
    ],
    [
      play("2026-01-05T10:00:00Z", uri("a"), 200_000),
      play("2026-01-06T10:00:00Z", uri("a"), 200_000),
      play("2026-03-01T10:00:00Z", uri("a"), 100_000),
      play("2026-01-07T10:00:00Z", uri("b"), 600_000),
      play("2026-02-10T10:00:00Z", uri("c"), 50_000),
      play("2026-01-08T10:00:00Z", uri("d"), 40_000),
      play("2026-01-09T10:00:00Z", uri("d"), 40_000),
      play("2026-01-10T10:00:00Z", uri("d"), 40_000),
      play("2026-01-11T10:00:00Z", uri("e"), 10_000),
    ],
  );
  return db;
}

describe("entity standing", () => {
  test("artist: all-time rank by hours, share, peak month, lifetime first and last play, monthly rank with gaps", () => {
    const db = fixture();

    const standing = artistPage(db, { ...page, range: { from: "2026-03-01" }, artist: "Artist X" })!.standing;

    expect(standing).toEqual({
      rank: 2,
      share: 510_000 / 1_280_000,
      firstPlayed: "2026-01-05T10:00:00.000Z",
      lastPlayed: "2026-03-01T10:00:00.000Z",
      peakMonth: { month: "2026-01", hours: h(410_000) },
      months: [
        { month: "2026-01", rank: 2, hours: h(410_000), listens: 2 },
        { month: "2026-02", rank: null, hours: 0, listens: 0 },
        { month: "2026-03", rank: 1, hours: h(100_000), listens: 1 },
      ],
    });
  });

  test("songs rank by listens, and tied songs share the better rank", () => {
    const db = fixture();

    const ranks = [
      ["Song A", "Artist X"],
      ["Song D", "Artist W"],
      ["Song B", "Artist Y"],
    ].map(([name, artist]) => trackPage(db, { ...page, songKey: songKey(name!, artist!) })!.standing.rank);

    expect(ranks).toEqual([1, 1, 3]);
  });

  test("a song with plays but no listens has no rank, all time or in its month", () => {
    const db = fixture();

    const standing = trackPage(db, { ...page, songKey: songKey("Song E", "Artist X") })!.standing;

    expect([standing.rank, standing.months[0]]).toEqual([null, { month: "2026-01", rank: null, hours: h(10_000), listens: 0 }]);
  });

  test("the series runs on to the last month of all listening, so a trailing absence is a gap", () => {
    const db = fixture();

    const months = artistPage(db, { ...page, artist: "Artist Y" })!.standing.months;

    expect(months.map((m) => [m.month, m.rank])).toEqual([
      ["2026-01", 1],
      ["2026-02", null],
      ["2026-03", null],
    ]);
  });

  test("albums rank by hours among albums of every artist, keyed by artist and album", () => {
    const db = fixture();

    const standing = albumPage(db, { ...page, artist: "Artist X", album: "Album 1" })!.standing;

    expect([standing.rank, standing.share]).toEqual([2, 510_000 / 1_280_000]);
  });

  test("an album's share counts plays with no album in the whole, but never ranks them as an album", () => {
    const db = testDb();
    seed(
      db,
      [track("a", "Song A", "Artist X", "Album 1"), track("n", "Loose", "Artist X", null)],
      [play("2026-01-05T10:00:00Z", uri("a"), 100_000), play("2026-01-06T10:00:00Z", uri("n"), 300_000)],
    );

    const standing = albumPage(db, { ...page, artist: "Artist X", album: "Album 1" })!.standing;

    expect([standing.rank, standing.share]).toEqual([1, 0.25]);
  });

  test("the peak month tie goes to the earlier month", () => {
    const db = testDb();
    seed(db, [track("a", "Song A", "Artist X", null)], [play("2026-01-05T10:00:00Z", uri("a"), 60_000), play("2026-02-05T10:00:00Z", uri("a"), 60_000)]);

    const standing = artistPage(db, { ...page, artist: "Artist X" })!.standing;

    expect(standing.peakMonth).toEqual({ month: "2026-01", hours: h(60_000) });
  });

  test("an entity with no plays has no page", () => {
    const db = fixture();

    const pages = [artistPage(db, { ...page, artist: "Nobody" }), trackPage(db, { ...page, songKey: "nothing|nobody" })];

    expect(pages).toEqual([null, null]);
  });
});

describe("artist top songs", () => {
  test("rank by listens, with hours breaking a tie", () => {
    const db = testDb();
    seed(
      db,
      [track("a", "Long", "Artist X", null), track("b", "Often", "Artist X", null), track("c", "Short", "Artist X", null)],
      [
        play("2026-01-05T10:00:00Z", uri("a"), 900_000),
        play("2026-01-05T11:00:00Z", uri("b"), 40_000),
        play("2026-01-05T12:00:00Z", uri("b"), 40_000),
        play("2026-01-05T13:00:00Z", uri("c"), 35_000),
      ],
    );

    const tracks = artistPage(db, { ...page, artist: "Artist X" })!.tracks;

    expect(tracks.map((t) => t.name)).toEqual(["Often", "Long", "Short"]);
  });
});
