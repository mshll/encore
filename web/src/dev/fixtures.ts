/*
  Dev only (imported behind import.meta.env.DEV, absent from the production bundle).
  Feeds every state through the real data path by wrapping fetch for /api requests:

    ?fixture=loading  every API read hangs
    ?fixture=error    every API read answers 500
    ?fixture=empty    a range with no plays
    ?fixture=new      a fresh install: nothing imported yet, setup not complete
    ?fixture=worst    real data bent to the limits: long names, huge counts, one-row lists, broken art, long Ask and set threads,
                      a spent Claude budget, an unreadable stored key, long library plans, playlists and songs,
                      a finished setup
    ?fixture=untagged plays but no tagged songs (Patterns: Taste)
    ?player=playing   a fake track and queue; player controls answer ok without calling Spotify (with ?fixture=worst, the longest names)
    ?dj=active        a DJ session playing from the newest set; starting and stopping one answer ok without calling Spotify
    ?run=running      every Claude run (picks, sets, ask) is working: resumes on load, streams steps, never ends (Ask: one visual,
                      text up to a block whose visual has not arrived, which holds its place)
    ?run=starting     starting a run hangs before the server answers
    ?run=done         a started run streams steps, then finishes with real data from the database (Ask: two visuals built from
                      real stats stream before the text that places them; Library with no Claude plan: a conversation answered
                      here, holding the messages sent, its plan the first open one)
    ?run=failed       a started run streams steps, then fails (llm_failed)
    ?run=budget       the monthly Claude cap is spent (status and the run answer 402)
    ?run=unconfigured Claude has no API key (status and the run answer 503)
    ?run=paused       Spotify calls are paused (status and the run answer 503 spotify_paused)
    Every run fixture answers POSTs itself: no Claude call, no Spotify call.
    ?settings=env     every setting is set by an env var, none saved in the dashboard yet
    ?settings=stored  every setting is set by an env var and also saved in the dashboard
    ?settings=mixed   Spotify, locale and Claude settings are set by env vars, the rest are not; no SECRETS_KEY
    Settings fixtures answer POST /api/settings/adopt-env themselves: nothing is written.
    ?history=before   "Ignore plays before": 269 plays before any date; applying answers success
    ?history=none     no plays before any date; applying only saves
    ?history=slow     the count of plays before a date never answers
    ?history=failed   applying fails: the database snapshot could not be written
    ?history=env      HISTORY_START sets 2024-01-01 and 269 plays before it are still stored
    History fixtures answer GET and POST /api/settings/history-start and GET /api/settings themselves: nothing is written.
    ?living=connected  For you, Playlists: Spotify connected with every permission, real playlists from the database
    ?living=first      every playlist off (first use)
    ?living=fresh      Most played lately is on but not in Spotify yet
    ?living=deferred   Most played lately waits because it is playing
    ?living=failed     Most played lately: the last refresh failed
    ?living=empty      Most played lately has nothing new; This month in past years has nothing at all
    ?living=removed    Forgotten favourites was deleted in Spotify
    ?living=scope      Spotify connected without permission to change playlists
    ?living=refreshing switching on or off and Refresh now never answer
    ?living=kept       every playlist is on and kept in Spotify, updated two days ago
    ?living=rules      two rule playlists after the built-ins (one on, frozen and in Spotify with a long name; one off), built from
                       Most played lately's songs; their pages, edit form and preview read real data, nothing is saved
    ?sets=constraints  the newest set has every limit set (2 per artist, 1 per album, 4 new songs, two artists and a song left out);
                       saving limits answers here, nothing is written
    Living fixtures answer PATCH /api/living/:kind and POST /api/living/:kind/refresh themselves: nothing is written, no Spotify call.
    ?library=apply       Spotify reads as connected; Apply and Undo are answered here and the batch runs for about 6 s, then ends
    ?library=running     the newest open plan has an apply in progress (5 of its songs done)
    ?library=done        it was applied a minute ago, 2 songs skipped as stale, Undo offered
    ?library=partial     Spotify stopped part way: some songs applied, the rest not, Undo offered
    ?library=failed      nothing was applied
    ?library=undoing     its undo is in progress
    ?library=undofailed  its undo stopped part way
    ?library=undone      it was applied, then undone
    ?library=disconnected Spotify reads as not connected (applying answers 409 spotify_not_connected)
    ?library=unsynced    the library has never synced
    Library fixtures answer the batch routes and Apply/Undo themselves: no Spotify call, nothing written.
    ?ask=empty        the chat demo's answer (9001): every chart in it has nothing in it (series at zero, ranked and compare rows gone)
    ?picks=none       this week has no picks yet (Home, For you, Weekly picks)
    ?playlists=saved  For you, From your recaps: three period playlists, one saved from a recap, one kept when a year ended, one with no cover
    ?week=quiet       Home, This week: nothing played yet this week (the usual stays)
    ?week=first       Home, This week: the history starts this week, so there is no usual to compare with
    ?moments=all|none Home, This week: a moment of every kind (record, milestone, new artists, streak, comeback; Home shows the
                      first three), or none
    ?ai=on|none       /api/status reads AI as set up, or not (what Home and the shell show; nothing calls a provider)
    ?chat=demo        the chat: a history in every group (Today, Yesterday, This week, Older) and one conversation (9001) with
                      every card (an answer with visuals, a set, a rule draft, a plan, songs to play), attached to the newest set;
                      rename, delete and Change answer themselves (with ?fixture=worst, the longest names)
    ?chat=empty       the chat's history holds nothing
                      With a ?run= fixture, a chat message streams its task, steps and an answer, then lands on conversation 9001.
    ?fail=stats/timeseries,living  every GET under each listed /api/ path answers 500, the rest stay real (one block's failed load;
                      Home: stats/week, stats/moments, stats/on-repeat, history, stats/overview, stats/timeseries,
                      stats/on-this-day, stats/top, living)
    ?recap=none       Recaps: every period has no recap yet (Write the recap)
    ?recap=facts      every recap has the numbers alone: no Claude lines
    ?recap=first      the history starts inside the period: nothing earlier to compare with
    ?recap=quiet      almost no listening in the period
    ?recap=spotify    Spotify connected: the period's songs can be played and saved (saving answers itself, nothing is sent)
    ?recap=saved      Spotify connected and the period's playlist already saved
    Recap fixtures bend real periods from the database; ?fixture=worst bends them to long, non-Latin names and broken art.
    With a ?run= fixture, Write the recap answers itself: no Claude call.

  The choice sticks for the tab (sessionStorage) so in-app navigation keeps it; ?fixture=off clears it.
*/

type Json = Record<string, unknown>;

const params = new URLSearchParams(location.search);
for (const key of ["fixture", "player", "run", "dj", "settings", "history", "living", "library", "recap", "ask", "week", "moments", "ai", "picks", "playlists", "sets", "fail", "chat"]) {
  const value = params.get(key);
  if (value === "off") sessionStorage.removeItem(`encore-${key}`);
  else if (value) sessionStorage.setItem(`encore-${key}`, value);
}
const fixture = sessionStorage.getItem("encore-fixture");
const player = sessionStorage.getItem("encore-player");
const run = sessionStorage.getItem("encore-run");
const dj = sessionStorage.getItem("encore-dj");
const settingsFixture = sessionStorage.getItem("encore-settings");
const historyFixture = sessionStorage.getItem("encore-history");
const livingFixture = sessionStorage.getItem("encore-living");
const libraryFixture = sessionStorage.getItem("encore-library");
const recapFixture = sessionStorage.getItem("encore-recap");
const askFixture = sessionStorage.getItem("encore-ask");
const weekFixture = sessionStorage.getItem("encore-week");
const momentsFixture = sessionStorage.getItem("encore-moments");
const aiFixture = sessionStorage.getItem("encore-ai");
const picksFixture = sessionStorage.getItem("encore-picks");
const playlistsFixture = sessionStorage.getItem("encore-playlists");
const setsFixture = sessionStorage.getItem("encore-sets");
const chatFixture = sessionStorage.getItem("encore-chat");
const failing = (sessionStorage.getItem("encore-fail") ?? "").split(",").filter(Boolean);

const SAVED_PLAYLISTS = [
  { kind: "monthly", key: "2026-10", label: "October 2026", url: "https://open.spotify.com/", source: "recap", savedAt: "2026-11-02T09:00:00.000Z", songs: 25, coverUrl: "/api/digests/periods/monthly/2026-10/cover" },
  { kind: "yearly", key: "2025", label: "2025", url: "https://open.spotify.com/", source: "living", savedAt: "2026-01-01T08:00:00.000Z", songs: 50, coverUrl: "/api/digests/periods/yearly/2025/cover" },
  { kind: "weekly", key: "2026-08-13", label: "7 – 13 Aug 2026", url: "https://open.spotify.com/", source: "recap", savedAt: "2026-08-14T09:00:00.000Z", songs: 0, coverUrl: null },
];

/** For you's own fixtures: no picks this week, and saved period playlists. Nothing is written. */
async function forYouAnswer(path: string): Promise<Response | null> {
  if (picksFixture === "none" && path === "/api/picks") {
    const body = (await (await realFetch(path)).json()) as Json;
    return json({ ...body, picks: [] });
  }
  if (playlistsFixture === "saved" && path === "/api/digests/playlists") return json({ items: SAVED_PLAYLISTS });
  return null;
}

const LONG_ARTIST = "Bùi Thị Xuân Hương and the Extraordinarily Long-Named Orchestra of Hồ Chí Minh City";
const LONG_SONG = "Somewhere Only We Know (Live at the Royal Albert Hall, 14 February 2004) [2024 Remaster]";
const LONG_ALBUM = "สวัสดีครับ: The Complete Recordings, Volume One Through Seventeen (Deluxe Anniversary Edition)";
/** An image that fails to decode: exercises the artwork fallback without a network request. */
const BROKEN_ART = "data:image/png;base64,AAAA";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const SPLIT_PARAMS = { params: { minPlays: 8, minContextPlays: 5, keeperBelow: 0.25, skippedEverywhereAtLeast: 0.75, worksAtMost: 1 / 3, failsAtLeast: 2 / 3 } };

const ZERO_STATS = { hours: 0, plays: 0, listens: 0, skips: 0, skipRate: null, earlySkips: 0, firstPlayed: null, lastPlayed: null };

function quietWeek(usual: Json | null): Json {
  const days = Array.from({ length: 7 }, (_, i) => ({ day: `2026-11-${13 + i}`, hours: i <= 2 ? 0 : null, usual: usual ? 1.2 : null }));
  return { from: "2026-11-13", to: "2026-11-19", today: "2026-11-15", hours: 0, plays: 0, listens: 0, usual, topArtist: null, topTrack: null, days, repeats: { listens: 0, repeats: 0, share: null } };
}

/** This week bent: nothing played yet (`quiet`), or no earlier weeks to compare with (`first`). */
async function weekAnswer(path: string): Promise<Response | null> {
  if (path !== "/api/stats/week") return null;
  const body = (await (await realFetch(path)).json()) as Json;
  if (weekFixture === "first") return json({ ...body, usual: null, days: (body.days as Json[]).map((d) => ({ ...d, usual: null })) });
  const quiet = quietWeek(body.usual as Json | null);
  return json({ ...body, ...quiet, from: body.from, to: body.to, today: body.today, days: (body.days as Json[]).map((d) => ({ ...d, hours: d.hours === null ? null : 0 })) });
}

const COMEBACK_RULES = { gapMonths: 6, floorHours: 0.25, beforeHours: 3, sinceHours: 1, activeMonthHours: 1 };

function emptyFor(path: string, isNew: boolean): unknown {
  if (path === "/api/stats/overview")
    return { ...ZERO_STATS, uniqueTracks: 0, uniqueArtists: 0, shuffleRate: null, topArtist: null, topTrack: null, firstPlayed: isNew ? null : "2021-05-16T06:56:32.000Z" };
  if (path === "/api/stats/timeseries") return { period: "day", points: [] };
  if (path === "/api/stats/week") return quietWeek(isNew ? null : { hours: 8.2, plays: 180, listens: 121, weeks: 4 });
  if (path.startsWith("/api/stats/top/")) return { items: [] };
  if (path === "/api/stats/clock") return { cells: Array.from({ length: 168 }, (_, i) => ({ weekday: Math.floor(i / 24) + 1, hour: i % 24, hours: 0, plays: 0 })) };
  if (path === "/api/stats/on-this-day") return { date: "2026-11-14", years: [] };
  if (path === "/api/history") return { total: 0, limit: 200, offset: 0, items: [] };
  if (path === "/api/stats/forgotten") return { days: 180, minListens: 10, asOf: "2026-11-14T00:00:00.000Z", items: [] };
  if (path === "/api/search") return { artists: [], songs: [], albums: [] };
  if (path === "/api/radar") return { artists: 0, withId: 0, checkedRecently: 0, unseenNew: 0, lastRunAt: null, items: [] };
  if (path === "/api/digests") return { items: [] };
  if (path === "/api/picks") return { week: "2026-11-09", picks: [], stats: { settled: 0, played: 0, hits: 0, hitRate: null }, playlist: null };
  if (path === "/api/picks/weeks") return { items: [] };
  if (path === "/api/blocks") return { items: [] };
  if (path === "/api/sets") return { items: [], total: 0, limit: 100, offset: 0 };
  if (path === "/api/stats/eras") return { months: [], series: [], artists: [] };
  if (path === "/api/stats/skips")
    return {
      minPlays: 10,
      summary: { plays: 0, skips: 0, skipRate: null, earlySkips: 0, outcomes: { through: 0, early: 0, midway: 0, interrupted: 0, unknown: 0 } },
      mostSkippedTracks: [],
      mostSkippedArtists: [],
      earlySkips: [],
      neverSkipped: [],
      profile: { hourBucket: [], dayType: [], shuffle: [], device: [], startMode: [] },
    };
  if (path === "/api/stats/skips/split") return { ...SPLIT_PARAMS, eligibleSongs: 0, counts: { keeper: 0, wrong_moment: 0, skipped_everywhere: 0, mixed: 0 }, songs: [] };
  if (path === "/api/stats/trips") return { homeCountry: "KW", trips: [] };
  if (path === "/api/stats/devices") return { period: "year", totals: [], series: [] };
  if (path === "/api/stats/moments") return { items: [] };
  if (path === "/api/stats/on-repeat") return { rules: { recentDays: 14, baselineDays: 182, minListens: 5, lift: 2 }, from: "2026-11-02", to: "2026-11-15", items: [] };
  if (path === "/api/stats/discovery") return { historyStart: isNew ? null : "2021-05-16", months: [], totals: { hours: 0, newHours: 0, newShare: null, newArtists: 0, newSongs: 0 } };
  if (path === "/api/stats/comebacks") return { rules: COMEBACK_RULES, items: [] };
  if (path === "/api/stats/loyalty") return { rules: { floorHours: 2, minYears: 2 }, years: [], items: [] };
  if (path === "/api/stats/streaks") return { today: "2026-11-14", current: null, longest: null, artists: [] };
  if (path === "/api/stats/records") return { sessionGapMinutes: 15, day: null, week: null, month: null, songDay: null, session: null };
  if (path === "/api/stats/milestones") return { thresholds: { songListens: [10], artistHours: [10], totalHours: [100] }, items: [] };
  if (path === "/api/stats/decades") return { decades: [], listeningAge: null, coverage: { hoursDated: 0, hoursTotal: 0, share: null, playsShare: null } };
  if (path === "/api/stats/podcasts") return { hours: 0, plays: 0, shows: [], recent: [] };
  if (path === "/api/stats/tags/genres" || path === "/api/stats/tags/moods") return { period: "month", coverage: { hoursTagged: 0, hoursTotal: 0, share: null }, totals: [], series: [] };
  if (path === "/api/stats/tags/energy") return noEnergy({ hoursTagged: 0, hoursTotal: 0, share: null });
  if (path === "/api/tags/pending") return { items: [], total: 0, limit: 1, offset: 0 };
  if (path === "/api/library/batches" || path === "/api/library/plans" || path === "/api/library/standing" || path === "/api/blocks") return { items: [] };
  if (path === "/api/library/analysis") return unsyncedLibrary(isNew);
  return emptyMoreStats(path, isNew);
}

const ENERGY_RULES = { minDays: 20, minDifference: 0.25, minZ: 3, minJudgedHours: 12 };

function noEnergy(coverage: Json) {
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, energy: null, valence: null, listens: 0, days: 0, difference: null, standsOut: false }));
  return { coverage, average: null, verdict: "unknown", rules: ENERGY_RULES, hours };
}

/** Every hour far from a 2.74 average, the widest swing the 1 to 5 scale allows at either end. */
function worstEnergy() {
  const hours = Array.from({ length: 24 }, (_, hour) => {
    const difference = hour === 3 ? 2.26 : hour === 15 ? -1.74 : Math.round(Math.sin(hour / 3) * 60) / 100;
    return { hour, energy: 2.74 + difference, valence: 5, listens: 9876543, days: 99999, difference, standsOut: Math.abs(difference) >= 0.25 };
  });
  return { coverage: { hoursTagged: 123456.7, hoursTotal: 123456.7, share: 1 }, average: 2.74, verdict: "varies", rules: ENERGY_RULES, hours };
}

/** More stats (November 2026), empty. */
function emptyMoreStats(path: string, isNew: boolean): unknown {
  if (path === "/api/stats/calendar") return isNew ? { years: [], year: null, days: [] } : { years: [2026], year: 2026, days: [] };
  if (path === "/api/stats/starts") {
    const zero = {
      plays: 0,
      chosen: 0,
      playedOn: 0,
      nextBack: 0,
      other: 0,
      shuffled: 0,
      shares: { chosen: null, playedOn: null, nextBack: null, other: null, shuffled: null },
      skipRates: { chosen: null, playedOn: null, nextBack: null, other: null },
    };
    return { coverage: { plays: 0, counted: 0, share: null }, totals: zero, months: [] };
  }
  if (path === "/api/stats/variety") return { topArtists: 10, averageArtists: null, averageTopShare: null, weeks: [] };
  if (path === "/api/stats/seasonal") return { rules: { artistHours: 1, songListens: 5, ratio: 3, minYears: 2, minMonths: 6 }, artists: [], songs: [] };
  if (path === "/api/stats/rotation") return { rules: { gapDays: 30 }, songs: 0, inRotation: 0, medianDays: null, medianActiveDays: null, buckets: [], longest: [] };
  if (path === "/api/stats/finds") return { suggested: 0, heardBefore: 0, listened: 0, listens: 0, hours: 0, items: [] };
  if (path === "/api/stats/obsessions") return { rules: { windowDays: 7, minListens: 8, ratio: 5, fadeDays: 28, fadeShare: 0.25 }, items: [] };
  if (path === "/api/stats/sessions") return { gapMinutes: 15, count: 0, days: 0, perDay: null, averageMinutes: null, usualStart: null, startHours: Array(24).fill(0), longest: null };
  return null;
}

/** More stats (November 2026) at their limits. */
function worstMoreStats(path: string, body: Json): unknown {
  if (path === "/api/stats/calendar") return { ...body, days: [{ day: `${body.year as number}-01-01`, hours: 23.99, plays: 98765 }] };
  if (path === "/api/stats/starts") {
    const counts = { plays: 9876543, chosen: 9876543, playedOn: 0, nextBack: 0, other: 0, shuffled: 1, shares: { chosen: 1, playedOn: 0, nextBack: 0, other: 0, shuffled: 0 } };
    const skipRates = { chosen: 1, playedOn: null, nextBack: null, other: null };
    return { coverage: { plays: 98765432, counted: 9876543, share: 0.1 }, totals: { ...counts, skipRates }, months: [{ ...counts, month: "2026-11" }] };
  }
  if (path === "/api/stats/variety") return { topArtists: 10, averageArtists: 12345.6, averageTopShare: 1, weeks: [{ week: "2026-11-16", artists: 12345, hours: 167.9, topShare: 1 }] };
  if (path === "/api/stats/seasonal") {
    const years = Array.from({ length: 12 }, (_, i) => 2015 + i);
    const seasons = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, years }));
    return {
      ...body,
      artists: [{ artist: LONG_ARTIST, imageUrl: BROKEN_ART, hours: 98765.4, seasons: seasons.map((s) => ({ ...s, hours: 1 })) }],
      songs: [{ songKey: "worst|worst", uri: "spotify:track:0000000000000000000000", name: LONG_SONG, artist: LONG_ARTIST, albumArtUrl: BROKEN_ART, listens: 1234567, seasons: seasons.map((s) => ({ ...s, listens: 5 })) }],
    };
  }
  if (path === "/api/stats/rotation") {
    const song = { songKey: "worst|worst", uri: "spotify:track:0000000000000000000000", name: LONG_SONG, artist: LONG_ARTIST, albumArtUrl: BROKEN_ART };
    return {
      ...body,
      songs: 1234567,
      inRotation: 1,
      medianDays: 12345,
      buckets: (body.buckets as Json[]).map((b, i) => ({ ...b, songs: i === 0 ? 1234566 : i === 5 ? 1 : 0 })),
      longest: [{ ...song, from: "1992-08-01", to: "2026-11-14", days: 12523, activeDays: 12000, listens: 98765, ongoing: true }],
    };
  }
  if (path === "/api/stats/finds")
    return {
      suggested: 1234567,
      heardBefore: 0,
      listened: 1,
      listens: 98765,
      hours: 9876.5,
      items: [{ songKey: "worst|worst", uri: "spotify:track:0000000000000000000000", name: LONG_SONG, artist: LONG_ARTIST, albumArtUrl: BROKEN_ART, sources: ["picks", "sets", "releases"], suggested: "2026-01-01", listens: 98765, hours: 9876.5, firstListen: "2026-01-02", lastListen: "2026-11-14" }],
    };
  if (path === "/api/stats/obsessions")
    return {
      ...body,
      items: [{ songKey: "worst|worst", uri: "spotify:track:0000000000000000000000", name: LONG_SONG, artist: LONG_ARTIST, albumArtUrl: BROKEN_ART, from: "2025-12-29", to: "2026-01-04", listens: 98765, usualPerWeek: 0, after: 0 }],
    };
  if (path === "/api/stats/sessions")
    return { ...body, count: 1234567, days: 12345, perDay: 99.9, averageMinutes: 1439, usualStart: 23, startHours: Array.from({ length: 24 }, (_, h) => (h === 23 ? 1234567 : 0)), longest: { start: "2026-01-01T00:00:00.000Z", end: "2026-01-01T23:59:00.000Z", day: "2026-01-01", minutes: 1439, hours: 23.98, plays: 98765 } };
  return null;
}

const MOMENT_SONG = { songKey: "loser|tame impala", uri: "spotify:track:7bxaFZ1O3cHkgLKMsdC3xR", name: "Loser", artist: "Tame Impala", albumArtUrl: null };
const MOMENTS: Json[] = [
  { kind: "record", target: "records", record: "songDay", day: "2026-11-15", listens: 25, song: { ...MOMENT_SONG, name: LONG_SONG } },
  { kind: "milestone", target: "records", milestone: { kind: "song", threshold: 25, day: "2026-11-13", song: MOMENT_SONG } },
  { kind: "newArtists", target: "discovery", count: 3, artists: [{ artist: LONG_ARTIST, hours: 1.2, imageUrl: null }] },
  { kind: "streak", target: "records", days: 12, from: "2026-11-04", to: "2026-11-15" },
  { kind: "comeback", target: "discovery", comeback: { artist: "Tame Impala", imageUrl: null, lastBefore: "2025-10-26", returned: "2026-11-14", gapMonths: 9, gapDays: 384, hoursBefore: 5.46, hoursSince: 0.5 } },
];

/** Every name in an answer's visuals at its longest, every image broken. */
function worstAnswer(content: Json): Json {
  const visuals = Object.fromEntries(
    Object.entries(content.visuals as Record<string, Json>).map(([id, v]) => {
      if (v.kind === "ranked")
        return [id, { ...v, title: `${v.title as string}, ${LONG_ALBUM}`, rows: (v.rows as Json[]).map((r, i) => ({ ...r, value: i ? r.value : 1234567, item: { ...(r.item as Json), name: i % 2 ? LONG_ARTIST : LONG_SONG, artist: LONG_ARTIST, art: BROKEN_ART } })) }];
      if (v.kind === "compare") return [id, { ...v, nowLabel: LONG_ALBUM, rows: (v.rows as Json[]).map((r) => ({ ...r, label: LONG_ARTIST })) }];
      return [id, v];
    }),
  );
  return { ...content, visuals };
}

/** Every chart in an answer with nothing in it. */
function emptyAnswer(content: Json): Json {
  const visuals = Object.fromEntries(
    Object.entries(content.visuals as Record<string, Json>).map(([id, v]) => {
      if (v.kind === "series") return [id, { ...v, points: (v.points as Json[]).map((p) => ({ ...p, y: 0 })) }];
      if (v.kind === "ranked" || v.kind === "compare") return [id, { ...v, rows: [] }];
      return [id, v];
    }),
  );
  return { ...content, visuals };
}

function worsen(path: string, body: Json): unknown {
  if (path === "/api/stats/week")
    return {
      ...body,
      hours: 98765.4,
      listens: 1234567,
      usual: { hours: 0.01, plays: 1, listens: 1, weeks: 1 },
      days: (body.days as Json[]).map((d, i) => (i === 0 ? { ...d, hours: 98765.4, usual: 0.01 } : { ...d, usual: 0.01 })),
      repeats: { listens: 1234567, repeats: 1234566, share: 1 },
      topArtist: { artist: LONG_ARTIST, imageUrl: BROKEN_ART, hours: 98765.4, listens: 1234567 },
      topTrack: body.topTrack ? { ...(body.topTrack as Json), name: LONG_SONG, artist: LONG_ARTIST, albumArtUrl: BROKEN_ART, hours: 98765.4 } : null,
    };
  if (path === "/api/stats/overview")
    return {
      ...body,
      hours: 123456.7,
      plays: 9876543,
      listens: 8765432,
      uniqueTracks: 123456,
      uniqueArtists: 54321,
      topArtist: body.topArtist ? { ...(body.topArtist as Json), artist: LONG_ARTIST, imageUrl: null } : null,
    };
  if (path.startsWith("/api/stats/top/")) {
    const items = (body.items as Json[]).slice(0, 2).map((it, i) => ({
      ...it,
      ...(i === 0 ? { artist: LONG_ARTIST, name: LONG_SONG, album: LONG_ALBUM, albumArtUrl: BROKEN_ART, imageUrl: null, hours: 98765.4, plays: 1234567 } : {}),
    }));
    return { items: items.slice(0, path.includes("albums") ? 1 : 2) };
  }
  if (path === "/api/stats/timeseries") return { ...body, points: (body.points as Json[]).slice(-1) };
  if (path === "/api/stats/discovery") return { ...body, months: (body.months as Json[]).slice(-1).map((m) => ({ ...m, newArtists: 123456, newSongs: 1234567, newShare: 1 })) };
  if (path === "/api/stats/discovery/month")
    return {
      ...body,
      artists: (body.artists as Json[]).slice(0, 1).map((a) => ({ ...a, artist: LONG_ARTIST, imageUrl: BROKEN_ART, hours: 98765.4, songs: 1234567 })),
      songs: (body.songs as Json[]).slice(0, 1).map((s) => ({ ...s, name: LONG_SONG, artist: LONG_ARTIST, albumArtUrl: BROKEN_ART, hours: 98765.4 })),
    };
  if (path === "/api/stats/comebacks" || path === "/api/stats/loyalty")
    return { ...body, items: (body.items as Json[]).slice(0, 1).map((a) => ({ ...a, artist: LONG_ARTIST, imageUrl: BROKEN_ART, hoursSince: 98765.4, gapMonths: 123 })) };
  if (path === "/api/stats/streaks")
    return { ...body, current: { days: 12345, from: "1992-08-01", to: "2026-11-14" }, artists: (body.artists as Json[]).slice(0, 1).map((a) => ({ ...a, artist: LONG_ARTIST, imageUrl: BROKEN_ART, days: 12345 })) };
  if (path === "/api/stats/records") {
    const songDay = body.songDay as Json | null;
    return { ...body, day: { day: "2026-01-01", hours: 23.99 }, songDay: songDay && { ...songDay, listens: 1234, song: { ...(songDay.song as Json), name: LONG_SONG } } };
  }
  if (path === "/api/stats/milestones")
    return {
      ...body,
      items: [
        { kind: "song", threshold: 1000, day: "2026-11-13", song: { songKey: "worst|worst", uri: "spotify:track:0000000000000000000000", name: LONG_SONG, artist: LONG_ARTIST, albumArtUrl: BROKEN_ART } },
        { kind: "artist", threshold: 1000, day: "2026-11-12", artist: LONG_ARTIST, imageUrl: BROKEN_ART },
        { kind: "total", threshold: 10000, day: "2026-11-11" },
      ],
    };
  if (path === "/api/stats/podcasts")
    return {
      hours: 98765.4,
      plays: 1234567,
      shows: [
        { show: LONG_ALBUM, hours: 98765.4, plays: 1234567, episodes: 123456, firstPlayed: "2021-01-01T00:00:00.000Z", lastPlayed: "2026-11-13T00:00:00.000Z" },
        { show: null, hours: 0.01, plays: 1, episodes: 1, firstPlayed: null, lastPlayed: null },
      ],
      recent: [{ ts: "2026-11-13T10:00:00.000Z", day: "2026-11-13", show: LONG_ARTIST, episode: LONG_SONG, uri: null, minutes: 1234 }],
    };
  if (path === "/api/stats/clock") {
    const cells = (body.cells as Json[]).map((c, i) => ({ ...c, hours: i === 100 ? 4321.5 : i % 37 === 0 ? 0.01 : 0, plays: i === 100 ? 98765 : i % 37 === 0 ? 1 : 0 }));
    return { cells };
  }
  if (path.startsWith("/api/entities/")) {
    const tracks = ((body.tracks as Json[] | undefined) ?? []).slice(0, 1).map((t) => ({ ...t, name: LONG_SONG, artist: LONG_ARTIST, album: LONG_ALBUM, albumArtUrl: BROKEN_ART, hours: 98765.4, plays: 1234567 }));
    const totals = { ...(body.totals as Json), hours: 123456.7, plays: 9876543, listens: 8765432, skips: 4567890, earlySkips: 1234567 };
    return {
      ...body,
      ...(body.artist ? { artist: LONG_ARTIST } : {}),
      ...(body.album ? { album: LONG_ALBUM } : {}),
      ...(body.name ? { name: LONG_SONG } : {}),
      imageUrl: body.imageUrl === undefined ? undefined : BROKEN_ART,
      albumArtUrl: body.albumArtUrl === undefined ? undefined : BROKEN_ART,
      totals,
      timeline: ((body.timeline as Json[]) ?? []).slice(-1),
      standing: { ...(body.standing as Json), rank: 98765, share: 0.0001, peakMonth: { month: "2026-11", hours: 98765.4 }, months: ((body.standing as { months: Json[] }).months ?? []).slice(-1).map((m) => ({ ...m, rank: 98765 })) },
      tracks,
      ...(body.albums ? { albums: (body.albums as Json[]).slice(0, 1).map((a) => ({ ...a, album: LONG_ALBUM, albumArtUrl: BROKEN_ART })) } : {}),
      ...(body.uris ? { uris: (body.uris as Json[]).map((u) => ({ ...u, name: LONG_SONG, album: LONG_ALBUM })) } : {}),
    };
  }
  if (path === "/api/stats/forgotten") {
    const items = (body.items as Json[]).slice(0, 1).map((it) => ({ ...it, name: LONG_SONG, artist: LONG_ARTIST, albumArtUrl: BROKEN_ART, listens: 1234567 }));
    return { ...body, items };
  }
  if (path === "/api/stats/eras") {
    const artists = (body.artists as Json[]).slice(0, 2).map((a, i) => (i === 0 ? { ...a, artist: LONG_ARTIST, imageUrl: null, hours: 98765.4, peakMonthHours: 98765.4 } : a));
    const series = (body.series as { artist: string; hours: number[] }[]).slice(0, 2).map((x, i) => ({ artist: i === 0 ? LONG_ARTIST : x.artist, hours: i === 0 ? [98765.4] : x.hours.slice(-1) }));
    return { months: (body.months as string[]).slice(-1), series, artists };
  }
  if (path === "/api/stats/skips") {
    const long = (x: Json) => ({ ...x, name: LONG_SONG, artist: LONG_ARTIST, albumArtUrl: BROKEN_ART, plays: 9876543, skips: 9876543, playedThrough: 9876543 });
    return {
      ...body,
      summary: { plays: 9876543, skips: 4938271, skipRate: 0.5, earlySkips: 4938271, outcomes: { through: 3950617, early: 4938271, midway: 1, interrupted: 987654, unknown: 0 } },
      minPlays: 1000,
      mostSkippedTracks: (body.mostSkippedTracks as Json[]).slice(0, 11).map((x, i) => (i === 0 ? long(x) : x)),
      mostSkippedArtists: (body.mostSkippedArtists as Json[]).slice(0, 1).map((a) => ({ ...a, artist: LONG_ARTIST, imageUrl: BROKEN_ART, plays: 9876543, skips: 9876543, playedThrough: 9876543 })),
      neverSkipped: (body.neverSkipped as Json[]).slice(0, 1).map(long),
    };
  }
  if (path === "/api/stats/tags/energy") return worstEnergy();
  if (path === "/api/stats/skips/split") {
    const songs = (body.songs as Json[]).slice(0, 1).map((x) => ({ ...x, name: LONG_SONG, artist: LONG_ARTIST, albumArtUrl: BROKEN_ART, plays: 98765 }));
    return { ...body, eligibleSongs: 1234567, counts: { keeper: 123456, wrong_moment: 987654, skipped_everywhere: 1, mixed: 0 }, songs };
  }
  if (path === "/api/stats/trips") {
    const trip = (body.trips as Json[])[0];
    if (!trip) return body;
    const countries = ["GB", "TR", "BA", "VN", "TH", "XK"].map((country, i) => ({ country, plays: 98765 - i * 1000 }));
    const topTracks = (trip.topTracks as Json[]).slice(0, 1).map((t) => ({ ...t, name: LONG_SONG, artist: LONG_ARTIST, albumArtUrl: BROKEN_ART, plays: 98765 }));
    return { ...body, trips: [{ ...trip, days: 365, plays: 987654, hours: 12345.6, countries, topTracks }] };
  }
  if (path === "/api/stats/devices") return { ...body, totals: [{ device: "other", hours: 123456.7, plays: 9876543, share: 1 }] };
  if (path === "/api/stats/tags/genres" || path === "/api/stats/tags/moods") {
    const top = (body.totals as Json[])[0];
    if (!top) return body;
    return { ...body, coverage: { hoursTagged: 123456.7, hoursTotal: 123456.7, share: 1 }, totals: [{ ...top, value: "singer-songwriter", hours: 98765.4 }], series: (body.series as Json[]).filter((p) => p.value === top.value).map((p) => ({ ...p, value: "singer-songwriter" })) };
  }
  if (path === "/api/stats/moments") return { items: MOMENTS.slice(0, 3) };
  if (path === "/api/stats/on-repeat") {
    const items = (body.items as Json[]).map((it, i) => (i === 0 ? { ...it, name: LONG_SONG, artist: LONG_ARTIST, albumArtUrl: BROKEN_ART, listens: 12345, usualListens: 0 } : it));
    return { ...body, items };
  }
  if (path === "/api/history") {
    const items = (body.items as Json[]).map((it, i) =>
      i % 5 === 0 ? { ...it, name: LONG_SONG, artist: LONG_ARTIST, album: LONG_ALBUM, albumArtUrl: i % 10 === 0 ? BROKEN_ART : null, msPlayed: 35999999 } : it,
    );
    return { ...body, total: 1284, items: items.slice(0, Math.min(items.length, 1284)) };
  }
  if (path === "/api/picks") {
    const picks = (body.picks as Json[]).slice(0, 2).map((p, i) =>
      i === 0
        ? {
            ...p,
            name: LONG_SONG,
            artist: LONG_ARTIST,
            album: LONG_ALBUM,
            albumArtUrl: BROKEN_ART,
            reason: `${p.reason as string} ${p.reason as string}`,
            source: { url: "https://example.com", title: LONG_ALBUM },
          }
        : {
            ...p,
            albumArtUrl: null,
            source: null,
            state: "saved",
            outcome: { plays: 123456, finished: 98765, playDays: 321, inLibrary: true, firstPlayedAt: null, hit: true },
          },
    );
    return { ...body, picks, stats: { settled: 123456, played: 98765, hits: 54321, hitRate: 0.44 } };
  }
  if (path === "/api/picks/weeks") return { items: (body.items as Json[]).concat({ week: "2026-11-02", picks: 1, played: 1 }) };
  if (path === "/api/living")
    return {
      ...body,
      items: (body.items as Json[]).map((p, i) => ({
        ...p,
        ...(i === 1 ? { count: 1, available: 1, songs: (p.songs as Json[]).slice(0, 1) } : {}),
        songs: (i === 1 ? (p.songs as Json[]).slice(0, 1) : (p.songs as Json[])).map((x, j) => (j === 0 ? { ...x, name: LONG_SONG, artist: LONG_ARTIST, album: LONG_ALBUM, albumArtUrl: BROKEN_ART } : x)),
      })),
    };
  if (path === "/api/digests/playlists") return { items: SAVED_PLAYLISTS.map((p, i) => (i === 0 ? { ...p, label: LONG_ALBUM, coverUrl: BROKEN_ART } : p)) };
  if (/^\/api\/living\/[a-z-]+$/.test(path)) {
    const items = (body.items as Json[]).slice(0, 2).map((s, i) => (i === 0 ? { ...s, name: LONG_SONG, artist: LONG_ARTIST, album: LONG_ALBUM, albumArtUrl: BROKEN_ART } : s));
    const history = (body.history as Json[]).slice(0, 1).map((h) => ({ ...h, count: 1, added: Array.from({ length: 1284 }, () => ({})), removed: Array.from({ length: 999 }, () => ({})) }));
    return { ...body, count: items.length, items, history };
  }
  if (path === "/api/radar") {
    const items: Json[] = (body.items as Json[]).map((r) => ({ ...r, name: LONG_SONG, artist: LONG_ARTIST, imageUrl: BROKEN_ART, totalTracks: 1234 }));
    return {
      ...body,
      artists: 123456,
      items: items.concat(items.map((r) => ({ ...r, id: `${String(r.id)}-x2`, name: "สวัสดี", artist: "Ado", albumType: "album", imageUrl: null, seen: true }))),
    };
  }
  if (path === "/api/sets") {
    const items = (body.items as Json[]).slice(0, 1).map((it) => ({ ...it, title: LONG_ALBUM, tracks: 123456, coverUrl: BROKEN_ART }));
    return { ...body, total: 1, items };
  }
  if (/^\/api\/sets\/\d+$/.test(path)) {
    const items = (body.items as Json[])
      .slice(0, 2)
      .map((it, i) => (i === 0 ? { ...it, name: LONG_SONG, artist: LONG_ARTIST, album: LONG_ALBUM, albumArtUrl: BROKEN_ART, pinned: true } : it));
    const talk = Array.from({ length: 6 }, (_, i) => [
      { role: "owner", text: i % 2 ? `Swap ${LONG_SONG} for something by ${LONG_ARTIST}, and keep the slower start` : "Less sad" },
      { role: "assistant", text: `Changed it: ${"a brighter middle, ".repeat(i + 2)}and the same ending.` },
    ]).flat();
    return { ...body, title: LONG_ALBUM, description: `${body.description as string} ${LONG_SONG}`, items, conversation: [...(body.conversation as Json[]), ...talk] };
  }
  if (/^\/api\/ask\/threads\/\d+$/.test(path)) {
    const turns = (body.turns as Json[]).map((t) => (t.content ? { ...t, content: worstAnswer(t.content as Json) } : t));
    const long = Array.from({ length: 6 }, (_, i) => [{ role: "owner", text: i % 2 ? `${LONG_SONG} by ${LONG_ARTIST}: when did I play it most?` : "And on weekdays?" }, ...turns.slice(1)]).flat();
    return { ...body, turns: [...turns, ...long] };
  }
  if (path === "/api/library/analysis") {
    const a = body as { playlists: Json[]; artists: Json[]; liked: Json; unsaved: { songs: Json[] } };
    return {
      ...a,
      liked: { total: 1234567, classes: { active: 1, fading: 0, dormant: 1234566, never: 0 } },
      playlists: [{ ...a.playlists[0], name: LONG_ALBUM, items: 98765, songs: 98000, duplicates: 765, overlap: { id: "x", name: LONG_SONG, shared: 12345 } }, ...a.playlists.slice(1, 2)],
      artists: [{ ...a.artists[0], artist: LONG_ARTIST, total: 98765, dormant: 98000 }, ...a.artists.slice(1, 2)],
      unsaved: { total: 123456, songs: a.unsaved.songs.slice(0, 1).map((x) => ({ ...x, name: LONG_SONG, artist: LONG_ARTIST, albumArtUrl: BROKEN_ART, listens: 98765 })) },
    };
  }
  if (path === "/api/library/plans")
    return { items: (body.items as Json[]).map((p, i, all) => (i === all.findIndex((x) => x.status === "open") ? { ...p, title: `${LONG_SONG} ${LONG_ARTIST}`, counts: { ...(p.counts as Json), open: 123456, selected: 123000 } } : p)) };
  if (/^\/api\/library\/plans\/\d+$/.test(path) || path === "/api/library/songs") {
    const items = (body.items as Json[]).slice(0, 3).map((it, i) => {
      const long = { name: LONG_SONG, artist: LONG_ARTIST, albumArtUrl: i === 0 ? BROKEN_ART : null };
      return "evidence" in it ? { ...it, reason: `${String(it.reason)}; ${LONG_ALBUM}`, evidence: { ...(it.evidence as Json), ...long } } : { ...it, ...long };
    });
    return { ...body, items };
  }
  if (path === "/api/blocks") return { items: [{ id: 1, kind: "artist", key: "x", label: LONG_ARTIST, reason: "never on weekly pick 2026-11-09", createdAt: "2026-11-09T10:00:00.000Z" }] };
  if (path === "/api/digests") return { items: (body.items as Json[]).slice(0, 1) };
  if (path === "/api/onboarding") {
    const steps = Object.fromEntries(Object.entries(body.steps as Record<string, Json>).map(([k, v]) => [k, { ...v, done: true }]));
    return { ...body, complete: true, steps: { ...steps, spotifyConnect: { ...steps.spotifyConnect, userId: LONG_ARTIST }, import: { ...steps.import, exportPlays: 9876543 } } };
  }
  if (path === "/api/llm/spend") return { ...body, budget: { month: "2026-11", spentUsd: 123.45, capUsd: 100, remainingUsd: 0, exhausted: true } };
  if (path === "/api/settings")
    return {
      ...body,
      groups: (body.groups as { fields: Json[] }[]).map((g) => ({ ...g, fields: g.fields.map((f) => (f.key === "aiApiKey" ? { ...f, set: true, unreadable: true, source: "db" } : f)) })),
    };
  return worstMoreStats(path, body) ?? body;
}

const PLAYING_NOW = {
  playing: true,
  track: { uri: "spotify:track:3aBGKDiAAvH2H7HLOyQ4US", name: "Glimpse of Us", artist: "Joji", album: "SMITHEREENS", albumArtUrl: null, durationMs: 233000 },
  progressMs: 61000,
  shuffle: true,
  device: { name: "MacBook Pro", type: "Computer" },
  contextUri: null,
};

const realFetch = window.fetch.bind(window);

const MIXED_ENV_GROUPS = ["spotify", "locale", "ai"];
const ENV_SAMPLES: Record<string, unknown> = { spotifyClientId: "3f9a1c0b7d2e4a6b8c0d1e2f3a4b5c6d", homeCountry: "KW", discordPublicKey: "a".repeat(64) };
let settingsAdopted = settingsFixture === "stored";

/** The real settings with fields moved to env, as an install configured only by env vars reads. */
async function envSettings(): Promise<Json & { groups: { id: string; fields: Json[] }[] }> {
  const body = (await realFetch("/api/settings").then((r) => r.json())) as Json & { groups: { id: string; fields: Json[] }[] };
  const mixed = settingsFixture === "mixed";
  const groups = body.groups.map((g) =>
    mixed && !MIXED_ENV_GROUPS.includes(g.id)
      ? g
      : {
          ...g,
          fields: g.fields.map((f) => ({
            ...f,
            value: f.secret ? null : (f.value ?? ENV_SAMPLES[f.key as string] ?? "123456789012345678"),
            source: "env",
            locked: true,
            set: true,
            hint: f.secret ? "WXYZ" : null,
            unreadable: false,
            stored: settingsAdopted && !(mixed && f.secret),
          })),
        },
  );
  return { ...body, groups, secretStorage: { available: !mixed, envVar: "SECRETS_KEY" } };
}

async function settingsFixtureAnswer(path: string, method: string): Promise<Response | null> {
  if (path === "/api/settings" && method === "GET") return json(await envSettings());
  if (path !== "/api/settings/adopt-env" || method !== "POST") return null;
  settingsAdopted = true;
  const view = await envSettings();
  const env = view.groups.flatMap((g) => g.fields).filter((f) => f.source === "env");
  return json({
    ...view,
    adopted: env.filter((f) => f.stored).map((f) => f.key),
    replaced: [],
    skipped: env.filter((f) => !f.stored).map((f) => ({ key: f.key, reason: "secrets_key_missing" })),
  });
}

const EARLY_PLAYS = { plays: 269, firstDay: "2021-05-16", lastDay: "2021-09-27", hours: 11.9 };
let fixtureHistoryStart: string | null = historyFixture === "env" ? "2024-01-01" : null;
let fixtureRemoved = false;

async function historySettings(): Promise<Json> {
  const body = (await realFetch("/api/settings").then((r) => r.json())) as Json & { groups: { id: string; fields: Json[] }[] };
  const env = historyFixture === "env";
  const groups = body.groups.map((g) => ({
    ...g,
    fields: g.fields.map((f) =>
      f.key === "historyStart"
        ? { ...f, value: fixtureHistoryStart, set: fixtureHistoryStart !== null, source: env ? "env" : fixtureHistoryStart ? "db" : "default", locked: env, stored: !env && fixtureHistoryStart !== null }
        : f,
    ),
  }));
  return { ...body, groups };
}

async function historyFixtureAnswer(path: string, method: string, init: RequestInit | undefined): Promise<Response | null> {
  if (path === "/api/settings" && method === "GET") return json(await historySettings());
  if (path === "/api/settings" && method === "PATCH") {
    const patch = JSON.parse(String(init?.body ?? "{}")) as Json;
    if (!("historyStart" in patch)) return null;
    fixtureHistoryStart = (patch.historyStart as string | null) || null;
    return json({ ...(await historySettings()), changed: ["historyStart"], effects: [] });
  }
  if (path !== "/api/settings/history-start") return null;
  const before = historyFixture === "none" || fixtureRemoved ? { plays: 0, firstDay: null, lastDay: null, hours: 0 } : EARLY_PLAYS;
  if (method === "GET") return historyFixture === "slow" ? new Promise<Response>(() => {}) : json(before);
  if (historyFixture === "failed") return json({ error: { code: "snapshot_failed", message: "Could not write a snapshot of the database, so nothing was deleted" } }, 500);
  await new Promise((resolve) => setTimeout(resolve, 600));
  if (historyFixture !== "env") fixtureHistoryStart = (JSON.parse(String(init?.body ?? "{}")) as { historyStart: string }).historyStart;
  fixtureRemoved = true;
  return json({ ...(await historySettings()), removed: before, snapshot: before.plays > 0 ? "encore-2026-11-14T20-00-00Z.db" : null });
}

async function djSession() {
  const sets = (await realFetch("/api/sets").then((r) => r.json())) as { items: { id: number; title: string }[] };
  const set = sets.items[0];
  const detail = set ? ((await realFetch(`/api/sets/${set.id}`).then((r) => r.json())) as { items: { uri: string }[] }) : { items: [] };
  const uris = detail.items.map((i) => i.uri);
  return {
    id: 99,
    status: "active",
    playlistUri: "spotify:playlist:fixture",
    position: 4,
    current: uris[4] ?? null,
    upcoming: uris.slice(5),
    played: uris.slice(0, 4).map((uri, i) => ({ uri, outcome: i === 2 ? "skipped" : "finished" })),
    skipStreak: 0,
    replans: 1,
    replannedAt: new Date(Date.now() - 600_000).toISOString(),
    replanSkips: 2,
    set: set ? { id: set.id, title: set.title } : null,
    startedAt: new Date(Date.now() - 1_200_000).toISOString(),
    endedAt: null,
    endReason: null,
  };
}

const RUN_PATHS = [/^\/api\/chat$/, /^\/api\/chat\/\d+\/messages$/, /^\/api\/digests\/generate$/, /^\/api\/picks\/generate$/];

const RUN_ID = "fixture-run";

const STEPS: { name: string; input: Json }[] = [
  { name: "find_songs", input: { hourBucket: "night", dayType: "weekday", genres: ["r&b", "soul"] } },
  { name: "artist_profile", input: { artist: "Mac Miller" } },
  { name: "find_songs", input: { artists: ["Frank Ocean"], notPlayedForDays: 180 } },
  { name: "verify_new_song", input: { title: "Pink + White", artist: "Frank Ocean" } },
  { name: "song_history", input: { artist: "Joji" } },
  { name: "verify_new_song", input: { title: "Self Control", artist: "Frank Ocean" } },
];

type Visual = Json & { kind: string };

/** An Ask answer with two visuals built from real stats, the way the server builds them from tool results. */
async function askAnswer(): Promise<{ text: string; visuals: Record<string, Visual> }> {
  const real = <T>(p: string) => realFetch(p).then((r) => r.json() as Promise<T>);
  const [now, before, top] = await Promise.all([
    real<{ hours: number }>("/api/stats/overview?from=2026-10-01&to=2026-10-31"),
    real<{ hours: number }>("/api/stats/overview?from=2026-09-01&to=2026-09-30"),
    real<{ items: { songKey: string; uri: string; name: string; artist: string; albumArtUrl: string | null; plays: number }[] }>("/api/stats/top/tracks?from=2026-10-01&to=2026-10-31&limit=5&sort=plays"),
  ]);
  const visuals: Record<string, Visual> = {
    v1: { kind: "pair", label: "Hours in October against September", unit: { type: "hours" }, now: now.hours, before: before.hours },
    v2: {
      kind: "ranked",
      title: "Most played songs in October",
      unit: { type: "count", noun: "plays" },
      rows: top.items.map((t) => ({ item: { kind: "song", songKey: t.songKey, uri: t.uri, name: t.name, artist: t.artist, art: t.albumArtUrl }, value: t.plays })),
    },
  };
  const text = `You listened ${now.hours.toFixed(1)} hours in October [[v1]] against ${before.hours.toFixed(1)} in September, led by ${top.items[0]?.name ?? "one song"}.\n[[v2]]\nBased on: your plays in September and October 2026.`;
  return { text, visuals };
}


const CHAT_DEMO = 9001;
const CHAT_DRAFT = 9101;
const daysAgo = (days: number, hours = 0) => new Date(Date.now() - days * 86_400_000 - hours * 3_600_000).toISOString();

const DRAFT_RULE = {
  id: CHAT_DRAFT,
  name: "Mac Miller lately",
  about: "The Mac Miller songs I played most in the last 90 days.",
  rule: { source: { type: "history", window: { type: "days", days: 90 } }, filters: { listens: { min: 3 }, artists: { include: ["Mac Miller"] } }, sort: "listens", limit: 30, perArtist: 30, schedule: "weekly" },
  count: 24,
  createdAt: daysAgo(0, 1),
};

/** Every outcome card in one conversation, built from real sets, plans and top songs; attached to the newest set. */
async function chatDemo(): Promise<Json> {
  const real = <T>(p: string) => realFetch(p).then((r) => r.json() as Promise<T>);
  const [sets, plans, top, ask] = await Promise.all([
    real<{ items: (Json & { id: number; title: string; coverUrl: string | null; tracks: number; version: number; playlist: { url: string } | null })[] }>("/api/sets?limit=1"),
    real<{ items: (Json & { id: number; title: string; status: string; counts: { open: number }; source: string })[] }>("/api/library/plans"),
    real<{ items: { songKey: string; uri: string; name: string; artist: string; album: string | null; albumArtUrl: string | null }[] }>("/api/stats/top/tracks?limit=9&sort=plays"),
    askAnswer(),
  ]);
  const set = sets.items[0];
  const plan = plans.items.find((p) => p.source === "claude") ?? plans.items.find((p) => p.counts.open > 0);
  const answer = { version: 1, blocks: [{ type: "text", spans: [{ text: ask.text.split("[[v1]]")[0]! }, { visual: "v1" }, { text: "." }] }, { type: "visual", id: "v2" }], visuals: ask.visuals, basis: "your plays in September and October 2026." };
  const content = askFixture === "empty" ? emptyAnswer(answer) : answer;
  const worst = fixture === "worst";
  const turns: Json[] = [
    { message: worst ? `${LONG_SONG} by ${LONG_ARTIST}: how did October compare with September, and which songs led it?` : "How did October compare with September?", task: "answer", outcome: { kind: "answer", threadId: 1, turn: 1, text: null, content } },
    { message: "A late drive set, like my Mac Miller era", task: "set", outcome: { kind: "set", setId: set?.id ?? 1, changed: true, reply: null, set: set ? { id: set.id, title: worst ? LONG_SONG : set.title, coverUrl: set.coverUrl, tracks: set.tracks, version: set.version, playlist: set.playlist ? { url: set.playlist.url } : null } : null } },
    { message: "A playlist that keeps my most played Mac Miller of the last three months", task: "rule", outcome: { kind: "rule", draftId: CHAT_DRAFT, reply: null, draft: DRAFT_RULE } },
    { message: "Archive liked songs I haven’t played in a year", task: "plan", outcome: { kind: "plan", planId: plan?.id ?? null, threadId: 1, reply: plan ? null : "Over a year, or never played too?", plan: plan ? { id: plan.id, title: plan.title, status: plan.status, open: plan.counts.open } : null } },
    { message: "Play the songs I had on repeat last month", task: "play", outcome: { kind: "play", title: "On repeat last month", songs: top.items.map((s) => ({ songKey: s.songKey, uri: s.uri, name: s.name, artist: s.artist, album: s.album, albumArtUrl: s.albumArtUrl })), reply: null } },
  ].map((t, i) => ({ id: CHAT_DEMO * 10 + i, position: i, at: daysAgo(0, 5 - i), ...t }));
  return {
    id: CHAT_DEMO,
    title: worst ? `${LONG_SONG} ${LONG_ARTIST}` : "October, a late drive set and a tidy-up",
    subject: set ? { kind: "set", id: set.id, title: worst ? LONG_SONG : set.title } : null,
    createdAt: daysAgo(0, 6),
    updatedAt: daysAgo(0, 1),
    turns,
  };
}

const CHAT_LIST = [
  { id: CHAT_DEMO, title: "October, a late drive set and a tidy-up", produced: "play", at: daysAgo(0, 1) },
  { id: 9002, title: "Why did I stop playing Joji?", produced: "answer", at: daysAgo(0, 3) },
  { id: 9003, title: "Sunday morning, slow and warm", produced: "set", at: daysAgo(1) },
  { id: 9004, title: "Weekly playlist of what I finish at night", produced: "rule", at: daysAgo(3) },
  { id: 9005, title: "Clear duplicates in gym", produced: "plan", at: daysAgo(5) },
  { id: 9006, title: "Which artists defined spring 2024?", produced: "answer", at: daysAgo(20) },
  { id: 9007, title: "Queue some Frank Ocean", produced: "play", at: daysAgo(64) },
];

/** The chat's conversations, history and a rule draft, answered here: nothing reaches a model. */
async function chatAnswer(path: string, query: string, method: string): Promise<Response | null> {
  if (path === `/api/living/drafts/${CHAT_DRAFT}`) return json(DRAFT_RULE);
  if (path === "/api/chat/conversations" && method === "GET") {
    if (chatFixture === "empty") return json({ items: [] });
    const q = (new URLSearchParams(query).get("q") ?? "").toLowerCase();
    const items = CHAT_LIST.map(({ at, ...c }) => ({ ...c, title: fixture === "worst" && c.id === CHAT_DEMO ? `${LONG_SONG} ${LONG_ARTIST}` : c.title, createdAt: at, updatedAt: at }));
    return json({ items: items.filter((c) => c.title.toLowerCase().includes(q)) });
  }
  if (path === `/api/chat/${CHAT_DEMO}` && method === "GET") return json(await chatDemo());
  const other = CHAT_LIST.find((c) => path === `/api/chat/${c.id}`);
  if (other && method === "GET") {
    const demo = await chatDemo();
    return json({ ...demo, id: other.id, title: other.title, subject: null, turns: [{ ...(demo.turns as Json[])[0], message: other.title }] });
  }
  if (/^\/api\/chat\/\d+$/.test(path) && method !== "GET") return json(method === "DELETE" ? { deleted: true } : await chatDemo());
  if (path === "/api/chat/attach" && method === "POST") return json({ conversationId: CHAT_DEMO });
  return null;
}

type Frame = [event: string, data: unknown, delayMs: number];

/** Server-Sent Events from a list of frames. Aborting the request errors the body, as a real fetch would. */
function sse(frames: Frame[], signal: AbortSignal | null | undefined, endless: boolean) {
  const encoder = new TextEncoder();
  const timers: ReturnType<typeof setTimeout>[] = [];
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let at = 0;
      for (const [event, data, delay] of frames) {
        at += delay;
        timers.push(setTimeout(() => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)), at));
      }
      if (!endless) timers.push(setTimeout(() => controller.close(), at + 10));
      signal?.addEventListener("abort", () => {
        timers.forEach(clearTimeout);
        controller.error(new DOMException("Aborted", "AbortError"));
      });
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

const stepFrames = (path: string, count: number): Frame[] => {
  if (path.startsWith("/api/digests")) return [];
  const steps = STEPS.slice(0, count).map((s): Frame => ["tool", s, 1200]);
  return path.includes("picks") && count >= STEPS.length ? [...steps, ["tool", { name: "submit_picks", input: {} }, 1200]] : steps;
};

async function doneBody(path: string): Promise<unknown> {
  const real = <T>(p: string) => realFetch(p).then((r) => r.json() as Promise<T>);
  if (path === "/api/picks/generate") return real("/api/picks");
  if (path === "/api/digests/generate") return real<{ items: { id: number }[] }>("/api/digests").then((l) => (l.items[0] ? real(`/api/digests/${l.items[0].id}`) : {}));
  const demo = await chatDemo();
  return { conversationId: CHAT_DEMO, turn: (demo.turns as Json[])[0] };
}

const PAUSED_UNTIL = new Date(Date.now() + 2 * 3600_000).toISOString();

let resumedKey: string | null = null;

/** An Ask run part way: steps, one visual drawn, its text, then a block whose visual has not arrived. Never ends. */
async function askRunning(): Promise<Frame[]> {
  const { text, visuals } = await askAnswer();
  const upToBlock = `${text.slice(0, text.indexOf("[[v2]]"))}[[v3]]\n`;
  return [...stepFrames("/api/chat", 2), ["visual", { id: "v1", visual: visuals.v1 }, 600], ...upToBlock.match(/.{1,24}/gs)!.map((delta): Frame => ["text", { delta }, 80])];
}

const RUN_ERRORS: Record<string, [number, Json]> = {
  budget: [402, { code: "llm_budget_exceeded", message: "Monthly LLM budget spent", details: { month: "2026-11", spentUsd: 100.04, capUsd: 100 } }],
  unconfigured: [503, { code: "llm_not_configured", message: "ANTHROPIC_API_KEY is not set" }],
  paused: [503, { code: "spotify_paused", message: "Spotify calls are paused", details: { reason: "rate_limited", until: PAUSED_UNTIL } }],
};

async function runFixture(path: string, query: string, method: string, init: RequestInit | undefined): Promise<Response | null> {
  const signal = init?.signal;
  if (path === "/api/status" && method === "GET") {
    const status = (await realFetch(path).then((r) => r.json())) as { llm: Json; ai: Json; spotify: Json };
    status.llm = { ...status.llm, configured: run !== "unconfigured" };
    status.ai = { ...status.ai, configured: run !== "unconfigured" };
    if (run === "budget") status.llm = { ...status.llm, spentUsd: 100.04, capUsd: 100, remainingUsd: 0, exhausted: true };
    if (run === "paused") status.spotify = { ...status.spotify, paused: { reason: "rate_limited", until: PAUSED_UNTIL, since: new Date().toISOString() } };
    return json(status);
  }
  if (path === "/api/runs" && method === "GET") {
    resumedKey = new URLSearchParams(query).get("key");
    return json({ run: run === "running" ? { id: RUN_ID, startedAt: new Date(Date.now() - 74_000).toISOString() } : null });
  }
  if (path === `/api/runs/${RUN_ID}/events`) {
    const opened: Frame = ["run", { id: RUN_ID, startedAt: new Date(Date.now() - 74_000).toISOString() }, 0];
    if (resumedKey?.startsWith("/api/chat")) return sse([opened, ["task", { task: "answer" }, 300], ...(await askRunning())], signal, true);
    return sse([opened, ...stepFrames("", 4)], signal, true);
  }
  if (path === `/api/runs/${RUN_ID}` && method === "DELETE") return json({ cancelled: true });
  if (method !== "POST" || !RUN_PATHS.some((r) => r.test(path))) return null;
  const error = RUN_ERRORS[run!];
  if (error) return json({ error: error[1] }, error[0]);
  if (run === "starting") return new Promise<Response>(() => {});
  const opened: Frame = ["run", { id: RUN_ID, startedAt: new Date().toISOString() }, 0];
  const chatting = path.startsWith("/api/chat");
  if (run === "running" && chatting) return sse([opened, ["task", { task: "answer" }, 300], ...(await askRunning())], signal, true);
  if (run === "running") return sse([opened, ...stepFrames(path, STEPS.length)], signal, true);
  if (run === "failed")
    return sse(
      [opened, ...stepFrames(path, 3), ["error", { error: { code: "llm_failed", message: "AI provider error 529" } }, 1200]],
      signal,
      false,
    );
  if (chatting) {
    const { text, visuals } = await askAnswer();
    const drawn = Object.entries(visuals).map(([id, visual]): Frame => ["visual", { id, visual }, 300]);
    return sse([opened, ["task", { task: "answer" }, 300], ...stepFrames(path, 3), ["tool", { name: "show", input: {} }, 1200], ...drawn, ...text.match(/.{1,24}/gs)!.map((delta): Frame => ["text", { delta }, 80]), ["done", await doneBody(path), 600]], signal, false);
  }
  return sse([opened, ...stepFrames(path, STEPS.length), ["done", await doneBody(path), 600]], signal, false);
}

const LIVING_TARGET: Record<string, string> = { fresh: "most-played", deferred: "most-played", failed: "most-played", empty: "most-played", removed: "forgotten" };

/** One living playlist bent into the fixture's state. Detail fields (items, preview, history) are bent when present. */
function bendLiving(p: Json, state: string): Json {
  const kind = p.kind as string;
  const detail = "items" in p;
  if (state === "first") return { ...p, enabled: false, playlist: null, status: null, count: 0, changedAt: null, checkedAt: null, nextRefresh: null, ...(detail ? { preview: (p.items as Json[]).length ? p.items : p.preview, items: [], history: [] } : {}) };
  if (state === "empty" && kind === "this-month")
    return { ...p, enabled: true, status: "empty", count: 0, available: 0, ...(detail ? { items: [], preview: [], history: [] } : { songs: [] }) };
  if (state === "kept")
    return { ...p, enabled: true, playlist: { id: "fixture", url: "https://open.spotify.com/" }, status: "refreshed", count: p.available, changedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() };
  if (LIVING_TARGET[state] !== kind) return p;
  if (state === "fresh") return { ...p, enabled: true, playlist: null, status: null, count: 0, changedAt: null, checkedAt: null, ...(detail ? { preview: p.items, items: [], history: [] } : {}) };
  const kept = { enabled: true, playlist: p.playlist ?? { id: "fixture", url: "https://open.spotify.com/" } };
  if (state === "deferred") return { ...p, ...kept, status: "deferred" };
  if (state === "failed") return { ...p, ...kept, status: "failed", error: "Spotify API 502: Bad gateway", attemptedAt: new Date().toISOString() };
  if (state === "empty") return { ...p, status: "empty", available: 0, ...(!detail && !p.enabled ? { songs: [] } : {}) };
  if (state === "removed")
    return {
      ...p,
      enabled: false,
      playlist: null,
      status: "removed",
      removedAt: "2026-11-12T08:30:00.000Z",
      nextRefresh: null,
      count: 0,
      changedAt: null,
      ...(detail ? { preview: (p.items as Json[]).length ? p.items : p.preview, items: [], history: (p.history as Json[]).map((h) => ({ ...h, current: false })) } : {}),
    };
  return p;
}

const LIVING_OUTCOME: Record<string, string> = { deferred: "deferred", failed: "failed", empty: "unchanged" };

const FIXTURE_RULES: Json[] = [
  {
    kind: "rule-f1f1f1f1f1",
    name: "Late night weekdays, the songs I always play through and never skip, from the last two years",
    about: "Built for the drive home",
    enabled: true,
    frozen: true,
    playlist: { id: "fixture", url: "https://open.spotify.com/" },
    rule: { source: { type: "moment", weekdays: [1, 2, 3, 4], hours: { from: 22, to: 24 } }, filters: { keepers: { minPlayedThrough: 0.8 }, artists: { exclude: ["Drake"] } }, sort: "keepers", limit: 100, perArtist: 2, rolling: { perRefresh: 10 }, schedule: "daily" },
  },
  {
    kind: "rule-f2f2f2f2f2",
    name: "Old favourites",
    about: null,
    enabled: false,
    frozen: false,
    playlist: null,
    rule: { source: { type: "history", window: { type: "all" } }, filters: { listens: { min: 10 }, lastPlayed: { before: { daysAgo: 60 } } }, sort: "listens", limit: 50, schedule: "weekly" },
  },
];

/** A rule playlist made from a real built-in's data: Most played lately's songs and history under the rule's own fields. */
function asRule(base: Json, rule: Json): Json {
  return { ...base, ...rule, builtin: false, coverUrl: base.coverUrl, mode: (rule.rule as Json).rolling ? "rolling" : "replace", schedule: (rule.rule as Json).schedule, cap: (rule.rule as Json).limit, status: rule.enabled ? "refreshed" : null, count: rule.enabled ? base.available : 0, nextRefresh: null };
}

async function livingAnswer(path: string, method: string, init: RequestInit | undefined): Promise<Response | null> {
  if (!livingFixture || !path.startsWith("/api/living")) return null;
  const state = livingFixture;
  if (state === "rules") {
    const id = path.match(/^\/api\/living\/(rule-[0-9a-f]{10})$/)?.[1];
    const rule = FIXTURE_RULES.find((r) => r.kind === id);
    if (rule && method === "GET") return json(asRule((await (await realFetch("/api/living/most-played")).json()) as Json, rule));
    if (rule) return json({ outcome: null, playlist: asRule((await (await realFetch("/api/living/most-played")).json()) as Json, rule) });
    if (path === "/api/living" && method === "GET") {
      const body = (await (await realFetch(path)).json()) as Json;
      const items = body.items as Json[];
      const base = items.find((p) => p.kind === "most-played")!;
      return json({ ...body, items: [...items.filter((p) => p.builtin), ...FIXTURE_RULES.map((r) => asRule(base, r))] });
    }
    return null;
  }
  const spotify = { connected: true, canWrite: state !== "scope", canUploadCovers: state !== "scope" };
  const write = path.match(/^\/api\/living\/([a-z-]+)(\/refresh)?$/);
  if (write && method !== "GET") {
    if (state === "refreshing") return new Promise<Response>(() => {});
    const body = (await (await realFetch(`/api/living/${write[1]}`)).json()) as Json;
    const enabled = write[2] ? true : (JSON.parse(String(init?.body ?? "{}")) as { enabled?: boolean }).enabled ?? true;
    const playlist = { ...bendLiving(body, state), enabled };
    return json({ outcome: { kind: write[1], status: enabled ? (LIVING_OUTCOME[state] ?? "refreshed") : "off", calls: 2 }, playlist });
  }
  if (method !== "GET" || path.endsWith("/cover") || path.includes("/refreshes/")) return null;
  if (fixture) return null;
  const res = await realFetch(path);
  if (!res.ok) return res;
  const body = (await res.json()) as Json;
  if (path === "/api/living") return json({ spotify, items: (body.items as Json[]).map((p) => bendLiving(p, state)) });
  return json(bendLiving(body, state));
}

function unsyncedLibrary(isNew: boolean) {
  const zero = { active: 0, fading: 0, dormant: 0, never: 0 };
  return {
    library: { savedTracks: 0, playlists: 0, syncing: false, lastSyncAt: isNew ? null : "2026-11-14T03:10:03.651Z" },
    historyStart: null,
    rules: { fadingAfterDays: 90, dormantAfterDays: 180, unsavedMinListens: 10 },
    liked: { total: 0, classes: zero },
    savedMonths: [],
    artists: [],
    playlists: [],
    overlaps: [],
    unsaved: { total: 0, songs: [] },
  };
}

const LIB_BATCH = 9000;
/** The apply this tab started under ?library=apply: the batch runs on a clock instead of on Spotify. */
let libApply: { planId: number; selected: number; startedAt: number; undoAt: number | null } | null = null;

type PlanRow = { id: number; title: string; ruleKind: string | null; status: string; counts: { open: number; selected: number } };

async function libraryPlan(): Promise<PlanRow | undefined> {
  const plans = (await realFetch("/api/library/plans").then((r) => r.json())) as { items: PlanRow[] };
  return plans.items.find((p) => p.status === "open" && p.counts.selected > 0);
}

async function libraryBatch(state: string, plan: PlanRow, at: number): Promise<Json> {
  const detail = (await realFetch(`/api/library/plans/${plan.id}?limit=4`).then((r) => r.json())) as { items: { id: number; action: string; evidence: { name: string; artist: string } }[] };
  const song = (i: number) => {
    const it = detail.items[i % Math.max(1, detail.items.length)];
    return { id: it?.id ?? i, name: it?.evidence.name ?? "Song", artist: it?.evidence.artist ?? "Artist", action: it?.action ?? "archive" };
  };
  const action = plan.ruleKind === "playlist_duplicate" ? "dedupe" : "archive";
  const selected = plan.counts.selected;
  const elapsed = Date.now() - at;
  const live = state === "apply" ? (elapsed < 6000 ? "running" : "done") : state;
  const running = live === "running";
  const applied = running ? Math.min(selected, state === "apply" ? Math.floor((elapsed / 6000) * selected) : 5) : live === "failed" ? 0 : live === "partial" ? Math.ceil(selected / 2) : selected - (live === "done" ? Math.min(2, selected - 1) : 0);
  const skipped = live === "done" && selected > 2 ? [{ ...song(0), reason: "No longer in your liked songs" }, { ...song(1), reason: "The playlist changed in Spotify since the last sync" }] : [];
  const notApplied = live === "partial" || live === "failed" ? Array.from({ length: Math.min(3, selected - applied) }, (_, i) => song(i + 2)) : [];
  const undoing = state === "undoing" || (libApply?.undoAt != null && Date.now() - libApply.undoAt < 4000);
  const undone = state === "undone" || (libApply?.undoAt != null && !undoing);
  const undo = undoing ? "running" : undone ? "done" : state === "undofailed" ? "failed" : null;
  return {
    id: LIB_BATCH,
    planId: plan.id,
    planTitle: plan.title,
    status: running ? "running" : live === "undoing" || live === "undone" || live === "undofailed" ? "done" : live,
    selected,
    applied,
    actions: { archive: 0, remove: 0, save: 0, add: 0, dedupe: 0, [action]: applied },
    skipped,
    notApplied,
    error: live === "partial" || live === "failed" ? "Spotify API 502: Bad gateway" : null,
    calls: Math.ceil(applied / 40) + 2,
    canUndo: !running && applied > 0 && undo !== "done",
    undo: { status: undo, error: undo === "failed" ? "Spotify API 500: Internal server error" : null, undoneAt: undo === "done" ? new Date(Date.now() - 60_000).toISOString() : null },
    appliedAt: new Date(at).toISOString(),
    finishedAt: running ? null : new Date(at + 6000).toISOString(),
  };
}

async function libraryFixtureAnswer(path: string, method: string): Promise<Response | null> {
  const state = libraryFixture!;
  if (path === "/api/status" && method === "GET") {
    const status = (await realFetch(path).then((r) => r.json())) as { spotify: Json };
    status.spotify = { ...status.spotify, connected: state !== "disconnected" };
    return json(status);
  }
  if (state === "unsynced" && path === "/api/library/analysis") return json(unsyncedLibrary(true));
  if (state === "disconnected" && /^\/api\/library\/plans\/\d+\/apply$/.test(path))
    return json({ error: { code: "spotify_not_connected", message: "Spotify is not connected" } }, 409);
  if (state === "apply" && method === "POST") {
    const applying = path.match(/^\/api\/library\/plans\/(\d+)\/apply$/);
    if (applying) {
      const plan = (await libraryPlan()) ?? null;
      if (!plan) return null;
      libApply = { planId: Number(applying[1]), selected: plan.counts.selected, startedAt: Date.now(), undoAt: null };
      return json({ batch: await libraryBatch("apply", { ...plan, id: Number(applying[1]) }, libApply.startedAt) }, 202);
    }
    if (path === `/api/library/batches/${LIB_BATCH}/undo` && libApply) {
      libApply.undoAt = Date.now();
      const plan = await libraryPlan();
      return json({ batch: await libraryBatch("apply", { ...plan!, id: libApply.planId }, libApply.startedAt) }, 202);
    }
  }
  if (path === "/api/library/batches" && method === "GET") {
    const real = (await realFetch(path).then((r) => r.json())) as { items: Json[] };
    const plan = await libraryPlan();
    if (state === "apply" && !libApply) return json(real);
    if (!plan || state === "unsynced" || state === "disconnected") return json(real);
    const at = state === "apply" ? libApply!.startedAt : Date.now() - 60_000;
    return json({ items: [await libraryBatch(state, state === "apply" ? { ...plan, id: libApply!.planId } : plan, at), ...real.items] });
  }
  return null;
}

const WORST_ARTISTS = [LONG_ARTIST, "坂本龍一", "عبد الحليم حافظ", "Фёдор Шаляпин", "Ólafur Arnalds & Nils Frahm with the Reykjavík Chamber Ensemble", "ณัฐวุฒิ สกิดใจ", "Χαΐνηδες", "이날치 LEENALCHI"];

/** One recap page bent into a fixture state. `worst` keeps the numbers and swaps every name for the longest or least Latin one. */
function bendRecapPage(page: Json, state: string): Json {
  const sections = page.sections as Json[];
  if (state === "facts") return { ...page, headlineBy: "facts", sections: sections.map((s) => ({ ...s, take: null })) };
  if (state === "first")
    return { ...page, compare: null, note: "Your history starts 3 Nov 2026, partway through November 2026, so there is nothing earlier to compare with.", sections: sections
        .filter((s) => s.id !== "taste" && s.id !== "finds")
        .map((s) => (s.id === "listening" ? { ...s, before: null, listensBefore: null } : s.id === "artists" ? { ...s, up: [], down: [], top: (s.top as Json[]).map((a) => ({ ...a, before: null })) } : s)),
    };
  if (state === "quiet") {
    const listening = sections.find((s) => s.id === "listening");
    return { ...page, quiet: true, headline: "Twenty minutes of music, most of it one song", headlineBy: "facts", sections: listening ? [{ ...listening, hours: 0.34, listens: 4, artists: 2, songs: 3, take: null }] : [] };
  }
  if (state !== "worst") return page;
  const name = (i: number) => WORST_ARTISTS[i % WORST_ARTISTS.length]!;
  const art = (i: number) => (i % 2 === 0 ? BROKEN_ART : null);
  const bent = sections.map((s): Json => {
    if (s.id === "artists")
      return {
        ...s,
        top: (s.top as Json[]).map((a, i) => ({ ...a, artist: name(i), imageUrl: art(i) })),
        up: (s.up as Json[]).map((a, i) => ({ ...a, artist: name(i + 1), imageUrl: art(i) })),
        down: (s.down as Json[]).map((a, i) => ({ ...a, artist: name(i + 2), imageUrl: art(i + 1) })),
      };
    if (s.id === "songs") return { ...s, songs: (s.songs as Json[]).map((t, i) => ({ ...t, name: i === 0 ? LONG_SONG : t.name, artist: name(i), albumArtUrl: art(i) })) };
    if (s.id === "months") return { ...s, months: (s.months as Json[]).map((m, i) => ({ ...m, artist: name(i), imageUrl: art(i), song: m.song ? { name: LONG_SONG, artist: name(i + 1) } : null })) };
    if (s.id === "finds") {
      const songs = s.songs as Json;
      const artists = s.artists as Json;
      return {
        ...s,
        songs: { ...songs, top: (songs.top as Json[]).map((t, i) => ({ ...t, name: i === 0 ? LONG_SONG : t.name, artist: name(i + 1), albumArtUrl: art(i) })) },
        artists: { ...artists, top: (artists.top as Json[]).map((a, i) => ({ ...a, artist: name(i + 2), imageUrl: art(i) })) },
      };
    }
    if (s.id === "taste") return { ...s, genres: (s.genres as Json[]).map((g, i) => (i === 0 ? { ...g, value: "traditional vietnamese ca trù with chamber orchestra" } : g)) };
    if (s.id === "years") return { ...s, artists: (s.artists as Json[]).map((a, i) => ({ ...a, artist: name(i), imageUrl: art(i) })) };
    if (s.id === "tops")
      return {
        ...s,
        artist: s.artist ? { ...(s.artist as Json), artist: LONG_ARTIST, imageUrl: BROKEN_ART } : null,
        song: s.song ? { ...(s.song as Json), name: LONG_SONG, artist: name(1), albumArtUrl: null } : null,
        album: s.album ? { ...(s.album as Json), album: LONG_ALBUM, artist: name(2), albumArtUrl: BROKEN_ART } : null,
      };
    if (s.id === "albums") return { ...s, albums: (s.albums as Json[]).map((a, i) => ({ ...a, album: i === 0 ? LONG_ALBUM : a.album, artist: name(i), albumArtUrl: art(i) })) };
    if (s.id === "styles") return { ...s, count: 12345, top: (s.top as Json[]).map((t, i) => (i === 0 ? { ...t, value: "traditional vietnamese ca trù with chamber orchestra" } : t)) };
    if (s.id === "race") return { ...s, artists: (s.artists as Json[]).map((a, i) => ({ ...a, artist: name(i), imageUrl: art(i), ranks: (a.ranks as (number | null)[]).map((r, j) => (j % 4 === 3 ? null : r === null ? 999 : r)) })) };
    if (s.id === "days")
      return {
        ...s,
        first: s.first ? { ...(s.first as Json), song: { ...((s.first as Json).song as Json), name: LONG_SONG, artist: name(3) } } : null,
        loop: s.loop ? { ...(s.loop as Json), listens: 1234, song: { ...((s.loop as Json).song as Json), name: LONG_SONG, artist: name(4) } } : null,
      };
    if (s.id === "records")
      return { ...s, milestones: (s.milestones as Json[]).map((m, i) => (m.kind === "song" ? { ...m, song: { ...(m.song as Json), name: LONG_SONG, artist: name(i) } } : m.kind === "artist" ? { ...m, artist: name(i) } : m)) };
    return s;
  });
  const others = bent.filter((s) => s.id !== "comebacks");
  const at = others.findIndex((s) => s.id === "records" || s.id === "taste" || s.id === "rhythm");
  others.splice(at < 0 ? others.length : at, 0, {
    id: "comebacks",
    take: null,
    items: Array.from({ length: 50 }, (_, i) => ({ artist: name(i), imageUrl: art(i), lastBefore: "2025-01-10", returned: "2026-03-02", gapDays: 40 + i * 9 })),
  });
  return { ...page, headline: `${LONG_ARTIST} took over the month, with 坂本龍一 close behind and almost nothing else`, sections: others };
}

const RECAP_CONNECTED = ["spotify", "saved"];

async function recapAnswer(path: string, method: string): Promise<Response | null> {
  const playlistSave = path.match(/^\/api\/digests\/periods\/[a-z]+\/[\d-]+\/playlist$/);
  if (playlistSave && method === "POST" && RECAP_CONNECTED.includes(recapFixture ?? ""))
    return json({ playlistId: "fixture", playlistUrl: "https://open.spotify.com/playlist/fixture", tracks: 25, cover: { status: "uploaded" } });
  if (method !== "GET") return null;
  if (path === "/api/status" && RECAP_CONNECTED.includes(recapFixture ?? "")) {
    const status = (await realFetch(path).then((r) => r.json())) as { spotify: Json };
    return json({ ...status, spotify: { ...status.spotify, connected: true, missingScopes: [] } });
  }
  const periodPath = /^\/api\/digests\/periods\//.test(path);
  if (!periodPath && !/^\/api\/digests\/\d+$/.test(path)) return null;
  const state = fixture === "worst" ? "worst" : recapFixture;
  if (!state) return null;
  const res = await realFetch(path);
  if (!res.ok) return res;
  const body = (await res.json()) as Json;
  const bend = (d: Json | null) => (d ? { ...d, ...(state === "facts" ? { lines: null } : {}), page: bendRecapPage(d.page as Json, state) } : d);
  if (!periodPath) return json(bend(body));
  if (state === "none") return json({ ...body, recap: null });
  const playlist = body.playlist as Json | null;
  const saved = state === "saved" && playlist?.canSave ? { ...playlist, saved: { url: "https://open.spotify.com/playlist/fixture", savedAt: "2026-11-02T08:00:00.000Z", source: "recap" } } : playlist;
  return json({ ...body, playlist: saved, recap: bend(body.recap as Json | null) });
}

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.origin);
  const path = url.pathname;
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  if (!path.startsWith("/api/") || path.startsWith("/api/auth/")) return realFetch(input, init);
  if (method === "GET" && failing.some((f) => path.startsWith(`/api/${f}`))) return json({ error: { code: "internal", message: "The database is locked by another process." } }, 500);

  if (player === "playing") {
    if (path === "/api/player/now") {
      const now = fixture === "worst" ? { ...PLAYING_NOW, track: { ...PLAYING_NOW.track, name: LONG_SONG, artist: LONG_ARTIST } } : PLAYING_NOW;
      return json({ ...now, fetchedAt: new Date().toISOString() });
    }
    if (path === "/api/player/queue") {
      const top = await realFetch("/api/stats/top/tracks?limit=8").then((r) => r.json() as Promise<{ items: Json[] }>);
      return json({ current: null, queue: top.items.map((s) => ({ uri: s.uri, name: s.name, artist: s.artist, albumArtUrl: s.albumArtUrl })) });
    }
    if (method === "POST" && path.startsWith("/api/player/")) return json({ ok: true });
  }
  if (dj === "active") {
    if (path === "/api/dj" && method === "GET") return json({ session: await djSession() });
    if ((path === "/api/dj/start" || /^\/api\/sets\/\d+\/play$/.test(path)) && method === "POST") return json({ session: await djSession() });
    if (path === "/api/dj/stop" && method === "POST") return json({ stopped: true });
  }
  if (run) {
    const answer = await runFixture(path, url.search.slice(1), method, init);
    if (answer) return answer;
  }
  if (chatFixture || run || askFixture) {
    const answer = await chatAnswer(path, url.search.slice(1), method);
    if (answer) return answer;
  }
  if (settingsFixture) {
    const answer = await settingsFixtureAnswer(path, method);
    if (answer) return answer;
  }
  if (historyFixture) {
    const answer = await historyFixtureAnswer(path, method, init);
    if (answer) return answer;
  }
  if (livingFixture) {
    const answer = await livingAnswer(path, method, init);
    if (answer) return answer;
  }
  if (setsFixture === "constraints" && /^\/api\/sets\/\d+(\/constraints)?$/.test(path)) {
    const set = (await (await realFetch(path.replace(/\/constraints$/, ""))).json()) as Json;
    const constraints = { maxPerArtist: 2, maxPerAlbum: 1, newSongs: 4, exclude: { artists: ["Drake", LONG_ARTIST], songs: [{ songKey: "worst|worst", label: `${LONG_SONG} - ${LONG_ARTIST}` }] } };
    if (method === "GET") return json({ ...set, constraints });
    const patch = JSON.parse(String(init?.body ?? "{}")) as Json;
    return json({ ...set, constraints: { ...constraints, ...patch } });
  }
  if ((picksFixture || playlistsFixture) && method === "GET") {
    const answer = await forYouAnswer(path);
    if (answer) return answer;
  }
  if (aiFixture && path === "/api/status") {
    const body = (await (await realFetch(path)).json()) as Json;
    return json({ ...body, ai: { ...(body.ai as Json), configured: aiFixture === "on" } });
  }
  if (momentsFixture && path === "/api/stats/moments") return json({ items: momentsFixture === "all" ? MOMENTS.slice(0, 3) : [] });
  if (weekFixture && method === "GET") {
    const answer = await weekAnswer(path);
    if (answer) return answer;
  }
  if (libraryFixture) {
    const answer = await libraryFixtureAnswer(path, method);
    if (answer) return answer;
  }
  if (recapFixture || fixture === "worst") {
    const answer = await recapAnswer(path, method);
    if (answer) return answer;
  }
  if (!fixture || method !== "GET") return realFetch(input, init);
  if (path === "/api/status" || path === "/api/player/now" || path === "/api/player/queue") return realFetch(input, init);

  if (fixture === "loading") return new Promise<Response>(() => {});
  if (fixture === "error") return json({ error: { code: "internal", message: "The database is locked by another process." } }, 500);
  const lifetime = path === "/api/stats/overview" && !url.searchParams.has("from") && !url.searchParams.has("to");
  if (fixture === "empty" && lifetime) return realFetch(input, init);
  if (fixture === "empty" || fixture === "new") {
    if (path.startsWith("/api/entities/")) return json({ error: { code: "not_found", message: "No music plays in this range." } }, 404);
    if (fixture === "new" && path === "/api/onboarding") {
      const body = (await (await realFetch(input, init)).json()) as { steps: Record<string, Json> };
      return json({ ...body, complete: false, steps: { ...body.steps, import: { ...body.steps.import, done: false, plays: 0, exportPlays: 0, lastImportAt: null } } });
    }
    const body = emptyFor(path, fixture === "new");
    if (body !== null) return json(body);
    return realFetch(input, init);
  }
  if (fixture === "untagged") {
    if (path === "/api/stats/tags/genres" || path === "/api/stats/tags/moods") return json({ period: "month", coverage: { hoursTagged: 0, hoursTotal: 1444.74, share: 0 }, totals: [], series: [] });
    if (path === "/api/stats/tags/energy") return json(noEnergy({ hoursTagged: 0, hoursTotal: 1444.74, share: 0 }));
    if (path === "/api/tags/pending") return json({ items: [], total: 5055, limit: 1, offset: 0 });
    return realFetch(input, init);
  }
  if (fixture === "worst") {
    if (path === "/api/entities/artist" && url.searchParams.get("name") === LONG_ARTIST) {
      const profile = { hourBucket: [], dayType: [], shuffle: [], device: [], startMode: [] };
      const song = { songKey: "worst|worst", uri: "spotify:track:0000000000000000000000", name: LONG_SONG, artist: LONG_ARTIST, album: LONG_ALBUM, albumArtUrl: BROKEN_ART, ...ZERO_STATS, hours: 98765.4, plays: 1234567 };
      const standing = { rank: null, share: null, firstPlayed: "2026-11-14T12:00:00.000Z", lastPlayed: "2026-11-14T12:00:00.000Z", peakMonth: null, months: [{ month: "2026-11", rank: null, hours: 0, listens: 0 }] };
      return json({ artist: LONG_ARTIST, imageUrl: null, alsoCounts: [], totals: { ...ZERO_STATS, hours: 98765.4, plays: 1234567 }, timeline: [], skipProfile: profile, standing, tracks: [song], albums: [] });
    }
    const res = await realFetch(input, init);
    if (!res.ok) return res;
    return json(worsen(path, (await res.json()) as Json));
  }
  return realFetch(input, init);
};

export {};
