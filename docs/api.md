# encore HTTP API

Contract between the server and the web UI. All routes are JSON over HTTP on the same origin as the UI.

## Conventions

- Base path `/api`. Exceptions: `GET /callback` (Spotify OAuth redirect), `/mcp`, and the MCP OAuth endpoints under `/oauth/*` and `/.well-known/*` (see [MCP](#mcp)).
- Auth: every `/api/*` route needs a session cookie, except `/api/health`, `/api/auth/*` and `/api/discord/interactions` (Discord signature instead). `/api/tags/*`, `POST /api/import` and `POST /api/import/catalog` also accept `Authorization: Bearer <admin token>`. The admin token is rejected everywhere else. `/mcp` takes only `Authorization: Bearer <MCP token>` or an OAuth access token issued for it. Both tokens are settings (`adminToken`, `mcpToken`; see [Settings](#settings)).
- Session cookie: `__Host-encore_session` when `PUBLIC_BASE_URL` is https, `encore_session` otherwise; `HttpOnly`, `SameSite=Lax`, `Path=/`, 30 days, `Secure` when `PUBLIC_BASE_URL` is https. Send requests with `credentials: "same-origin"` (the default for same-origin `fetch`).
- Writes to `/api/auth/*` are limited to 20 a minute per client address, and `/oauth/*` and `/.well-known/*` to 30 a minute (`429 rate_limited`, with `Retry-After`).
- Every response carries a Content-Security-Policy (scripts and connections from the same origin only, images from any https host) and `X-Frame-Options`; `/api/*` responses carry `Cache-Control: no-store`.
- Errors: non-2xx responses have this body:

  ```json
  { "error": { "code": "invalid_request", "message": "Request validation failed", "details": [{ "path": "from", "message": "expected YYYY-MM-DD" }] } }
  ```

  `details` is present only on some errors. Status codes: `400` validation (`invalid_request`, `invalid_settings`), `401` not signed in, `402` monthly AI budget spent, `403` setup token wrong or `premium_required`, `404` not found, `409` precondition (`spotify_not_configured`, `spotify_not_connected`, `no_active_device`, `setup_complete`, `llm_not_configured` on key verify, `llm_price_required`, `discord_not_configured`, `discord_registration_unavailable`), `413` file too large, `415` wrong content type, `422` the model declined, `500` server error (`snapshot_failed`), `502` Spotify, AI provider or Discord call failed (`spotify_failed`, `llm_failed`, `discord_failed`), `503` AI not set up or Spotify calls paused (`spotify_paused`, `details: { reason, until }`). Assistant error codes are listed under [Assistant](#assistant-claude).
- Timestamps (`ts`, `firstPlayed`, `lastPlayed`, `start`, `end`, ...) are ISO 8601 UTC strings.
- Days, hours, weekdays, weeks, months are local time in `TIMEZONE` (default UTC). `day` is `YYYY-MM-DD`. `weekday` is ISO: 1 = Monday ... 7 = Sunday.
- `hours` values are exact (milliseconds / 3,600,000, not rounded), so a few seconds stay above zero; clients format them. Rates (`skipRate`, `shuffleRate`, `share`) are 0..1 rounded to 3 decimals, or `null` when the denominator is 0.

### Common query parameters

| Param | Format | Meaning |
| --- | --- | --- |
| `from`, `to` | `YYYY-MM-DD` | Inclusive local-day range. Both optional (open-ended). `from > to` is a 400. |
| `period` | `day` \| `week` \| `month` \| `year` | Bucket size. Default `month`. `week` labels are the Monday date (`YYYY-MM-DD`), `month` is `YYYY-MM`, `year` is `YYYY`. |
| `limit`, `offset` | integers | Paging. Limits are per endpoint. |

## Assistant runs

A request sent with `Accept: text/event-stream` to `POST /api/chat`, `POST /api/chat/:id/messages`, `POST /api/sets`, `POST /api/sets/:id/messages`, `POST /api/picks/generate`, `POST /api/ask` or `POST /api/library/conversations` starts a run on the server. Closing the stream does not stop it. The stream starts with `event: run` (`{ "id", "startedAt" }`), then (chat) one `task` event, `text`, `tool` and (answers) `visual` events, then one `done` or `error`.

- `GET /api/runs?key=<request path>`: `{ "run": { "id", "startedAt" } | null }`, the run still working for that path.
- `GET /api/runs/:id/events`: the same stream again from its first event. Finished runs stay readable for 10 minutes.
- `DELETE /api/runs/:id`: stops the run and its Claude request. `{ "cancelled": true }`.

Runs live in memory: a restart ends them.

### Page context

`POST /api/chat`, `POST /api/chat/:id/messages`, `POST /api/ask`, `POST /api/sets`, `POST /api/sets/:id/messages` and `POST /api/library/conversations` take an optional `context`: the page the owner sent the message from. It holds ids and names only; Claude reads it as what "this" or "them" refers to and fetches the data with its tools. It is added to that one message (stored with the thread, never shown in a transcript). Without it nothing is added. An unknown `kind`, an extra field, a name over 300 characters or a malformed day is `400 invalid_request`.

| `kind` | Fields |
| --- | --- |
| `artist` | `artist` |
| `album` | `artist`, `album` |
| `song` | `songKey`, `name`, `artist` |
| `playlist` | `playlist` (a living playlist: a built-in kind, `picks`, `forgotten`, `most-played`, `new-releases`, `this-month`, `this-year`, `right-now`, or a rule playlist's id, `rule-` and 10 hex characters), `name` |
| `recap` | `period` (`weekly`, `monthly`, `yearly`), `key`, `label` ("October 2026") |
| `patterns` | `view` (`when`, `eras`, `taste`, `discovery`, `records`, `skips`, `places`), `from`?, `to`? (`YYYY-MM-DD`; none for all time) |
| `library` | `planId`?, `title`? (a plan page; none for the other Library pages) |
| `set` | `setId`, `title` |

```json
{ "question": "When did I start playing them?", "context": { "kind": "artist", "artist": "Mac Miller" } }
```

## Metric definitions

- **Music play**: a row with `kind = "track"` from the audio export or the API. Podcast episodes, audiobooks, and every row from `Streaming_History_Video_*.json` (music videos included) are stored but excluded from all `/api/stats/*` and `/api/entities/*` numbers except `/api/stats/podcasts` (episodes only). `/api/history` can show them with `kind`.
- **Play**: one row. Includes very short plays.
- **Listen**: a music play with `ms_played >= 30000` (export and live rows) or any API row. The Spotify recently-played API only reports plays it counted, and it does not give `ms_played`.
- **Hours**: sum of `ms_played`. API rows have no `ms_played`, so they count the track's full `duration_ms` once known (from the poll itself or enrichment), else 0.
- **Outcome**: how a music play ended, one of four, defined once (`playOutcome` and `OUTCOME` in `src/analytics/common.ts`) and computed at query time from `reason_end`, `ms_played` and the track's `duration_ms`, so a length that enrichment fills in later applies to every stored play. The outro starts at 80% of the song or 30 s before its end, whichever comes first, but never inside the first 30 s.
  - `through` (played through): `reason_end` is `trackdone`, or `fwdbtn` at or past the outro.
  - `early` (skipped early): `fwdbtn` before 30 s and before the outro. Known even without the song's length.
  - `midway` (skipped midway): `fwdbtn` from 30 s up to the outro.
  - `interrupted` (not a skip): any other `reason_end`: `backbtn` (went back), `endplay` (another song chosen, or playback stopped), `logout`, `remote`, `trackerror`, `unexpected-exit`, `unexpected-exit-while-paused`.
  - `null` (unknown): no `reason_end` (API rows; live rows whose end the watcher did not see), no `ms_played`, or `fwdbtn` after 30 s of a song whose length is not known. Spotify's `skipped` flag is kept on the row but no longer read: it is set on every `fwdbtn`, `backbtn` and almost every `endplay`. `reason_start` never changes the outcome; it only feeds `startMode`.
- **Skip**: an `early` or `midway` outcome. `skipRate = skips / plays with a known outcome` (`interrupted` plays count in the denominator). `earlySkips` counts `early` outcomes.
- **Played through share** (`finishedShare`): `through` outcomes / plays with a known outcome.
- **Shuffle rate**: plays with `shuffle = true` / plays with a known shuffle flag.
- **Song (merged track)**: plays are grouped by `songKey`, not URI. `songKey = normalizedTitle + "|" + normalizedArtist`, where normalization lowercases, strips accents, removes `(feat. ...)`, `(with ...)`, `[ft. ...]`, trailing `feat. ...`, and remaster markers (`- Remastered 2011`, `(Remastered)`), then collapses all punctuation to single spaces. Live versions and other edits stay separate. Artist is the export's `master_metadata_album_artist_name` (Spotify's primary artist for the track) or, for API-only tracks, the first listed artist. Song rows show the name, album, and URI of the song's most-played URI.
- **Artist**: grouped by artist name string, after aliases: a track credited to an alias counts as its canonical artist everywhere an artist is grouped or filtered (stats, entities, history, recaps, radar, Claude and MCP), and its rows show the canonical name. The song key keeps the credited artist, so songs never merge across an alias. **Album**: grouped by (artist, album name).
- **Deleted plays**: a deleted play moves to the trash and counts nowhere: no stat, entity, history, recap, taste profile, Claude tool or MCP tool reads it. It stays deleted when the same play arrives again: by its dedupe key from any source, by an api row inside a deleted live play's match window, and by an export row inside a deleted api or live play's match window (the export row takes its place in the trash). Emptying the trash deletes the rows for good but keeps that block.
- **Context dimensions** (used by skip profiles, and all but `startMode` by the skip split). Only plays with a known outcome:
  - `hourBucket`: `night` 00-05, `morning` 06-11, `afternoon` 12-17, `evening` 18-23 (local hour).
  - `dayType`: `weekend` on the `weekendDays` setting's ISO weekdays (default 5, 6: Friday and Saturday), else `weekday`. Decided at query time, so a change applies to all stored plays.
  - `shuffle`: `on` / `off`.
  - `device`: the device enum below.
  - `startMode`: the start kind, as in How plays start: `chosen`, `playedOn`, `nextBack` or `other`; no value when `reason_start` is null. Until December 2026 it was `chosen` (with `backbtn`) or `auto` (`trackdone`, `fwdbtn`). The skip split leaves it out: a play started by next follows a skip and is skipped about half the time whatever the song, so as a context it marked songs as the wrong moment for how the owner was listening.
- **Moment split** (`GET /api/stats/skips/split`). A skip is not a dislike: a song played through in some contexts and skipped in others was skipped at the wrong moment. For each song with at least `minPlays` (default 8) plays with a known outcome in the range:
  1. For each context dimension value (hour bucket, day type, shuffle, device) with at least `minContextPlays` (default 5) of that song's plays, compute that context's skip rate.
  2. A context **works** if its skip rate is `<= 1/3`. A context **fails** if its skip rate is `>= 2/3`.
  3. Classes, checked in this order:
     - `keeper`: overall skip rate `< 0.25`.
     - `wrong_moment`: at least one context works AND at least one context fails.
     - `skipped_everywhere`: overall skip rate `>= 0.75` AND no context works. A description, not a verdict: nothing removes or drops a song for this class alone.
     - `mixed`: everything else (skipped often, but no clear context pattern in the data).
  `bestContext` / `worstContext` are the qualifying contexts with the lowest / highest skip rate.
- **Era** (`/api/stats/eras`): top N artists by hours in the range; for each, hours per local month across a continuous month axis, the month with the most hours (`peakMonth`), and first/last play of all time (not limited to the range).
- **Trip**: plays ordered by time, ignoring rows without `conn_country` (all API rows). A trip is a maximal run of consecutive plays whose country is not `HOME_COUNTRY` (unset: the country with the most plays; `homeCountry` is `null` when no play has a country); a single home-country play ends it. A trip can span several countries. Trips with fewer than `minPlays` plays (default 5) are dropped. `days` counts local days from first to last play inclusive. Trip plays count all kinds (country is about location); `hours` and `topTracks` count music only.
- **Forgotten**: songs with at least `minListens` listens (all time) and no play of any kind in the last `days` days.
- **Discovery**: a song (by `songKey`) or artist is new in the month of its first music play, all time (any play, short ones included; local days). `newShare` is the month's hours on songs first played that month over the month's hours. The month the history starts in is left out, since everything in it is new.
- **Comeback**: an artist with 3 h or more, then 6 or more *active* months (months with 1 h or more of any music) each under 15 minutes of that artist, then a month at 15 minutes or more, with 1 h or more from that month on. Months with no listening at all are skipped, so a break from all music is not a comeback. `lastBefore` is the last play day of the last month at the floor before the gap, `returned` the first play day of the month back; `hoursBefore` counts up to the gap, `hoursSince` from the return on. An artist can come back more than once. Forgotten lists songs; comebacks list artists who returned.
- **Loyalty**: a loyal year is a calendar year with 2 h or more of the artist. Artists with 2 or more loyal years are listed, by loyal years, then the longest run of consecutive loyal years, then hours.
- **Streak**: consecutive local days with at least one listen. The current streak is the run that reaches today or yesterday (today may not have a listen yet), over all time.
- **Session**: music plays in time order; a play starts at `ts - ms_played` (`ts` is when it ended). A new session starts when a play starts more than 15 minutes after the previous one ended. A session's length is wall time from its first start to its last end.
- **Week best** (`stats/week` `topArtist`, `topTrack`): the artist and the song with the most hours this week so far. Ties go to the artist name, then the song key, first in alphabetical order.
- **Day usual** (`stats/week` `days[].usual`): the mean of the hours of the whole same weekday in each earlier week `usual` counts (the four weeks before the week, those the history covers whole). Today's bar is so far; its usual is the whole day.
- **Repeats** (`stats/week` `repeats`): a listen this week is a repeat when the same song (`songKey`) had a listen earlier in the same week, by time of play. Listens before the week do not count. `share = repeats / listens`, `null` with no listens.
- **Moments** (`stats/moments`): records and new artists count only once the history started at least 28 days before the week (with less, every week sets records and every artist is new). A new artist is one whose first music play of all time (any play, short ones included) is this week.
- **On repeat** (`stats/on-repeat`): a song with 5 or more listens in the last 14 local days (today included) and at least twice its usual. Its usual is its listens in the 182 days before those 14, times 14, over the days of those 182 the history covers (0 when it covers none, so a song in a history younger than two weeks needs only the 5 listens). Ranked by listens minus usual, then listens, then song key.
- **Records**: in the range, the local day, week (Monday start) and month with the most hours, the song with the most listens in one day, and the longest session. Ties go to the earliest.
- **Milestones**: the play that took a song to its 10th, 25th, 50th, 100th, 250th, 500th or 1000th listen; an artist to 10, 50, 100, 250, 500 or 1000 hours; all music to 100, 500, 1000, 2500, 5000 or 10000 hours. Counted over all time; the range picks which crossings are listed (by local day).
- **Release decade and listening age**: the release year is the first four digits of the track's `release_date` (Spotify gives a year, a month or a day). Listening age is the time-weighted median release year: sort the range's dated hours by release year; it is the first year at which the running total reaches half of them. Plays of songs with no release date are left out; `coverage.share` is the dated share of hours, `coverage.playsShare` of plays.
- **Podcasts**: plays with `kind = "episode"`, grouped by show name; hours are `ms_played` only.
- **Export vs API and live**: export rows are the source of truth. Importing an export deletes API and live rows from the export's first to last timestamp (plus 999 ms, since export timestamps have second precision), and the poller and the watcher ignore plays at or before the newest export row (+999 ms). `apiPlaysRemoved` counts both.
- **Live plays** (`source: "live"`): the `watch` job polls `GET /me/player` and turns state changes into plays. `ms_played` is the progress it observed (pauses excluded, forward seeks capped at wall time). `skipped` is true when the track changed before its last 5 s, like Spotify's flag on `fwdbtn`; the outcome comes from `reason_end` and the time played, as for export rows. `reason_end` is `trackdone` (reached the last 5 s), `fwdbtn` (changed earlier) or `endplay` (playback stopped); `reason_start` is the previous play's `trackdone`/`fwdbtn`, else `null`. All three are inferred, not Spotify's values. A gap between polls over `2 x WATCHER_IDLE_SECONDS + 30 s` leaves the end unknown (`skipped`, `reason_end` null). `device` comes from the Spotify device name and type; `contextUri` is the playlist or album played from. A watcher that starts mid-track counts the part before its first poll as played.
- **History start** (`historyStart` setting): plays on a local day before it are never stored, whichever path brings them (export import, recently-played poll, watcher). Saving the setting only filters what arrives from then on; plays already stored are removed only by `POST /api/settings/history-start`. Clearing it removes nothing and restores nothing: removed plays return only by importing the export again.
- **One play, two sources**: recently-played reports the same play the watcher saw. An API play matches a live row of the same track when its `played_at` falls between the live row's `ts - ms_played - 15 s` and `ts + 60 s`. The live row wins: the poller skips a matched API play (`skippedCoveredByLive`), and a live row recorded after the API row replaces the nearest matching one.

### Definitions: more stats (November 2026)

- **Listening calendar**: music hours (see Hours) and plays on each local day of one calendar year; only days with plays are listed.
- **Session habits**: sessions as defined above (Session), over the range's music plays. `perDay` is sessions over days with a session (a session belongs to the local day of its first play); `averageMinutes` is the mean wall time; a session starts in the local hour stored with its first play (the hour that play ended); `usualStart` is the hour with the most starts, ties to the earliest.
- **How plays start**: counted over export rows with a `reason_start` (Spotify's own start reason); API rows have none and live rows infer theirs, so both are left out and `coverage` says how many plays count. `chosen`: `clickrow` or `playbtn` (a row clicked, a search result, the play button); `playedOn`: `trackdone` (the song before ended and this one followed: the queue, an album, a playlist, autoplay); `nextBack`: `fwdbtn` or `backbtn`; `other`: any other reason (`appload`, `remote`, `trackerror`, `unknown`). `shuffled` counts those plays with `shuffle` on. Shares are of counted plays. `skipRates` is the skip rate of each kind's counted plays whose ending is known (see Outcome). The skip context `startMode` uses the same kinds.
- **Variety**: per local week (Monday start, as Records), `artists` counts artists with at least one listen that week and `topShare` is the hours on the week's 10 artists with the most hours over the week's hours. `averageArtists` and `averageTopShare` are plain means over the weeks with plays.
- **Seasonal favourites**: per artist (by hours) and song (by listens), per calendar year and local month. A month *peaks* in a year when it holds at least 1 h (artist) or 5 listens (song) and at least 3 times the mean of that year's other months with any music. A year with music in fewer than 6 months is not judged. A calendar month that peaks in 2 or more years is a season; items with a season are listed by the number of peak years, then by the amount in them.
- **Staying power**: per song, over all time, its local days with a listen. Its first run starts on its first listen day; each later listen day within 30 days of the one before extends it, and it ends at the last listen day before a gap of more than 30 days. `days` is calendar days from the first to the last day of the run, inclusive; `activeDays` the days with a listen in it. A song *entered rotation* when `activeDays` is 2 or more; `medianDays` and `medianActiveDays` are over those songs. The range picks songs by their first listen day. A run is `ongoing` when no gap has ended it and its last listen is within 30 days of today.
- **What encore found**: a suggestion is a weekly pick (when it was picked), a `new` song in a set (when the set change that added it was made, else when the set was made), or a track of a release in New from your artists (when encore first saw the release). A song suggested more than once counts once, from its first suggestion, with every source. A song listened to (see Listen) at or before that moment is left out (`heardBefore`): it was not new. `listens` and `hours` count only plays after the suggestion. The range picks suggestions by the local day of the first suggestion.
- **Obsession**: per song, its listens per local day over all time. Its burst is the 7 days in a row with the most listens (the earliest on a tie), trimmed to its first and last listen day. The burst is an obsession when it holds at least 8 listens; at least 5 times the song's usual weekly listens, which are the listens outside the burst over the weeks from its first listen day to today, less the burst's 7 days (1 week at least); and the 28 days after its last day hold at most a quarter of its listens. A burst that ended less than 28 days ago is not judged. One burst per song; the range picks bursts by their first day.

### Enums

- `device`: `ios`, `android`, `mac`, `windows`, `linux`, `web`, `console`, `tv`, `speaker`, `car`, `unknown`, `other`. Derived from the export `platform` string, or for live rows from the Spotify device name and type (raw value kept server-side). API rows are always `unknown`: recently-played has no device field.
- `kind`: `track`, `episode`, `audiobook`, `video`.
- `source`: `export`, `api`, `live`.

### Shared shapes

`Stats` (used inside many responses):

```json
{ "hours": 47.34, "plays": 810, "listens": 692, "skips": 235, "skipRate": 0.302, "earlySkips": 180,
  "firstPlayed": "2024-12-06T12:19:36.000Z", "lastPlayed": "2026-11-06T17:16:17.000Z" }
```

`Song` = song identity + `Stats`:

```json
{ "songKey": "like you do|joji", "uri": "spotify:track:4vgU9MGJwhgBEtlO8mMN49", "name": "Like You Do", "artist": "Joji",
  "album": "Nectar", "albumArtUrl": "https://i.scdn.co/image/...", "hours": 8.41, "plays": 166, "listens": 121,
  "skips": 44, "skipRate": 0.265, "earlySkips": 36, "firstPlayed": "...", "lastPlayed": "..." }
```

`albumArtUrl` is `null` until art is found. The `art` job fills it from Spotify's public oEmbed endpoint (300 px); track enrichment replaces it with the Web API's largest album image (640 px). A song's art falls back to any version of it that has art.

Artist rows (top artists, eras, skips, search, the artist page, the overview's `topArtist`) carry `imageUrl`: the Spotify image of the artist credited first on the artist's tracks, or `null` until enrichment fetched it.

`SkipProfile`: an object keyed by context dimension; each value is a list sorted by plays, descending.

```json
{ "hourBucket": [{ "value": "evening", "plays": 53, "skips": 10, "skipRate": 0.189 }],
  "dayType": [...], "shuffle": [...], "device": [...], "startMode": [...] }
```

## Health and status

### `GET /api/health` (public)

`{ "ok": true }`

### `GET /api/status`

```json
{
  "timezone": "Europe/London",
  "weekendDays": [5, 6],
  "homeCountry": "GB",
  "spotify": {
    "connected": true,
    "userId": "abc123",
    "scopes": ["user-read-recently-played", "..."],
    "missingScopes": ["user-read-playback-state"],
    "paused": null,
    "pacing": { "minIntervalMs": 2000, "queued": { "interactive": 0, "background": 1 }, "calls": 4210 }
  },
  "poll": { "lastRunAt": "...", "lastSuccessAt": "...", "lastError": null,
            "lastResult": { "received": 50, "inserted": 2, "skippedCoveredByExport": 0 } },
  "enrichment": { "total": 5472, "enriched": 14, "failed": 0, "withArt": 812,
                  "artists": { "total": 310, "fetched": 120, "withImage": 118 },
                  "lastRunAt": "...", "lastSuccessAt": "...", "lastError": null,
                  "lastResult": { "tracks": 1, "artists": 0, "failed": 0 },
                  "art": { "lastRunAt": "...", "lastSuccessAt": "...", "lastError": null,
                           "lastResult": { "attempted": 1, "found": 1, "failed": 0 } } },
  "import": { "lastImportAt": "...", "result": { "...": "ImportResult, see POST /api/import" } },
  "tags": { "songs": 5055, "tagged": 0, "coverage": 0 },
  "plays": { "plays": 39821, "music": 39338, "api": 10, "live": 152 },
  "live": { "watch": { "lastRunAt": "...", "...": "same shape as poll" }, "radar": { "...": "..." }, "library": { "...": "..." }, "living": { "...": "..." } },
  "integrations": { "discord": false, "mcp": true },
  "ai": { "configured": true, "provider": "anthropic", "model": "claude-opus-5-6", "webSearch": true },
  "llm": {
    "configured": true, "model": "claude-opus-5-6", "month": "2026-11",
    "spentUsd": 1.18, "capUsd": 100, "remainingUsd": 98.82, "exhausted": false,
    "byFeature": [{ "feature": "picks", "calls": 6, "usd": 0.64 }],
    "jobs": { "picks": { "lastRunAt": "...", "lastSuccessAt": "...", "lastError": null, "lastResult": { "week": "2026-11-09", "picks": 5 } },
              "digest": { "...": "same shape" }, "outcomes": { "...": "same shape" } },
    "schedule": { "enabled": true, "picks": { "weekday": 5, "hour": 10 }, "digest": { "weekday": 5, "hour": 9 } }
  }
}
```

- `timezone`: the `TIMEZONE` used for every local day, hour and weekday. Format `ts` values in it to match the buckets.
- `weekendDays`: ISO weekdays that count as the weekend (`dayType`). Use it wherever the UI labels weekends.
- `homeCountry`: `HOME_COUNTRY`, or the country with the most plays when unset; `null` when no play has a country.
- `spotify.paused` is `null` or `{ "reason": "rate_limited" | "quota_exceeded", "until": "...", "since": "..." }`. While paused, the server makes no Spotify calls. `quota_exceeded` means the developer-account quota was hit; the pause lasts `QUOTA_BACKOFF_HOURS` (default 12) and the UI should show it.
- `missingScopes`: scopes the server asks for that the stored grant lacks. Reconnect to grant them.
- `spotify.pacing`: every Web API call goes through one queue, one call at a time, at least `SPOTIFY_MIN_INTERVAL_MS` (default 2000) apart. Calls made for a request (HTTP, Discord, MCP) go before calls made by scheduled jobs. `queued` counts calls waiting now; `calls` counts calls since the process started. The oEmbed art lookup is not a Web API call and is not paced.
- `poll.lastResult` also has `skippedCoveredByLive` (API plays the watcher already stored). It may be `{ "skipped": "spotify_not_connected" }`. `lastRunAt`/`lastSuccessAt` are `null` before the first run. `import` is `null` before the first import.
- `enrichment.failed`: tracks given up on after 3 failed lookups. `withArt`: tracks with an `albumArtUrl`.
- Enrichment makes one Web API call per run (`ENRICH_INTERVAL_SECONDS`, default 120): `GET /tracks/{id}` (metadata, 640 px art, artist ids) or `GET /artists/{id}` (image), whichever pending item has more listens. `enrichment.art` is the oEmbed job (`ART_INTERVAL_SECONDS`, default 4). Spotify applies its quota per endpoint, so a `QUOTA_EXCEEDED` answer pauses only that endpoint (listed in `spotify.pausedRoutes`); `spotify.paused` is set only by an ordinary 429, which pauses every call. Enrichment stops while its endpoint is paused; the oEmbed job does not use the Web API and continues.
- `integrations`: whether the Discord endpoint (`DISCORD_APPLICATION_ID`, `DISCORD_PUBLIC_KEY`, `DISCORD_OWNER_ID`) and `/mcp` (`MCP_TOKEN` or `MCP_OAUTH`) are configured.
- `enrichment.artists`: artists learned from enriched or polled tracks; `fetched` had their `GET /artists/{id}` lookup.
- `tags`: `songs` known (distinct song keys in `tracks`), `tagged` songs with tags, `coverage` = tagged / songs (0..1, not rounded).
- `plays`: stored rows: all kinds, music only, and rows by source `api` and `live` (the rest are `export`).
- `live`: the `watch`, `radar`, `library` and `living` jobs, same shape as `poll`. `watch.lastResult` is `{ "current": Observation | null, "inserted", "replacedApi", "coveredByExport", "playing" }` for the last tick, or `{ "current", "skipped": "spotify_not_connected" | "spotify_paused", "until"? }`.
- `ai`: the AI provider in use. `configured: false` means the settings lack a model and an API key (or, for `openai-compatible`, a base URL); every AI route then returns `503 llm_not_configured`. `provider`: `anthropic`, `openai`, `google` or `openai-compatible`. `model` is `null` only for `openai-compatible` with no model set. `webSearch`: whether weekly picks and liner notes can search the web; `false` for `openai-compatible`, where picks carry no source.
- `llm`: AI spend for the current local month against `MONTHLY_BUDGET_USD`. `exhausted: true` means every AI endpoint returns `402` and scheduled AI jobs skip until the next month. `configured` and `model` repeat `ai`. `schedule`: when the weekly picks and digest jobs run (ISO weekday 1-7 and local hour, from `PICKS_WEEKDAY`/`PICKS_HOUR` and `DIGEST_WEEKDAY`/`DIGEST_HOUR`); `enabled` is `JOBS_ENABLED`. `byFeature` features: `sets`, `picks`, `ask`, `notes`, `digest`, `dj`, `library`, `verify` (the settings check). Job `lastResult` may be `{ "skipped": "not_due" | "budget_exceeded" | "llm_not_configured" | "spotify_not_connected" | "attempts_exhausted" }`; the `digest` job runs without AI too and stores recaps with the numbers alone (`{ "generated": ["monthly:2026-10"] }`). When Discord posting is configured, `picks` and `digest` results also carry `publish: { "posted": ["picks:2026-11-09"] }` or `publish: { "error": "..." }` (see Discord). `outcomes.lastResult` has set and pick outcome refresh counts and, once a day, `library` (pick library state).


## Auth (passkeys)

Use `@simplewebauthn/browser` on the client: pass the options JSON to `startRegistration({ optionsJSON })` / `startAuthentication({ optionsJSON })` and send the result back as `response`. Passkeys are discoverable (no username). The server keeps challenges in memory for 5 minutes; each is single-use.

### `GET /api/auth/session` (public)

`{ "authenticated": false, "setupRequired": true, "setupTokenConfigured": true }`. `setupRequired` is true while no passkey exists. `setupTokenConfigured` is false when `SETUP_TOKEN` is unset: no first passkey can be registered until it is set in env.

### `POST /api/auth/setup/verify` (public)

Body `{ "setupToken": string }`. Lets a first-run wizard check the token before the passkey ceremony. `200 { "valid": true }`; `403 setup_token_invalid`; `409 setup_complete` once a passkey exists. Rate-limited like every write to `/api/auth/*`. The token must still be sent to `register/options` and `register/verify`.

### `POST /api/auth/register/options`

Body `{ "setupToken"?: string }`. Returns WebAuthn `PublicKeyCredentialCreationOptionsJSON`.
- No passkey yet: `setupToken` must equal `SETUP_TOKEN`, else `403 setup_token_invalid`.
- Passkey exists: needs a session (`401` otherwise); `setupToken` is ignored.

### `POST /api/auth/register/verify`

Body `{ "setupToken"?: string, "response": RegistrationResponseJSON }`. Same rules as above. `200 { "registered": true }`. Registering the first passkey also signs you in (sets the cookie). `400 verification_failed` on a bad or replayed response.

### `POST /api/auth/login/options`

No body. Returns `PublicKeyCredentialRequestOptionsJSON`.

### `POST /api/auth/login/verify`

Body `{ "response": AuthenticationResponseJSON }`. `200 { "authenticated": true }` and sets the cookie. `400 passkey_rejected` (unknown passkey) or `400 verification_failed`.

### `POST /api/auth/logout`

`200 { "authenticated": false }`; deletes the session.

## Settings

Runtime configuration, edited from the dashboard. Boot config (`HOST`, `PORT`, `DATABASE_PATH`, `WEB_DIST`, `PUBLIC_BASE_URL`, `SPOTIFY_REDIRECT_URI`, `SETUP_TOKEN`, `SECRETS_KEY`, `JOBS_ENABLED`, `JOBS_DISABLED`, `LLM_PRICES`) stays in env and is not listed here.

- Precedence: an env var of the field's name (`env`), when set, wins and the field is `locked`; else the stored value (`source: "db"`); else the default (`source: "default"`).
- Services read settings on each use. Every change applies without a restart: job intervals re-time waiting jobs at once, schedules (picks, digest) apply at the next hourly check, and a running job uses the new value from its next run.
- Secrets (`secret: true`) are never returned. A field shows `set`, `source` and `hint` (the last 4 characters of a value of 16 or more characters, else `null`). Stored secrets are encrypted with `SECRETS_KEY`. Without it, `secretStorage.available` is false, saving a secret fails with reason `secrets_key_missing`, and env-provided secrets still work. `unreadable: true` marks a stored secret that the current `SECRETS_KEY` cannot open (the key changed); it acts as unset until saved again.

### `GET /api/settings`

```json
{
  "groups": [
    { "id": "locale", "fields": [
      { "key": "timezone", "env": "TIMEZONE", "type": "timezone", "secret": false, "value": "Asia/Kuwait", "default": "UTC",
        "source": "env", "locked": true, "set": true, "hint": null, "unreadable": false, "stored": true, "options": ["Africa/Abidjan", "..."] },
      { "key": "weekendDays", "env": "WEEKEND_DAYS", "type": "weekdays", "secret": false, "value": [5, 6], "default": [5, 6],
        "source": "default", "locked": false, "set": true, "hint": null, "unreadable": false, "stored": false, "min": 1, "max": 7, "unit": "weekday" }
    ] },
    { "id": "ai", "fields": [
      { "key": "aiApiKey", "env": "AI_API_KEY", "type": "string", "secret": true, "value": null, "default": null,
        "source": "db", "locked": false, "set": true, "hint": "WXYZ", "unreadable": false, "stored": true }
    ] }
  ],
  "secretStorage": { "available": true, "envVar": "SECRETS_KEY" }
}
```

- `type`: `string`, `integer`, `number`, `boolean`, `enum` (pick from `options`), `timezone` (IANA, `options` lists the zones the server accepts), `weekdays` (array of ISO weekdays 1-7, no repeats, returned sorted), `date` (a local day `YYYY-MM-DD` in the configured timezone, not after today there).
- `stored`: the settings table holds a valid value for this field, whatever the `source`. With `source: "env"`, it is the value that applies once the env var is removed and the server restarts.
- `min`/`max` bound numbers (for `weekdays`, each day). `unit`: `ms`, `seconds`, `minutes`, `hours`, `days`, `usd`, `usdPerMTok` (USD per million tokens), `weekday` (ISO 1-7), `hour` (local 0-23).
- `value` is `null` for secrets and for unset optional fields; `set` is false for the latter.

Fields by group (env var in brackets; `*` = secret):

| Group | Fields |
| --- | --- |
| `spotify` | `spotifyClientId` [SPOTIFY_CLIENT_ID] |
| `locale` | `timezone` [TIMEZONE], `homeCountry` [HOME_COUNTRY], `weekendDays` [WEEKEND_DAYS, e.g. `5,6`] |
| `ai` | `aiProvider` [AI_PROVIDER: `anthropic`, `openai`, `google`, `openai-compatible`], `aiModel` [AI_MODEL], `aiApiKey`* [AI_API_KEY], `aiBaseUrl` [AI_BASE_URL], `aiInputPrice`, `aiOutputPrice` [AI_INPUT_PRICE, AI_OUTPUT_PRICE], `claudeApiKey`* [ANTHROPIC_API_KEY] and `claudeModel` [LLM_MODEL] (earlier names, used for Anthropic when `aiApiKey` or `aiModel` is unset), `monthlyBudgetUsd` [MONTHLY_BUDGET_USD], `defaultMaxPerArtist`, `defaultMaxPerAlbum`, `defaultNewSongs` [DEFAULT_*] |
| `picks` | `picksPerWeek`, `picksFarOut`, `picksWeekday`, `picksHour` [PICKS_*] |
| `digest` | `digestWeekday`, `digestHour` [DIGEST_*] |
| `dj` | `djReplanner`, `djReplanTimeoutSeconds`, `djSkipTrigger` [DJ_*] |
| `discord` | `discordApplicationId`, `discordPublicKey`, `discordOwnerId`, `discordBotToken`*, `discordGuildId`, `discordChannelId` [DISCORD_*] |
| `mcp` | `mcpToken`* [MCP_TOKEN], `mcpOAuth` [MCP_OAUTH, `true` or `false`] |
| `access` | `adminToken`* [ADMIN_TOKEN] |
| `history` | `historyStart` [HISTORY_START, e.g. `2024-01-01`] |
| `backup` | `backupIntervalHours`, `backupKeep`, `backupS3Endpoint`, `backupS3Bucket`, `backupS3Region`, `backupS3AccessKeyId`*, `backupS3SecretAccessKey`* [BACKUP_*] |
| `alerts` | `alertNtfyUrl`, `alertNtfyTopic`*, `alertNtfyToken`*, `alertDiscordWebhookUrl`*, `alertDiscordChannel`, `alertPollStaleHours` [ALERT_*] |
| `jobs` | `pollIntervalSeconds`, `enrichIntervalSeconds`, `enrichBatchSize`, `artIntervalSeconds`, `spotifyMinIntervalMs`, `quotaBackoffHours`, `watcherActiveSeconds`, `watcherIdleSeconds`, `watcherBackoffMaxSeconds`, `radarMinListens`, `radarIntervalMinutes`, `radarArtistsPerRun`, `radarRecheckDays`, `radarBaselineDays`, `librarySyncHours`, `libraryPageSeconds` |

Defaults and bounds match the table in [configuration.md](configuration.md).

### `PATCH /api/settings`

Body: an object of field key to value, e.g. `{ "timezone": "Europe/London", "picksHour": 8, "aiApiKey": "sk-..." }`. `null` or `""` clears the stored value (the default applies again). The patch is checked as a whole: one bad field and nothing is saved.

`200`: the `GET` shape plus `changed` (keys whose effective value changed) and `effects`:

| Effect | When |
| --- | --- |
| `{ "type": "spotify_disconnected" }` | The Spotify client id changed while connected. The grant belongs to the old app; connect again. Switching back to the old id restores it. |
| `{ "type": "timezone_forward_only" }` | The timezone changed. Local day, hour and weekday are stored with each play at insert time, so only plays stored from now on use the new zone. Set it before the first import. |
| `{ "type": "discord_commands_registered", "count": 9 }` | The Discord application id, bot token or guild id changed and the bot token and guild id are set: guild commands were registered again. |
| `{ "type": "discord_registration_failed", "message": "..." }` | Same, but Discord refused. The settings are saved; fix them or retry with `POST /api/settings/discord/register`. |

`400 invalid_settings` with `details: [{ "key", "reason", "message" }]`, `reason` one of `invalid`, `unknown`, `locked` (set by env; change it there), `secrets_key_missing`.

No setting needs a restart.

### `POST /api/settings/adopt-env`

No body. Copies the current value of every env-provided field into the settings table (secrets encrypted with `SECRETS_KEY`), so the owner can then remove the env vars without a gap. Env keeps precedence: no effective value changes, every field keeps `source: "env"` and `locked: true`, and no effect runs (no Spotify disconnect, no Discord registration, no reschedule). After an env var is removed and the server restarts, the field reads `source: "db"` with the same value. Running it again writes nothing.

`200`: the `GET` shape plus:

- `adopted`: keys written by this call. A key whose stored value already matches env is not written and not listed.
- `replaced`: keys in `adopted` whose stored value differed from env and was overwritten.
- `skipped`: `[{ "key", "reason" }]`, `reason` `secrets_key_missing` (a secret, and `SECRETS_KEY` is not set) or `invalid` (the env value fails the field's validation).

Secret values are never returned or logged.

### `GET /api/settings/history-start`

Query `before` (`YYYY-MM-DD`, required). What applying that date would delete: every stored play, of any kind, on a local day before it. Nothing changes.

```json
{ "plays": 269, "firstDay": "2021-05-16", "lastDay": "2021-09-27", "hours": 11.9 }
```

`firstDay` and `lastDay` are `null` when `plays` is 0. `hours` sums `ms_played` (API rows have none). `400 invalid_request` on a malformed date.

### `POST /api/settings/history-start`

Body `{ "historyStart": "2024-01-01" }`. In this order:

1. Validates the date like `PATCH` would (`400 invalid_settings`: malformed, not a real day, after today in the configured timezone, or `locked` when `HISTORY_START` sets a different date).
2. When plays would be deleted, writes a snapshot of the database with SQLite `VACUUM INTO` to `backups/encore-<UTC timestamp>.db` next to the database file. If it fails: `500 snapshot_failed`, nothing saved, nothing deleted.
3. Saves the setting (skipped when `HISTORY_START` sets this same date).
4. Deletes the plays on a local day before the date, in one transaction. Only `plays` rows: tracks, artists, tags, notes and every other table stay.

`200`: the `GET /api/settings` shape plus `removed` (the `GET /api/settings/history-start` shape, counted inside the delete) and `snapshot` (the file name, or `null` when nothing was deleted). Running it again with the same date deletes nothing and writes no snapshot.

Open plan items keep the play counts in their `evidence` until the next library pass refreshes them. Stored recaps (`/api/digests`) keep their text.

### `POST /api/settings/ai/verify`

Body `{ "provider"?, "model"?, "apiKey"?, "baseUrl"?, "inputPrice"?, "outputPrice"? }`: unsaved values to check over the saved ones (`inputPrice` and `outputPrice` in USD per million tokens, both or neither) (send `{}` to check the saved settings). A `provider` other than the saved one, without `model`, checks that provider's default model, and without `apiKey` checks no key. A `baseUrl` other than the saved one, without `apiKey`, is checked with no key: the saved key only goes to the saved base URL. Makes one short call through the AI layer: it is recorded in the spend ledger as `verify` (a few tokens) and the monthly cap applies (`402`). Nothing is stored. `200 { "valid": true, "provider", "model" }` (`model` as the provider reported it) or `{ "valid": false, "provider", "model", "message" }` when the provider rejects the key (`401`/`403`), does not know the model (`404`) or refuses the request (`400`/`422`). `409 llm_not_configured` when there is no model, or no key (no base URL for `openai-compatible`); `409 llm_price_required` for an `openai-compatible` model with no price on a server that is not local; `502 llm_failed` when the provider cannot be reached or fails otherwise. `POST /api/settings/claude/verify` is the same route under its earlier name.

### `POST /api/settings/discord/register`

Body `{}`. Registers the guild commands now. `200 { "registered": 9, "commands": ["now", "..."] }`. `409 discord_not_configured` (application id, public key or owner id missing), `409 discord_registration_unavailable` (bot token or guild id missing), `502 discord_failed`.

## Backups

Scheduled snapshots of the database, written with SQLite `VACUUM INTO` to `backups/` next to the database file as `encore-backup-<UTC timestamp>.db`. The `backup` job runs every `backupIntervalHours` (default 24) and keeps the newest `backupKeep` (default 14); older scheduled backups are deleted. Snapshots taken before a history-start delete (`encore-<UTC timestamp>.db`) share the directory, are listed, and are never pruned.

When `backupS3Endpoint`, `backupS3Bucket`, `backupS3AccessKeyId` and `backupS3SecretAccessKey` are set, each backup is also uploaded to that S3-compatible bucket under its file name, and the bucket keeps the same newest `backupKeep`. A failed upload fails the run after the local copy is saved. A failure is the job's `lastError`, and raises an alert (see Alerts).

### `GET /api/backups`

```json
{
  "local": [{ "name": "encore-backup-2026-11-18T03-00-00Z.db", "size": 52428800, "createdAt": "2026-11-18T03:00:01.000Z" }],
  "remote": [{ "name": "encore-backup-2026-11-18T03-00-00Z.db", "size": 52428800, "createdAt": "2026-11-18T03:00:05.000Z" }],
  "remoteError": null,
  "running": false,
  "job": { "lastRunAt": "2026-11-18T03:00:00.000Z", "lastSuccessAt": "2026-11-18T03:00:05.000Z", "lastError": null }
}
```

Newest first. `remote` is `null` when no bucket is set. When listing the bucket fails, `remote` is `[]` and `remoteError` says why (no credentials in it).

### `POST /api/backups`

No body. Runs a backup now, as the job would, and records it in the job state. `200 { "backup": { "file", "size", "pruned": [names], "remote": { "uploaded", "pruned" } | null }, "job" }`. `409 backup_running` while one runs; `502 backup_failed` with the reason as the message.

### `GET /api/backups/:name/download`

Query `from` `local` (default) or `remote`. Streams the file as an attachment (`application/vnd.sqlite3`). Only names encore writes (`encore-*.db`) are served; anything else, or a missing file, is `404 backup_not_found`.

## Export

### `GET /api/export/plays`

Query `format` `csv` (default) or `json`. Every stored play, oldest first, streamed as an attachment named `encore-plays-<local day>.<format>`. Columns (CSV header, JSON keys):

| Column | Value |
| --- | --- |
| `timestamp` | UTC, ISO 8601 |
| `day`, `hour` | Local day and hour in the timezone the play was stored with |
| `kind` | `track` or `episode` |
| `name`, `artist`, `album` | Song, artist and album; for an episode its name and show, no album |
| `uri` | Track or episode URI |
| `msPlayed` | Milliseconds played; empty (`null`) for recently-played rows |
| `outcome` | `through`, `early`, `midway`, `interrupted` (see Metric definitions), empty when unknown or for episodes |
| `device`, `source` | The device enum and `export`, `api` or `live` |

CSV follows RFC 4180: CRLF line ends, fields with a comma, quote or line break quoted, quotes doubled. A text field that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'` so a spreadsheet shows it as text instead of running it as a formula; numbers are untouched. JSON is one array of objects and keeps every value as stored. `ip_addr` is never stored, so it is never exported.

## Alerts

The `alerts` job checks once a minute and sends one alert when an incident starts and one ("Resolved: ...") when it clears, to every channel set: ntfy (`alertNtfyUrl` + `alertNtfyTopic`, `alertNtfyToken` as a bearer token when set), a Discord webhook (`alertDiscordWebhookUrl`), and the Discord channel used for posts (`alertDiscordChannel`, needs the bot token and channel ID). An alert no channel accepted is tried again on the next check; channel failures are the job's `lastError`. Alert text never holds a secret setting's value.

| Incident | Starts | Clears |
| --- | --- | --- |
| Not logging plays | Spotify is connected and the poll job has not succeeded for `alertPollStaleHours` (default 2) | The poll succeeds, or Spotify is disconnected |
| Spotify sign-in | Refreshing the Spotify token fails (revoked access disconnects Spotify) | Spotify grants a token again |
| Quota | An endpoint is paused after `QUOTA_EXCEEDED`, one incident per endpoint | The pause ends |
| Backup | The last backup run failed | A backup succeeds |
| Claude cap | A Claude key is set and the month's spend reached `monthlyBudgetUsd` | A new month or a higher cap |

### `GET /api/alerts`

```json
{ "channels": ["ntfy"], "open": [{ "key": "backup", "title": "Backup failed", "since": "2026-11-18T03:01:00.000Z" }], "job": { "lastRunAt": "...", "lastSuccessAt": "...", "lastError": null } }
```

`channels`: `ntfy`, `discord_webhook`, `discord_channel`, the ones set.

### `POST /api/alerts/test`

No body. Sends a test alert to every channel. `200 { "results": [{ "channel": "ntfy", "ok": true }, { "channel": "discord_webhook", "ok": false, "error": "Discord webhook answered 404" }] }`. `409 alerts_not_configured` when no channel is set.

## Onboarding

### `GET /api/onboarding`

State of each first-run step after sign-in. The steps before sign-in come from `GET /api/auth/session` (`setupRequired`, `setupTokenConfigured`) and `POST /api/auth/setup/verify`.

```json
{
  "complete": false,
  "order": ["passkey", "spotifyApp", "spotifyConnect", "locale", "import", "claude", "discord", "mcp"],
  "steps": {
    "passkey": { "required": true, "done": true, "passkeys": 1 },
    "spotifyApp": { "required": true, "done": true, "redirectUri": "https://encore.example/callback", "source": "db", "locked": false },
    "spotifyConnect": { "required": true, "done": false, "userId": null, "missingScopes": ["..."] },
    "locale": { "required": true, "done": true, "timezone": "Europe/London", "source": "db", "locked": false, "playsStored": 0 },
    "import": { "required": true, "done": false, "plays": 0, "exportPlays": 0, "lastImportAt": null },
    "claude": { "required": false, "done": false, "source": "default", "locked": false },
    "discord": { "required": false, "done": false, "interactionsUrl": "https://encore.example/api/discord/interactions", "commandsRegistrable": false },
    "mcp": { "required": false, "done": false, "url": "https://encore.example/mcp", "source": "default", "locked": false }
  },
  "secretStorage": { "available": true, "envVar": "SECRETS_KEY" }
}
```

- `complete`: every `required` step is done.
- `spotifyApp`: a client id is set. Register `redirectUri` in the Spotify app. `spotifyConnect`: a grant for that client id exists; start it with `GET /api/spotify/authorize`.
- `locale.done`: the timezone was chosen (env or stored), not left at the default. Choose it before the import; `playsStored` shows whether plays already carry buckets in the old zone.
- `import.done`: at least one export row is stored. Upload with `POST /api/import`.
- `claude.done`: an AI provider is set up (not verified; use `POST /api/settings/ai/verify`). Its `source` and `locked` describe `claudeApiKey`, the Anthropic key this step stores. `discord.done`: application id, public key and owner id are set; put `interactionsUrl` in the Discord app. `mcp.done`: an MCP token is set or MCP OAuth is on.

## Spotify

### `GET /api/spotify/authorize`

Query: `return` (`setup` or `settings`, default `settings`): where the callback sends the browser back to. `{ "url": "https://accounts.spotify.com/authorize?..." }`. Navigate the browser to `url` (full page, not fetch). PKCE, state valid 10 minutes. `409 spotify_not_configured` while no Spotify client id is set.

### `GET /callback` (public, Spotify redirects here)

Exchanges the code and redirects (302) back to where the flow started: `PUBLIC_BASE_URL/setup?step=spotifyConnect&spotify=<result>` for `return=setup`, `PUBLIC_BASE_URL/settings/spotify?spotify=<result>` otherwise (also for an unknown or forged state). `<result>` is `connected`, `error` (bad state or token exchange failed) or `denied` (owner declined). The target comes from a fixed list, never from the request.

### `POST /api/spotify/disconnect`

Deletes stored tokens. `{ "connected": false }`. A revoked refresh token also disconnects automatically.

### `POST /api/spotify/poll`

Runs the recently-played poll now. `200 { "received": 50, "inserted": 3, "skippedCoveredByExport": 0 }`. `409 spotify_not_connected`; `502 poll_failed` with the reason in `message` (for example a pause).

## Import

### `POST /api/import`

Session or `Authorization: Bearer <ADMIN_TOKEN>`.

`multipart/form-data`, field `files` repeated once per file. Accepts `Streaming_History_Audio_*.json` and `Streaming_History_Video_*.json`; other files are listed in `ignoredFiles`. Max 30 files, 50 MB each. Runs synchronously (about 1-2 s for the full export).

```json
{
  "files": [{ "name": "Streaming_History_Audio_2025.json", "kind": "audio", "rows": 12000, "invalid": 0 }],
  "ignoredFiles": ["ReadMeFirst_ExtendedStreamingHistory.pdf"],
  "rowsParsed": 39811,
  "invalidRows": 0,
  "inserted": 39811,
  "alreadyPresent": 0,
  "deleted": 0,
  "beforeHistoryStart": 0,
  "apiPlaysRemoved": 0,
  "range": { "from": "2021-05-16T06:56:32.000Z", "to": "2026-11-12T21:31:26.000Z" }
}
```

`beforeHistoryStart` counts rows on a local day before the `historyStart` setting; they are not stored. `deleted` counts rows of plays the owner deleted (see [Corrections](#corrections)); they stay deleted. `alreadyPresent` counts the other rows that were already stored. `range` spans the rows inside the history start.

Rows that fail validation are counted in `invalid` and skipped. A file that is not a JSON array is a `400 invalid_export` and nothing is written. `415 multipart_required`, `400 no_files`, `400 too_many_files`, `413 file_too_large`.

## Stats

All under `/api/stats`. All accept `from`/`to` unless noted.

### `GET /api/stats/overview`

```json
{
  "hours": 1444.74, "plays": 39338, "listens": 25093, "uniqueTracks": 5055, "uniqueArtists": 1589,
  "skipRate": 0.345, "shuffleRate": 0.716,
  "firstPlayed": "2021-05-16T06:56:32.000Z", "lastPlayed": "2026-11-13T21:07:27.573Z",
  "topArtist": { "artist": "Mac Miller", "imageUrl": "https://i.scdn.co/image/...", "hours": 118.48, "listens": 1889 },
  "topTrack": { "songKey": "glimpse of us|joji", "uri": "spotify:track:3aBGKDiAAvH2H7HLOyQ4US", "name": "Glimpse of Us", "artist": "Joji", "albumArtUrl": "...", "hours": 9.6, "listens": 137 }
}
```

`uniqueTracks` counts songs (merged). `topArtist`/`topTrack` are by hours and are `null` for an empty range.

### `GET /api/stats/week`

This week so far against the owner's usual. No params.

```json
{
  "from": "2026-11-13", "to": "2026-11-19", "today": "2026-11-15",
  "hours": 6.4, "plays": 141, "listens": 98,
  "usual": { "hours": 8.2, "plays": 180, "listens": 121, "weeks": 4 },
  "topArtist": <as in overview> | null, "topTrack": <as in overview> | null,
  "days": [{ "day": "2026-11-13", "hours": 1.14, "usual": 0.81 }, { "day": "2026-11-19", "hours": null, "usual": 2.17 }],
  "repeats": { "listens": 98, "repeats": 41, "share": 0.418 }
}
```

The week is the recap week that holds today (`from` to `to`; weeks end the day before the recap weekday, as weekly recaps do); the figures cover `from` to now. `usual` is the mean of the same stretch, up to the same local hour, of the four weeks before, counting only weeks the history covers whole (`weeks` says how many); `null` when the history starts inside that span. `topArtist` and `topTrack` are the week's best artist and song (see Week best). `days` is the seven days of the week, `from` first: `hours` is `null` for a day still to come (today counts so far), `usual` is that day's usual (see Day usual), `null` when `usual` is. `repeats` is the week's repetition (see Repeats).

### `GET /api/stats/timeseries`

Params: `period`. Only buckets with plays are returned (fill gaps on the client).

`{ "period": "month", "points": [{ "period": "2026-01", "hours": 62.1, "plays": 1650, "listens": 980 }] }`

### `GET /api/stats/top/artists` | `/top/tracks` | `/top/albums`

Params: `limit` (1-200, default 50), `offset` (default 0), `sort` = `hours` (default) | `listens` | `plays`. `q` (1-200 chars) keeps rows whose name contains it, case-insensitive: the artist name for artists, the song or artist name for tracks, the album or artist name for albums. Stats still count every play of the row in the range. `top/artists` and `top/tracks` also take `weekday` (1-7) and `hour` (0-23) to count only plays in that local weekday and/or hour (one `clock` cell).

- artists: `{ "items": [{ "artist": "Mac Miller", "imageUrl": "...", "songs": 120, ...Stats }] }`
- tracks: `{ "items": [Song] }`
- albums: `{ "items": [{ "album": "Circles", "artist": "Mac Miller", "albumArtUrl": "...", "songs": 14, ...Stats }] }`

### `GET /api/stats/eras`

Params: `limit` (1-30, default 10) top artists by hours. Stacked-chart ready: `series[i].hours[j]` is the hours of that artist in `months[j]`.

```json
{
  "months": ["2026-10", "2026-11"],
  "series": [{ "artist": "Mac Miller", "hours": [5.68, 0.61] }],
  "artists": [{ "artist": "Mac Miller", "imageUrl": "...", "hours": 6.29, "firstPlayed": "...", "lastPlayed": "...", "peakMonth": "2026-10", "peakMonthHours": 5.68 }]
}
```

`months` spans the first to last month in which any of these artists played in the range. Empty range: all arrays empty.

### `GET /api/stats/clock`

Always 168 cells (7 weekdays x 24 hours, Monday 00 first):

`{ "cells": [{ "weekday": 1, "hour": 0, "hours": 3.2, "plays": 80 }] }`

### `GET /api/stats/devices`

Params: `period`.

```json
{ "period": "year",
  "totals": [{ "device": "ios", "hours": 1321.91, "plays": 36813, "share": 0.915 }],
  "series": [{ "period": "2021", "device": "console", "hours": 11.85, "plays": 265 }] }
```

`share` is the share of hours. `totals` is sorted by hours.

### `GET /api/stats/skips`

Params: `minPlays` (default 10, plays with a known outcome needed to appear in a list), `limit` (1-200, default 50).

```json
{
  "minPlays": 10,
  "summary": { "plays": 39339, "skips": 13252, "skipRate": 0.345, "earlySkips": 11005,
               "outcomes": { "through": 19415, "early": 11005, "midway": 2247, "interrupted": 5719, "unknown": 953 } },
  "mostSkippedTracks": [{ ...Song, "playedThrough": 0 }],
  "mostSkippedArtists": [{ "artist": "CeeLo Green", "imageUrl": null, ...Stats, "playedThrough": 1 }],
  "earlySkips": [{ ...Song, "playedThrough": 4 }],
  "neverSkipped": [{ ...Song, "playedThrough": 24 }],
  "profile": SkipProfile
}
```

`summary.outcomes` counts every music play in the range by outcome; `unknown` holds plays without one. `mostSkipped*` sort by skip rate, then volume. `earlySkips` sorts by early-skip count. `neverSkipped` is songs with 0 skips, sorted by plays; interrupted plays count, so `playedThrough` can be under `plays`. `playedThrough` counts plays played through in the range (see Outcome). `profile` is the skip rate per context value over every play in the range with a known outcome (see Context dimensions).

### `GET /api/stats/skips/split`

Moment split, see the definition above. Params: `minPlays` (2-1000, default 8), `minContextPlays` (default 5), `limit` (1-500, default 100), `class` = `keeper` | `wrong_moment` | `skipped_everywhere` | `mixed` (optional filter on `songs`; `counts` always covers all classes).

```json
{
  "params": { "minPlays": 8, "minContextPlays": 5, "keeperBelow": 0.25, "skippedEverywhereAtLeast": 0.75, "worksAtMost": 0.333, "failsAtLeast": 0.667 },
  "eligibleSongs": 1403,
  "counts": { "keeper": 417, "wrong_moment": 125, "skipped_everywhere": 166, "mixed": 695 },
  "songs": [{
    ...Song,
    "class": "wrong_moment",
    "bestContext": { "dimension": "hourBucket", "value": "night", "plays": 11, "skips": 3, "skipRate": 0.273 },
    "worstContext": { "dimension": "hourBucket", "value": "morning", "plays": 21, "skips": 15, "skipRate": 0.714 }
  }]
}
```

`songs` is sorted by plays. `bestContext`/`worstContext` are `null` when no context reaches `minContextPlays`. The split uses plays with a known outcome, so `plays` here counts only those. `params` are the exact thresholds used (unrounded in the response).

### `GET /api/stats/forgotten`

No range. Params: `days` (default 90), `minListens` (default 10), `limit` (default 50).

`{ "days": 90, "minListens": 10, "asOf": "...", "items": [Song] }` sorted by listens. Stats are all-time.

### `GET /api/stats/on-this-day`

No range. Params: `date` (`YYYY-MM-DD`, default today in `TIMEZONE`), `limit` (top tracks per year, default 5). Returns the same month-day in earlier years, newest first; years without plays are absent.

`{ "date": "2026-11-14", "years": [{ "year": 2025, "day": "2025-11-14", "hours": 4.08, "plays": 94, "listens": 69, "topTracks": [Song] }] }`

`topTracks` are sorted by listens, with stats for that day only.

### `GET /api/stats/trips`

Params: `minPlays` (default 5), `topTracks` (0-50, default 5). Newest first.

```json
{ "homeCountry": "GB",
  "trips": [{
    "start": "2026-02-05T23:06:55.000Z", "end": "2026-02-09T10:54:42.000Z", "startDay": "2026-02-06", "endDay": "2026-02-09", "days": 4,
    "countries": [{ "country": "GB", "plays": 39 }, { "country": "TR", "plays": 15 }],
    "plays": 54, "hours": 2.96,
    "topTracks": [{ "songKey": "piano man|billy joel", "uri": "spotify:track:...", "name": "Piano Man", "artist": "Billy Joel", "albumArtUrl": "...", "plays": 2, "listens": 2, "hours": 0.19 }]
  }] }
```

The range filters plays before trips are built, so a trip that crosses `from`/`to` is cut at the boundary.

### `GET /api/stats/moments`

Up to three facts about this week for Home (see Moments). No params. `{ "items": Moment[] }`, in this order, at most one of each kind:

1. `{ "kind": "record", "target": "records", "record": "day" | "session" | "songDay" | "week" | "month", ... }`: the first all-time record (see Records) set this week, its fields by kind: `day` (`day`, `hours`), `session` (`day`, `minutes`, `hours`), `songDay` (`day`, `listens`, `song`), `week` (`week`, `hours`), `month` (`month`, `hours`).
2. `{ "kind": "milestone", "target": "records", "milestone": Milestone }`: the biggest milestone crossed this week (total, then artist, then song; then the higher threshold).
3. `{ "kind": "newArtists", "target": "discovery", "count": 4, "artists": [{ "artist", "hours", "imageUrl" }] }`: artists first played this week, `artists` the first three by hours this week (ties by name).
4. `{ "kind": "streak", "target": "records", "days", "from", "to" }`: the current streak, 7 days or more.
5. `{ "kind": "comeback", "target": "discovery", "comeback": <a comeback item> }`: the newest comeback whose `returned` day is this week.

`target` is the Patterns tab the fact links to. The week is the one `stats/week` uses. Empty history: `{ "items": [] }`.

### `GET /api/stats/on-repeat`

Songs played far more in the last 14 days than usual (see On repeat). Params: `limit` (1-20, default 5).

```json
{ "rules": { "recentDays": 14, "baselineDays": 182, "minListens": 5, "lift": 2 }, "from": "2026-11-05", "to": "2026-11-18",
  "items": [{ ...Song, "usualListens": 0.3 }] }
```

Song `Stats` cover `from` to `to` (the last 14 local days, today included); `usualListens` is the song's usual for 14 days, to one decimal.

### `GET /api/stats/discovery`

New artists and songs per month (see Discovery). Months with plays in the range, oldest first.

```json
{ "historyStart": "2021-05-16",
  "months": [{ "month": "2026-10", "hours": 36.4, "newHours": 8.1, "newShare": 0.223, "newArtists": 41, "newSongs": 120 }],
  "totals": { "hours": 1444.47, "newHours": 416.17, "newShare": 0.288, "newArtists": 1577, "newSongs": 5043 } }
```

Empty history: `historyStart: null`, no months, zero totals with `newShare: null`.

### `GET /api/stats/discovery/month`

No range. Params: `month` (`YYYY-MM`, required), `limit` (1-100, default 20). The artists and songs first played in that month, by their hours that month.

```json
{ "month": "2026-10",
  "artists": [{ "artist": "Graveyard Club", "imageUrl": null, "firstDay": "2026-10-22", "hours": 0.19, "listens": 4, "songs": 3, "hoursSince": 0.19 }],
  "songs": [{ ...Song, "firstDay": "2026-10-22", "hoursSince": 0.4, "listensSince": 6 }] }
```

Song `Stats` cover the month; `hoursSince` and `listensSince` run from the month's first day to now.

### `GET /api/stats/comebacks`

Params: `limit` (1-100, default 20). Comebacks whose `returned` day is in the range, newest first.

```json
{ "rules": { "gapMonths": 6, "floorHours": 0.25, "beforeHours": 3, "sinceHours": 1, "activeMonthHours": 1 },
  "items": [{ "artist": "Tame Impala", "imageUrl": "...", "lastBefore": "2025-10-26", "returned": "2026-08-02", "gapMonths": 9, "gapDays": 280, "hoursBefore": 5.46, "hoursSince": 2.54 }] }
```

`gapMonths` counts active months only; `gapDays` is calendar days from `lastBefore` to `returned`.

### `GET /api/stats/loyalty`

Params: `limit` (1-100, default 20). The range limits which plays count.

```json
{ "rules": { "floorHours": 2, "minYears": 2 }, "years": [2021, 2024, 2025, 2026],
  "items": [{ "artist": "Kendrick Lamar", "imageUrl": "...", "years": [2024, 2025, 2026], "hours": 58.28, "run": { "from": 2024, "to": 2026, "years": 3 } }] }
```

`years` at the top lists every year with music in the range; an item's `years` are its loyal years.

### `GET /api/stats/streaks`

Params: `limit` (1-50, default 5) artists.

```json
{ "today": "2026-11-14",
  "current": { "days": 17, "from": "2026-10-29", "to": "2026-11-14" } | null,
  "longest": { "days": 257, "from": "2024-12-06", "to": "2025-08-19" } | null,
  "artists": [{ "artist": "Kendrick Lamar", "imageUrl": "...", "days": 39, "from": "2025-02-08", "to": "2025-03-18" }] }
```

`current` ignores the range; `longest` and `artists` (each artist's longest run of days with a listen of them, 2 days or more) are within it.

### `GET /api/stats/records`

```json
{ "sessionGapMinutes": 15,
  "day": { "day": "2024-12-29", "hours": 9.04 } | null,
  "week": { "week": "2025-04-21", "hours": 38.38 } | null,
  "month": { "month": "2025-04", "hours": 126.18 } | null,
  "songDay": { "day": "2021-07-12", "listens": 25, "song": { "songKey", "uri", "name", "artist", "albumArtUrl" } } | null,
  "session": { "start": "2025-02-21T07:33:31.620Z", "end": "2025-02-21T12:28:08.000Z", "day": "2025-02-21", "minutes": 295, "hours": 4.86, "plays": 71 } | null }
```

`week` is the Monday. `session.day` is the local day of its first play; `hours` is time played, `minutes` wall time.

### `GET /api/stats/milestones`

Params: `limit` (1-200, default 20). Crossings on a day in the range, newest first.

```json
{ "thresholds": { "songListens": [10, 25, 50, 100, 250, 500, 1000], "artistHours": [10, 50, 100, 250, 500, 1000], "totalHours": [100, 500, 1000, 2500, 5000, 10000] },
  "items": [
    { "kind": "song", "threshold": 25, "day": "2026-11-13", "song": { "songKey", "uri", "name", "artist", "albumArtUrl" } },
    { "kind": "artist", "threshold": 50, "day": "2026-10-02", "artist": "Mac Miller", "imageUrl": "..." },
    { "kind": "total", "threshold": 1000, "day": "2025-09-14" }
  ] }
```

### `GET /api/stats/decades`

```json
{ "decades": [{ "decade": 2010, "hours": 449.43, "plays": 11920, "share": 0.363 }],
  "listeningAge": 2019,
  "coverage": { "hoursDated": 1239.25, "hoursTotal": 1444.83, "share": 0.858, "playsShare": 0.817 } }
```

`share` is the decade's share of dated hours. `listeningAge` is a release year (see the definition), `null` with no dated plays.

### `GET /api/stats/years`

No range. Params: `a`, `b` (years, 1900-2999). Default `b` is the latest year with music, `a` the year before `b`.

```json
{ "years": [2021, 2024, 2025, 2026],
  "a": { "year": 2025, "hours": 998.53, "plays": 24978, "listens": 17481, "artists": 1299, "songs": 3974, "newArtists": 1057, "newSongs": 3487 },
  "b": { "year": 2026, ... },
  "artists": [{ "artist": "Kanye West", "imageUrl": "...", "a": { "rank": 9, "hours": 20 }, "b": { "rank": 2, "hours": 20.07 }, "change": 7 }],
  "genres": [{ "value": "hip-hop", "a": 0.41, "b": 0.38 }],
  "moods": [...] }
```

`years` lists every year with music. `artists` is the union of both years' top 10 by hours, in order of rank in `b` (those not played in `b` last, by rank in `a`); ranks are among every artist that year, `null` when not played; `change` is rank in `a` minus rank in `b` (rising is positive), `null` unless played in both. `newArtists`/`newSongs` were first played that year, all time. Tag shares are of tagged hours (see Tag-based stats), the 8 largest in either year.

### `GET /api/stats/podcasts`

Params: `limit` (1-100, default 20) shows and episodes. An episode's `minutes` is exact time played (not rounded), like `hours`.

```json
{ "hours": 0.17, "plays": 34,
  "shows": [{ "show": "Show", "hours": 0.07, "plays": 1, "episodes": 1, "firstPlayed": "...", "lastPlayed": "..." }],
  "recent": [{ "ts": "...", "day": "2025-07-25", "show": "Show", "episode": "Episode", "uri": "spotify:episode:...", "minutes": 4 }] }
```

### More stats (November 2026)

#### `GET /api/stats/calendar`

No range. Params: `year` (1900-2999; default the latest year with music). See Listening calendar.

```json
{ "years": [2021, 2024, 2025, 2026], "year": 2026,
  "days": [{ "day": "2026-01-01", "hours": 1.51, "plays": 61 }] }
```

Empty history: `years: []`, `year: null`, no days. A year with no music: no days.

#### `GET /api/stats/sessions`

See Session habits.

```json
{ "gapMinutes": 15, "count": 3988, "days": 703, "perDay": 5.67, "averageMinutes": 25, "usualStart": 7,
  "startHours": [202, 159, 125, 98, 48, 36, 61, 334, 119, 91, 78, 94, 97, 137, 176, 328, 268, 226, 263, 263, 219, 192, 198, 176],
  "longest": { "start": "...", "end": "...", "day": "2025-02-21", "minutes": 295, "hours": 4.86, "plays": 71 } | null }
```

`startHours` has 24 entries, local hours 0 to 23. With no plays: `count: 0`, `perDay`, `averageMinutes`, `usualStart` and `longest` are `null`.

#### `GET /api/stats/starts`

See How plays start. Months are local, oldest first, only months with counted plays.

```json
{ "coverage": { "plays": 39339, "counted": 39328, "share": 1 },
  "totals": { "plays": 39328, "chosen": 2683, "playedOn": 17012, "nextBack": 18358, "other": 1275, "shuffled": 28144,
    "shares": { "chosen": 0.068, "playedOn": 0.433, "nextBack": 0.467, "other": 0.032, "shuffled": 0.716 },
    "skipRates": { "chosen": 0.169, "playedOn": 0.144, "nextBack": 0.566, "other": 0.195 } },
  "months": [{ "month": "2021-05", "plays": 14, "chosen": 1, "playedOn": 6, "nextBack": 6, "other": 1, "shuffled": 0, "shares": { ... } }] }
```

Shares are `null` when nothing counts; a skip rate is `null` when no play of that kind has a known ending.

#### `GET /api/stats/variety`

See Variety. Weeks oldest first.

```json
{ "topArtists": 10, "averageArtists": 80.6, "averageTopShare": 0.584,
  "weeks": [{ "week": "2024-12-09", "artists": 123, "hours": 31.24, "topShare": 0.555 }] }
```

#### `GET /api/stats/seasonal`

Params: `limit` (1-100, default 20) artists and songs. See Seasonal favourites; `month` is 1 to 12.

```json
{ "rules": { "artistHours": 1, "songListens": 5, "ratio": 3, "minYears": 2, "minMonths": 6 },
  "artists": [{ "artist": "Future", "imageUrl": "...", "hours": 7.28, "seasons": [{ "month": 12, "years": [2024, 2025], "hours": 7.28 }] }],
  "songs": [{ "songKey", "uri", "name", "artist", "albumArtUrl", "listens": 29, "seasons": [{ "month": 4, "years": [2025, 2026], "listens": 29 }] }] }
```

`hours` and `listens` count only the peak months.

#### `GET /api/stats/rotation`

Params: `limit` (1-100, default 20) longest runs. See Staying power.

```json
{ "rules": { "gapDays": 30 }, "songs": 3975, "inRotation": 1430, "medianDays": 22, "medianActiveDays": 3,
  "buckets": [{ "from": 1, "to": 1, "songs": 2545 }, { "from": 2, "to": 7, "songs": 320 }, ..., { "from": 366, "to": null, "songs": 1 }],
  "longest": [{ "songKey", "uri", "name", "artist", "albumArtUrl", "from": "2024-12-23", "to": "2026-01-07", "days": 381, "activeDays": 45, "listens": 54, "ongoing": false }] }
```

`buckets` count every song first heard in the range by run length in days (`to: null` is open). `medianDays` is `null` when no song entered rotation.

#### `GET /api/stats/finds`

Params: `limit` (1-200, default 50). See What encore found. Items are the songs listened to since, by listens.

```json
{ "suggested": 8, "heardBefore": 0, "listened": 1, "listens": 6, "hours": 0.31,
  "items": [{ "songKey", "uri", "name", "artist", "albumArtUrl", "sources": ["picks", "sets"], "suggested": "2026-11-10",
    "listens": 6, "hours": 0.31, "firstListen": "2026-11-11", "lastListen": "2026-11-14" }] }
```

`sources` is any of `picks`, `sets`, `releases`. `suggested` at the top counts songs new when suggested; `heardBefore` those left out.

#### `GET /api/stats/obsessions`

Params: `limit` (1-100, default 20). See Obsession. Biggest burst first, then the newest.

```json
{ "rules": { "windowDays": 7, "minListens": 8, "ratio": 5, "fadeDays": 28, "fadeShare": 0.25 },
  "items": [{ "songKey", "uri", "name", "artist", "albumArtUrl", "from": "2026-08-08", "to": "2026-08-12", "listens": 16, "usualPerWeek": 0.7, "after": 2 }] }
```

`listens` are in the burst, `after` in the 28 days after it.

### Tag-based stats

Work with zero tags (empty `totals`/`series`, `null` energy). Tags attach to songs; untagged plays are left out, so check `coverage`.

- `GET /api/stats/tags/genres` and `GET /api/stats/tags/moods`, params `period`:

  ```json
  { "period": "month",
    "coverage": { "hoursTagged": 0, "hoursTotal": 1444.74, "share": 0 },
    "totals": [{ "value": "hip-hop", "hours": 300.2, "plays": 8000 }],
    "series": [{ "period": "2026-01", "value": "hip-hop", "hours": 20.1, "plays": 500 }] }
  ```

  A song with 2 genres counts its full hours toward both, so values can sum to more than the total.

- `GET /api/stats/tags/energy`: average energy and valence (1-5) of tagged listens per local hour, and whether any hour stands apart. Always 24 entries.

  ```json
  { "coverage": {...}, "average": 2.74, "verdict": "level",
    "rules": { "minDays": 20, "minDifference": 0.25, "minZ": 3, "minJudgedHours": 12 },
    "hours": [{ "hour": 0, "energy": 3.4, "valence": 2.9, "listens": 120, "days": 96, "difference": 0.06, "standsOut": false }] }
  ```

  `energy`/`valence` are `null` when `listens` is 0. `average` is over every tagged listen in the range (`null` with none), so busy hours weigh more. An hour is judged once it has listens on `minDays` local days: `difference` is its energy less `average` (`null` when not judged). It `standsOut` when `difference` is at least `minDifference` either way and at least `minZ` standard errors, the error taken over the hour's days (a day's songs run alike, so counting listens overstates certainty). `verdict`: `varies` when an hour stands out, `level` when none does and `minJudgedHours` hours or more are judged, else `unknown`. The rules were set on the owner's history: with hours shuffled across days (300 shuffles in each of 9 ranges, from a month to all time), chance made an hour stand out in at most 2.7% of the shuffles of any range, and a shift of 0.25 to 0.4 added to one hour stands out over a year.

## Entities

All accept `from`/`to` and `period` (timeline bucket, default `month`). `404 not_found` when the entity has no music plays in the range.

Every page has `standing` (`EntityStanding`): where the entity stands in all listening, all time, whatever the range.

```json
"standing": { "rank": 1, "share": 0.082, "firstPlayed": "2024-12-06T12:19:36.000Z", "lastPlayed": "2026-11-09T12:49:01.000Z",
  "peakMonth": { "month": "2026-08", "hours": 22.6 },
  "months": [{ "month": "2024-12", "rank": 3, "hours": 4.2, "listens": 61 }, { "month": "2025-01", "rank": null, "hours": 0, "listens": 0 }] }
```

- `rank`: among all artists or all albums by hours, among all songs by listens. A competition rank: entities tied on the figure share the better rank, and the next one skips (1, 1, 3). `null` when the figure is 0 (a song played but never listened to).
- `share`: the entity's hours over all music hours. `null` when no play has hours.
- `firstPlayed`, `lastPlayed`: the first and last play ever. `totals.firstPlayed`/`lastPlayed` stay range-scoped.
- `peakMonth`: the month with the most hours for the entity; a tie goes to the earlier month. `null` when no month has hours.
- `months`: every month from the entity's first month to the last month with any music play, so months without it are `rank: null` gaps. `rank` is the month's rank by the same figure and rule as `rank`, `null` when the figure is 0 that month.

### `GET /api/entities/artist?name=Mac%20Miller`

```json
{ "artist": "Mac Miller", "imageUrl": "...", "alsoCounts": ["Larry Fisherman"], "totals": Stats,
  "timeline": [{ "period": "2025-01", "hours": 10.2, "plays": 300, "listens": 200 }],
  "skipProfile": SkipProfile, "standing": EntityStanding,
  "tracks": [Song],
  "albums": [{ "album": "Circles", "albumArtUrl": "...", ...Stats }] }
```

`tracks` is the top 50 songs by listens, then hours. `alsoCounts` lists the artist names that count as this artist (see [Corrections](#corrections)).

A name that counts as another artist is `404 artist_alias` with `details: { "canonical": "..." }`.

### `GET /api/entities/album?artist=Mac%20Miller&album=Circles`

`{ "album": "Circles", "artist": "Mac Miller", "albumArtUrl": "...", "totals": Stats, "timeline": [...], "skipProfile": SkipProfile, "standing": EntityStanding, "tracks": [Song] }`

`tracks` is the top 50 songs by hours.

### `GET /api/entities/track?songKey=...` or `?uri=spotify:track:...`

Merged across URIs: any URI of the song gives the same page.

```json
{ ...Song, "totals": Stats, "timeline": [...], "skipProfile": SkipProfile, "standing": EntityStanding,
  "class": "wrong_moment",
  "uris": [{ "uri": "spotify:track:...", "name": "Song A", "album": "Album", "plays": 120 }] }
```

`class` uses the split rules with `minContextPlays = 3`, or is `null` with fewer than 8 plays with a known outcome.

## Search

### `GET /api/search?q=...`

Case-insensitive substring match over all music plays (no range). Params: `q` (1-200 chars, required), `limit` per group (1-50, default 8). Each group is sorted by listens. Artists match on artist name, songs on track name (merged by `songKey`), albums on album name. Stats are all-time.

```json
{ "artists": [{ "artist": "Mac Miller", "imageUrl": "...", ...Stats }],
  "songs": [Song],
  "albums": [{ "album": "Circles", "artist": "Mac Miller", "albumArtUrl": null, ...Stats }] }
```

## History

### `GET /api/history`

Newest first. Params (all optional): `from`, `to`, `kind` (default `track`), `artist` (exact), `songKey`, `uri` (exact track URI), `device`, `outcome` (one or more of `through`, `early`, `midway`, `interrupted`, comma-separated; only music plays match), `country` (2-letter), `source`, `q` (case-insensitive substring of track, artist, album, episode, or show name), `trash` (`true` lists deleted plays instead, with the same filters), `limit` (1-500, default 100), `offset`.

```json
{ "total": 39338, "limit": 1, "offset": 0,
  "items": [{ "id": 79623, "ts": "2026-11-13T21:07:27.573Z", "day": "2026-11-14", "hour": 0, "kind": "track",
              "uri": "spotify:track:...", "songKey": "do i wanna know|arctic monkeys", "name": "Do I Wanna Know?", "artist": "Arctic Monkeys",
              "album": "AM", "albumArtUrl": "...", "msPlayed": null, "outcome": null, "shuffle": null,
              "reasonStart": null, "reasonEnd": null, "device": "unknown", "country": null, "source": "api", "trashedAt": null }] }
```

`outcome` is the play's outcome (see Metric definitions), `null` when unknown and for every non-music row. For episodes, `name` is the episode, `artist` the show, `uri` the episode URI, `songKey` `null`. `ts` is the end of the play (Spotify's export and recently-played both report end time).

`trashedAt` is when the play was deleted, `null` outside the trash.

## Corrections

The owner's fixes to the history. Both are undoable.

### Deleted plays

- `POST /api/plays/trash` `{ "ids": [79623] }` (1-5000 history ids): moves the plays to the trash. `{ "trashed": 1 }`.
- `POST /api/plays/trash/song` `{ "songKey": "...", "from"?: "YYYY-MM-DD", "to"?: "YYYY-MM-DD" }`: every play of the song in the range. `{ "trashed": 12, "ids": [...] }`; send `ids` to restore to undo.
- `POST /api/plays/restore` `{ "ids": [79623] }`: moves trashed plays back with their ids. `{ "restored": 1 }`.
- `GET /api/plays/trash`: `{ "plays": 3 }`, the number of plays in the trash. List them with `GET /api/history?trash=true`.
- `DELETE /api/plays/trash`: deletes every trashed play for good. `{ "deleted": 3 }`. They still never come back from an import, poll or the watcher.

### Artist aliases

"Count X as Y": every track credited to the alias counts as the canonical artist (see Metric definitions, Artist).

- `GET /api/artists/aliases`: `{ "items": [{ "alias": "Larry Fisherman", "canonical": "Mac Miller", "createdAt": "..." }] }`, sorted by alias.
- `POST /api/artists/aliases` `{ "alias": "Larry Fisherman", "canonical": "Mac Miller" }`: `201` with the alias. Both must be artists with plays (`404 unknown_artist`). `400 same_artist`; `409 already_alias` when the alias already counts as someone; `409 alias_chain` when the canonical artist is itself an alias, or other artists count as the alias.
- `DELETE /api/artists/aliases?alias=Larry%20Fisherman`: undoes it. `{ "removed": "Larry Fisherman" }`, or `404 not_alias`.

## Tracks

### `GET /api/tracks?uri=spotify:track:...&uri=...`

Identities for 1-500 track URIs (repeat `uri`), for lists that arrive as URIs only (DJ sessions). Unknown URIs are left out; order is not kept.

`{ "items": [{ "uri": "spotify:track:...", "songKey": "glimpse of us|joji", "name": "Glimpse of Us", "artist": "Joji", "album": "SMITHEREENS", "albumArtUrl": "..." }] }`

## Tags

Session or `Authorization: Bearer <ADMIN_TOKEN>`. Tags belong to a song (`songKey`): tagging one URI tags all URIs of the song.

### `GET /api/tags/vocabulary`

```json
{ "genres": ["hip-hop", "rnb", "soul", "funk", "pop", "indie", "alternative", "rock", "metal", "punk", "electronic", "dance", "house", "techno", "ambient", "lo-fi", "jazz", "blues", "classical", "soundtrack", "folk", "country", "singer-songwriter", "latin", "reggae", "afrobeats", "k-pop", "arabic", "gospel", "experimental"],
  "moods": ["happy", "euphoric", "energetic", "confident", "romantic", "sensual", "chill", "calm", "dreamy", "nostalgic", "melancholic", "sad", "angry", "dark", "introspective", "focused"],
  "confidence": ["low", "med", "high"],
  "energy": { "min": 1, "max": 5 }, "valence": { "min": 1, "max": 5 },
  "language": "ISO 639-1 code or 'instrumental'" }
```

### `GET /api/tags/pending`

Untagged songs that have music plays, one representative URI (the most played) per song, most listened first. Params: `limit` (1-500, default 100), `offset`.

`{ "items": [{ "uri": "spotify:track:...", "name": "Glimpse of Us", "artist": "Joji", "album": "Glimpse of Us", "listens": 137 }], "total": 5055, "limit": 100, "offset": 0 }`

### `POST /api/tags`

Bulk upsert, 1-500 items, all or nothing.

```json
{ "tags": [{
  "uri": "spotify:track:3aBGKDiAAvH2H7HLOyQ4US",
  "genres": ["pop", "rnb"],
  "subgenre": "bedroom pop",
  "moods": ["melancholic", "introspective"],
  "energy": 2,
  "valence": 1,
  "language": "en",
  "model": "claude-x",
  "confidence": "high",
  "taggedAt": "2026-11-14T00:00:00Z"
}] }
```

Rules: `genres` and `moods` 1-3 distinct values from the vocabulary; `subgenre` optional free text up to 60 chars; `energy`, `valence` integers 1-5; `language` a valid ISO 639-1 code or `instrumental`; `model` 1-100 chars; `confidence` `low`/`med`/`high`; `taggedAt` optional ISO datetime (default now). Unknown keys are rejected. `200 { "upserted": 1 }`. `400 invalid_request` with `details[].path` like `tags.0.genres.0`; `400 unknown_tracks` with `details.uris` when a URI is not in the library.

## Player

Playback goes through the owner's Spotify account (Premium) on its active device. Controls return `409 no_active_device` when no device is active and accept an optional `deviceId` (from `/devices`) to target one.

### `GET /api/player/now`

From the watcher's cache: no Spotify call while the `watch` job runs. With the job disabled, a cache older than `WATCHER_IDLE_SECONDS + 5` refreshes it once.

```json
{ "playing": true,
  "track": { "uri": "spotify:track:...", "name": "Glimpse of Us", "artist": "Joji", "album": "SMITHEREENS", "albumArtUrl": "https://i.scdn.co/image/...", "durationMs": 233000 },
  "progressMs": 61000, "shuffle": false, "device": { "name": "iPhone", "type": "Smartphone" },
  "contextUri": "spotify:playlist:...", "fetchedAt": "..." }
```

`progressMs` is extrapolated from `fetchedAt` while playing. Nothing playing: `playing: false`, `track: null`.

### `GET /api/player/devices`

`{ "devices": [{ "id": "...", "name": "iPhone", "type": "Smartphone", "active": true, "restricted": false, "volume": 60 }] }`

### `GET /api/player/queue`

`{ "current": { "uri": "...", "name": "...", "artist": "...", "albumArtUrl": "..." } | null, "queue": [same shape] }`

### Controls

All `POST`, all answer `200 { "ok": true }`.

| Route | Body |
| --- | --- |
| `/api/player/play` | `{ "contextUri"?: album/playlist/artist URI, "uris"?: [track URI] (1-100), "offset"?: { "position": n } \| { "uri": track URI }, "deviceId"? }`. Not both `contextUri` and `uris`. Empty body resumes. |
| `/api/player/pause` | `{ "deviceId"? }` or no body |
| `/api/player/next` | `{ "deviceId"? }` or no body |
| `/api/player/queue` | `{ "uri": track URI, "deviceId"? }` |
| `/api/player/shuffle` | `{ "state": boolean, "deviceId"? }` |
| `/api/player/transfer` | `{ "deviceId": string, "play"?: boolean }` |

## DJ session

Plays an ordered list of songs through the app-owned playlist "encore session" with shuffle off. Spotify cannot reorder or clear the user queue, so the session rewrites the playlist's not-yet-played tail instead. The watcher tracks the position. After `DJ_SKIP_TRIGGER` (default 2) consecutive skips (outcome `early` or `midway`) inside the playlist, the re-planner returns a new tail; the session deletes the old tail items and appends the new ones. Played songs and the current song are never touched. Songs appear once per session (duplicates are dropped at start). Playing anything outside the playlist ends the session.

Default re-planner (deterministic): keeps the remaining tail minus songs already skipped in the session, scores each by how much of the song's listening falls in the current local hour bucket and day type (0..1: 0.5 is as often as the owner listens then, 1 is at least twice as often, 0.5 for a song never listened to) plus tag similarity to played-through songs minus tag similarity to skipped ones (genres, moods, energy, valence), and orders by score. Dropped songs are replaced from the owner's 300 most listened tagged songs that score above neutral.

Claude re-planner: with `DJ_REPLANNER=llm` (default `deterministic`), the deterministic re-planner runs first, then Claude orders the remaining planned songs plus the deterministic list, given what was played through and skipped this session, the song playing now and the taste profile (feature `dj` in the ledger, effort low). Any failure falls back to the deterministic list: no API key, budget spent, refusal, no answer, or no answer within `DJ_REPLAN_TIMEOUT_SECONDS` (default 20).

Constraints: a session started from a set uses the set's constraints; any other session uses the defaults from settings. After the re-planner returns, each song it added (one not already planned) is dropped when it is blocked, excluded, or would take its artist or album past the cap. Played, current and planned songs count towards the caps and are never dropped for them. Songs not in `tracks` cannot be checked and stay. The AI re-planner is told the constraints. `newSongs` does not apply: a re-plan only uses songs from the history.

A re-plan reads the session again after the re-planner returns and cuts the tail at the position it finds then, so a song that became current while the re-plan ran is never removed.

Seam: `DjService.setReplanner(fn)` with `fn(input: { finished, skipped, current, upcoming, exclude, now, constraints }) => Promise<string[]>` (track URIs). The constraints apply to the result, then returned URIs that are played, current or invalid are dropped.

### `POST /api/dj/start`

Body `{ "uris": [track URI] (1-500), "deviceId"? }`. Replaces any active session. `400 invalid_set`, `409 no_active_device`.

```json
{ "session": { "id": 3, "status": "active", "playlistUri": "spotify:playlist:...", "position": 0, "current": "spotify:track:...",
  "upcoming": ["spotify:track:..."], "played": [{ "uri": "spotify:track:...", "outcome": "skipped" }],
  "skipStreak": 0, "replans": 0, "replannedAt": null, "replanSkips": null, "set": null, "startedAt": "...", "endedAt": null, "endReason": null } }
```

### `GET /api/dj`

`{ "session": Session | null }`: the active session, else the latest one. `status` is `active`, `stopped` or `ended`; `endReason` is `stopped`, `replaced` or `left_playlist`. `played[].outcome` is `finished` (played through) or `skipped` (early or midway), from the watcher's live plays; interrupted plays are not listed and leave the streak as it was (inferred skip, see Live plays). `skipStreak` counts consecutive skips; `replans` counts re-plans this session; `replannedAt` is the time of the last re-plan and `replanSkips` the skips in a row that triggered it (both `null` before the first). `set` is `{ id, title }` when the session was started from a set.

Start latency: starting a session makes about 4 Web API calls (playlist items, shuffle off, play), so with the default pacing it takes about 6 s (computed from `SPOTIFY_MIN_INTERVAL_MS`, not measured).

### `POST /api/dj/stop`

Ends the session (playback continues). `404` when none is active.

## Release radar

The `radar` job checks artists with at least `RADAR_MIN_LISTENS` (20) listens in the last 12 months, `RADAR_ARTISTS_PER_RUN` (2) Web API calls per run every `RADAR_INTERVAL_MINUTES` (60), each artist at most every `RADAR_RECHECK_DAYS` (7). Never-checked artists go first, then the longest unchecked, most listened first. An artist without a known Spotify id costs one `GET /tracks/{id}` on their most played track to learn it. A check is `GET /artists/{id}/albums?include_groups=album,single&limit=10`, plus one `include_groups=single` call when albums fill that page.

A release counts only when the checked artist is credited on the album itself (`album_group` `album` or `single`); it is stored under the album's lead artist (`artist`, `artistId`), which can be someone else on a collaboration.

A release is **new** when it was not stored before and its release date is on or after the day before the artist's previous check; on an artist's first check, within `RADAR_BASELINE_DAYS` (30). Year- and month-precision dates count as the first day of the period.

### `GET /api/radar`

Params: `status` = `new` (default: flagged new) | `recent` (released in the last `days`), `days` (1-365, default 30), `limit` (1-200, default 50), `includeSeen` (`true` | `false`; default `false` for `new`, `true` for `recent`), `includeReissues` (`true` | `false`, default `false`). Sorted by release date, newest first.

A **re-release** is a compilation, or a title whose version note (a bracketed part, or the part after the last ` - `) names a remaster, live recording, anniversary, deluxe edition, re-recording, reissue, expanded edition or box set, or a title that says "Remastered", "Re-recorded", "10th Anniversary" or starts with "Live at/from/in". Words in the name itself do not count, so "Live Forever" or "Anniversary" stay. Re-releases are left out of `items`, `unseenNew`, the weekly digest and the New from your artists playlist.

```json
{ "artists": 66, "withId": 47, "checkedRecently": 12, "unseenNew": 3, "lastRunAt": "...", "lastResult": { "due": 54, "checked": 2, "resolved": 0, "unresolved": 0, "found": 18, "newReleases": 1, "calls": 2 },
  "items": [{ "id": "...", "uri": "spotify:album:...", "url": "https://open.spotify.com/album/...", "name": "...", "artist": "...", "artistId": "...",
              "albumType": "single", "releaseDate": "2026-11-07", "totalTracks": 1, "imageUrl": "https://i.scdn.co/image/...", "isNew": true, "seen": false, "firstSeenAt": "..." }] }
```

### `POST /api/radar/seen`

Body `{ "ids"?: [release id] }`; without `ids`, marks every unseen release flagged new. `{ "marked": 3 }`.

For the weekly digest: `newReleasesSince(db, sinceMs)` in `src/radar/radar.ts` returns releases flagged new and first seen at or after `sinceMs`, seen or not, without re-releases.

## Shares

Public, read-only links to a frozen copy of a recap or of one Ask answer. The security model is in [sharing.md](sharing.md). Kinds: `recap`, `answer`.

### `POST /api/shares`

Body `{ "kind": "recap", "ref": 12, "expiresInDays"?: 1-365 | null }` (`ref` is the recap id) or `{ "kind": "answer", "ref": 3, "turn": 5, "expiresInDays"?: ... }` (`ref` is the Ask thread id, `turn` the answer's index in its `turns`). Copies the recap page, or the answer with the question before it, into a snapshot and makes a link. `201 { "share": Share, "url": "https://encore.example/s/<token>" }`. `url` is in this answer only: encore stores the token's SHA-256, not the token. `404` for an unknown recap or thread, a turn past the end or a turn that is a question. `400` for an answer without `turn` or a recap with one.

Share shape: `{ "id": 1, "kind": "recap" | "answer", "ref": 12, "turn": 5 | null, "createdAt": "...", "expiresAt": "..." | null, "revokedAt": "..." | null, "views": 3, "lastViewedAt": "..." | null, "status": "active" | "expired" | "revoked" }`. `turn` is null for a recap.

### `GET /api/shares`

Params `kind`, `ref`, `turn` (all optional). `{ "items": [Share] }`, newest first.

### `DELETE /api/shares/:id`

Revokes the link for good: from then on it answers like an unknown one. `{ "share": Share }`. Revoking twice is a no-op. `404` for an unknown id.

### `GET /s/:token` (public)

The shared page: server-rendered HTML with no script, the same for every visitor (the session cookie is never read). Each `GET` counts a view. `og:` and `twitter:` tags point at `PUBLIC_BASE_URL/s/<token>/card.png`. Headers: `X-Robots-Tag: noindex, nofollow, noarchive`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, the app's CSP. A malformed, unknown, revoked or expired token gets the same `404` page, as does any other path under `/s`. `429` past 60 requests a minute per client or 1200 a minute in all, on every `/s/*` route.

### `GET /s/:token/card.png` (public)

The 1200 x 630 card (the recap card, or the answer card of `GET /api/ask/threads/:id/turns/:turn/card`), drawn from the snapshot once and kept in memory. `404` as above.

### `GET /s/:token/snapshot.json` (public)

The snapshot the page is drawn from (fields listed in [sharing.md](sharing.md#what-the-snapshot-holds)). `404` as above.

## Living playlists

Private playlists in the owner's Spotify account that encore keeps refilling: seven built-in kinds, plus the owner's own rule playlists. Each has one Spotify playlist for good: made the first time it is switched on, then always updated in place. Off by default. Switching off stops refreshes and leaves the playlist in Spotify; encore never deletes or unfollows it. Every playlist's contents come from a rule (see [Rules](#rules)), read from the local database only; the built-ins are fixed rules, shown in their `rule`.

| Kind | Name | Holds | Refresh | Mode |
| --- | --- | --- | --- | --- |
| `picks` | Weekly picks | The latest week of picks, without `never` picks | After a picks run, a pick state change, and every job tick | replace |
| `forgotten` | Forgotten favourites | Songs with 10+ listens and none in 90 days (`stats/forgotten`), most listened first | Weekly (from Monday, local) | rolling, 10 per refresh |
| `most-played` | Most played lately | Most listens in the last 28 local days, at least 2 | Daily (local) | replace |
| `new-releases` | New from your artists | The first 3 tracks of each new release (radar) from the last 90 days, newest first, without re-releases | Every job tick | rolling |
| `this-month` | This month in past years | Most listens in this calendar month of earlier years | Monthly (the 1st, local) | replace |
| `this-year` | This year so far | The songs that defined the year so far, by the recap playlist rule (most listens, then most time, at least 2) | Weekly (from Monday, local), and on 1 January | replace |
| `right-now` | Right now | Songs listened to within this three-hour local window (00:00, 03:00, ... 21:00) on any weekday, over all history, `favourites` first; at most 3 per artist | When the window changes (every 3 hours, local) | replace |

- Blocked songs and artists (`blocks`) never enter any of them.
- At most 50 songs (a rule's `limit`), distinct by song key. Replace rebuilds the list. Rolling puts new songs on top and drops the oldest past 50; it fills an empty playlist to 50, then adds at most its per-refresh count, and never adds a song that playlist already had.
- A refresh writes nothing when the list is unchanged, when the new list is empty (the playlist keeps its songs), or while the playlist is the playback context the player watcher last saw (`deferred`, retried on the next tick). A skip never removes a song or moves it down: rankings count listens or affinity, and rolling lists drop songs only at the cap.
- Spotify calls: making the playlist is 3 (create, items, cover); a change is 2 (details, items); no change is 0. The cover is uploaded once, and again only when its drawing changes. New from your artists also costs one album tracks call (`GET /albums/{id}/tracks?limit=3`) per new release, once, at most 3 per tick. No single track or artist lookups.
- The Spotify description says what the playlist holds and the local date it last changed: `Your most played songs of the last four weeks. Updated 14 Nov 2026 by encore.`
- A playlist deleted in Spotify is found without a call of its own: a write that answers 404, or a library pass (`library` job) that lists the owner's playlists without it. It is switched off with `removedAt` set; switching on again makes a new playlist.
- Right now is written to Spotify only while it is on. A window with the same songs costs no call; a changed one costs 2 (details, items), so at most 16 calls a day. Like every playlist it waits while it is playing and makes no Spotify playlist while its window has no songs.
- The `living` job ticks every 10 minutes (`JOBS_DISABLED=living` turns it off) and refreshes the playlists that are due. A failed refresh is retried after an hour. A frozen playlist (`frozen: true`) is never due and Weekly picks does not follow a picks change while frozen; Refresh now still fills it.
- Writing needs the `playlist-modify-private` scope, the cover `ugc-image-upload`.
- This year so far makes no playlist while the year has no song listened to twice. At its first refresh in a new year it closes the year it holds: the songs are set to that whole year, the playlist is renamed after the year ("2026") with the year's recap cover and description, recorded as that year's recap playlist (`source: "living"`, see Digests), and a change with trigger `year-end` is added to its history. The same refresh then starts a new This year so far for the new year once it has songs. Closing waits while the playlist is playing. When the year already has a recap playlist saved from its page, nothing is closed and the playlist carries on into the new year. Calls: 2 (details, items) plus the cover.

### Rules

A rule is JSON, validated on every write (`400 invalid_request` with the issues). An owner's rule:

```json
{
  "source": { "type": "history", "window": { "type": "days", "days": 90 } },
  "filters": {
    "listens": { "min": 3, "max": 40 },
    "lastPlayed": { "before": { "daysAgo": 14 }, "after": { "day": "2026-01-01" } },
    "firstPlayed": { "before": { "daysAgo": 365 } },
    "artists": { "include": ["Mac Miller"], "exclude": ["Drake"] },
    "releaseYears": { "min": 2010, "max": 2019 },
    "keepers": { "minPlayedThrough": 0.6 }
  },
  "sort": "listens", "limit": 50, "perArtist": 3, "rolling": { "perRefresh": 10 },
  "schedule": "weekly"
}
```

- `source`: `history` with a `window` (`all`; `days`: the last N local days, today included; `range`: `from` and optional `to` local days; `year-to-date`; `month-in-past-years`: this calendar month in every earlier year), `moment` (plays on ISO `weekdays`, 1 is Monday, within local `hours` `{ from, to }`, `to` up to 24, over all history), `releases` (`days`: stored tracks of new releases from the radar, without re-releases), `picks` (this week's, without `never`) or `liked` (saved songs, newest saved first).
- `filters`, all optional, all must pass. Counts are listens (plays of 30 s or more) over the source's plays: the window or moment for `history` and `moment`, all history for the others. A time bound is `{ "daysAgo": n }` or `{ "day": "YYYY-MM-DD" }` (local). A song never played passes `lastPlayed.before` and fails the other time bounds. Artists match the primary artist, ignoring case. `releaseYears` drops songs without a known release date. `keepers` keeps songs whose share of plays with a known outcome that were played through (by the outcome rule in Metric definitions) is at least `minPlayedThrough`; a song with no known outcome passes, so a skip alone never removes a song nobody has data on.
- `sort` (default `source`): `source` (the source's own order; most listens for `history` and `moment`), `favourites` (what the owner comes back to first: recent days listened, picked by hand, saved and kept in a playlist, never skips; in a `moment`, times the share of the song's listens that fall in it, so songs played mostly then go first; ties go to most listens), `listens` (most listens, then most time), `recent` (last played first), `first-played` (earliest first play first), `keepers` (most plays played through, then most listens), `shuffle` (seeded by the playlist and its schedule period, so it stays put until the next refresh). Ties end on the song key.
- `limit` 1 to 100 (default 50), `perArtist` 1 to 100 (applied after sorting), `rolling` as above (without it the list is rebuilt each refresh).
- `schedule`: `daily`, `weekly` (from Monday) or `monthly`, local.
- The built-ins' rules may also use `schedule` `yearly-weekly`, `picks`, `releases` or `window`, a `moment` with `hours: "now"` (the current three-hour window), and `sort: "listens-by-key"` (most listens, then the song key: the tie-break Forgotten favourites and Most played lately always had). An owner's rule cannot.

An owner's rule playlist works like a built-in: one Spotify playlist for good, refresh history, deletion in Spotify detected the same way, a cover drawn for it (style and colour picked from its id), and a Spotify description of its `about` (else "Built from your rules") with the date. It makes no Spotify playlist while the rule matches nothing.

Living playlist shape:

```json
{
  "kind": "most-played", "builtin": true, "name": "Most played lately", "about": "Your most played songs of the last four weeks",
  "mode": "replace", "schedule": "daily", "cap": 50, "rule": Rule, "enabled": true, "frozen": false,
  "playlist": { "id": "...", "url": "https://open.spotify.com/playlist/..." } | null,
  "removedAt": null, "coverUrl": "/api/living/most-played/cover?v=...",
  "status": "refreshed" | "unchanged" | "empty" | "deferred" | "failed" | "removed" | null, "error": null,
  "attemptedAt": "...", "checkedAt": "...", "changedAt": "...", "nextRefresh": "2026-11-15" | null,
  "count": 50, "available": 50
}
```

`kind` is the built-in kind or the rule's id (`rule-` and 10 hex characters). `mode`, `schedule` and `cap` repeat `rule.rolling`, `rule.schedule` and `rule.limit`. `schedule` is `daily`, `weekly`, `monthly`, `yearly-weekly` (weekly, and when the year turns), `window` (each three-hour local window), `picks` or `releases`. `checkedAt` is the last refresh that reached a result (refreshed, unchanged, empty); `changedAt` the last one that changed the playlist. `nextRefresh` is the local day of the next scheduled refresh, `null` while off or frozen and for `picks` and `releases`. `count` is the number of songs encore last put in the playlist; `available` what a refresh now would put in it.

### `GET /api/living`

`{ "spotify": { "connected": true, "canWrite": true, "canUploadCovers": true }, "items": [LivingPlaylist & { "songs": [Song] }] }`, the built-ins in the order of the table above, then the owner's rules in the order they were made. `songs` is the first five songs (`{ uri, songKey, name, artist, album, albumArtUrl, artistImageUrl }`): what is in the playlist now, else what a refresh would put in it; empty when there is nothing to put in it.

An id that is not lowercase letters, digits and dashes (at most 40) is `400 invalid_request`; an unknown one is `404 not_found`.

### `POST /api/living`

Makes a rule playlist, off. Body `{ "name": "Old Mac Miller", "about"?: "..." | null, "rule": Rule }` (name 1 to 100 characters, about up to 300). `201 { "playlist": LivingPlaylist with items }`. Switching it on (`PATCH`) makes the Spotify playlist.

### `POST /api/living/preview`

Body `{ "rule": Rule }`. What a new playlist with that rule would hold now: `{ "count": 12, "songs": [Song] }`. Reads the database only: nothing is saved and Spotify is not called.

### `GET /api/living/drafts/:id`

A rule playlist the chat drafted (see [Chat](#chat)): `{ "id": 3, "name": "...", "about": "..." | null, "rule": Rule, "count": 24, "createdAt": "..." }`. `count` is what the rule matched when drafted. Build from rules opens it prefilled (`/playlists/new?draft=3`); nothing exists until `POST /api/living`. `404` when unknown.

### `PUT /api/living/:kind`

Replaces a rule playlist's `name`, `about` and `rule` (same body as `POST`). When it is on, not frozen and in Spotify, it is refreshed at once (trigger `manual`; the name and description are written too when they changed, 1 call even when the songs did not); otherwise the next scheduled refresh uses the new rule. `{ "outcome": RefreshOutcome | null, "playlist" }`. A built-in is `409 builtin_playlist`.

### `DELETE /api/living/:kind`

Forgets a rule playlist and its refresh history. Its Spotify playlist stays in the owner's account untouched, and from then on counts as one of the owner's own playlists (Library). No Spotify call. `{ "deleted": true, "spotifyPlaylist": { "id", "url" } | null }`. A built-in is `409 builtin_playlist`.

### `GET /api/living/:kind`

`LivingPlaylist` plus `items` (the songs in it now, in order, as `{ uri, songKey, name, artist, album, albumArtUrl, artistImageUrl }`), `preview` (while `items` is empty: what a refresh would put in it) and `history` (the last 30 changes, newest first: `{ id, at, trigger: "enable" | "schedule" | "manual" | "picks" | "year-end", count, added: [Song], removed: [Song], current }`; `current` is false for changes to a playlist since deleted in Spotify).

### `GET /api/living/:kind/refreshes/:id`

The full contents a change left: `{ id, at, trigger, items, added, removed }`. `404` when unknown.

### `GET /api/living/:kind/cover`

The fixed cover JPEG, the same image the playlist has in Spotify. Cached for good at the versioned `coverUrl`.

### `PATCH /api/living/:kind`

Body `{ "enabled"?: boolean, "frozen"?: boolean }`, at least one. `frozen` is saved first; it never calls Spotify, and alone it answers `outcome: null`. Switching on makes the playlist when there is none (or it was deleted) and fills it. `{ "outcome": { "kind", "status": LivingStatus | "off", "calls": 3, "cover"?: "uploaded" | "unchanged" | "missing_scope" | "failed" }, "playlist": LivingPlaylist with items }`. `409 spotify_not_connected`, `409 missing_scope` (`details.scope`). A Spotify failure is not an error response: `outcome.status` is `failed` and `playlist.error` says why.

### `POST /api/living/:kind/refresh`

Refresh now, with the same rules and response as switching on, frozen or not. `outcome.status` is `off` when the playlist is off.

## Library

What state the liked songs and own playlists are in. Read only; changes go through [plans](#plans).

**Play class** of a song, from its last listen (a play of 30 s or more; see Metric definitions) and nothing else, so a skip neither condemns a song nor keeps it in rotation: `active` (last listen under 90 days ago), `fading` (90 to 179 days), `dormant` (180 days or more), `never` (no listen since history starts: the `historyStart` setting, else the first stored play). Playlists encore owns (the DJ session playlist, the archive, saved sets, self-updating playlists, recap playlists: `app_playlists`, `sets.playlist_id`, `living_playlists.playlist_id` and `recap_playlists.playlist_id`) are never part of the library; the `library` job does not sync them.

### `GET /api/library/analysis`

```json
{ "library": { "savedTracks": 1979, "playlists": 23, "syncing": false, "lastSyncAt": "..." },
  "historyStart": "2024-11-01",
  "rules": { "fadingAfterDays": 90, "dormantAfterDays": 180, "unsavedMinListens": 10 },
  "liked": { "total": 1979, "classes": { "active": 536, "fading": 210, "dormant": 1098, "never": 135 } },
  "savedMonths": [{ "month": "2024-12", "active": 12, "fading": 4, "dormant": 80, "never": 9 }],
  "artists": [{ "artist": "Kendrick Lamar", "total": 60, "active": 10, "fading": 6, "dormant": 40, "never": 4 }],
  "playlists": [{ "id": "...", "name": "AMF", "items": 181, "songs": 173, "duplicates": 8,
                  "classes": { "active": 51, "fading": 24, "dormant": 83, "never": 15 }, "lastPlayed": "...",
                  "overlap": { "id": "...", "name": "2k24 h-h", "shared": 109 } }],
  "overlaps": [{ "a": { "id": "...", "name": "AMF" }, "b": { "id": "...", "name": "2k24 h-h" }, "shared": 109 }],
  "unsaved": { "total": 35, "songs": [{ "songKey": "...", "uri": "...", "name": "Wonderwall", "artist": "Oasis", "albumArtUrl": "...", "listens": 46, "lastPlayed": "..." }] } }
```

`savedMonths` counts liked songs by local month saved. `artists`: the 12 with the most dormant plus never-played liked songs. Playlist `classes` count songs (merged by `songKey`); `items` counts entries, `duplicates` the extra copies; `lastPlayed` is the last listen of any song in it (Spotify does not report which plays came from a playlist). `overlaps`: the 10 playlist pairs sharing the most songs. `unsaved`: songs with 10 or more listens not in the liked songs (any version), most listened first, first 8.

### `GET /api/library/songs`

The songs behind a figure. Params: `kind` = `songs` (default) | `duplicates` | `unsaved`; for `songs` and `duplicates`, `where` = `liked` or a playlist id (an app-owned or unknown playlist has no songs); for `songs`, optional `classes` (comma separated), `artist` (exact), `savedMonth` (`YYYY-MM`, month saved or added); `limit` (1-500, default 100), `offset`. Sorted by last listen, oldest first (`unsaved`: most listens first).

```json
{ "group": { "kind": "songs", "where": "liked", "classes": ["dormant"] }, "total": 1098, "limit": 100, "offset": 0,
  "items": [{ "uri": "...", "where": { "kind": "liked" }, "positions": [], "reason": "Last played Mar 2025, 3 listens in all",
              "name": "...", "artist": "...", "album": "...", "albumArtUrl": "...", "songKey": "...", "plays": 5, "listens": 3,
              "lastPlayed": "...", "finishedShare": 0.4, "addedAt": "...", "playClass": "dormant" }] }
```

`where` for playlist songs is `{ "kind": "playlist", "id", "name" }` and `positions` lists every position of the song in it. `finishedShare`: plays played through over plays with a known outcome (`null` when none has one). `reason` states the evidence in plain words.

## Plans

A plan is a named batch of proposed library actions. Nothing reaches Spotify until the owner applies a plan here, and every applied batch can be undone. The `library` job syncs saved songs (`GET /me/tracks`) and the items of playlists the owner owns (`GET /me/playlists`, then `GET /playlists/{id}/items` for playlists whose snapshot changed), one page call every `LIBRARY_PAGE_SECONDS` (20), a full pass every `LIBRARY_SYNC_HOURS` (24). The cursor is stored, so a restart resumes the pass. App-owned playlists are skipped.

Sources (`source`): `rule` (four ready-made plans, rebuilt after each sync pass), `analysis` (made from a group of songs, `POST /api/library/plans`), `claude` (from a conversation, `POST /api/library/conversations`), `standing` (from a standing instruction run by the `library_plans` job).

**Actions** (`action`), each on `where` = the liked songs or one owned playlist:

- `archive`: add the song to the private playlist "encore archive" (made on the first archive, recorded in `app_playlists` as `archive`), then take it out of `where`. Default for every song taken out.
- `remove`: take it out of `where`. An item can switch between `archive` and `remove`.
- `save`: add it to the liked songs.
- `add`: add it to the end of a playlist.
- `dedupe`: remove the extra copies of a song in a playlist; the first copy stays.

Taking a song out of a playlist removes every copy of it (every version with the same `songKey`). Removing or archiving a liked song and restoring it later gives it a new date added in Spotify.

**Rule plans** (`ruleKind`; stats are all-time over the song, merged by `songKey`; a song is out of rotation when its play class is `fading` or `dormant`, see [Library](#library)). Skips alone never put a song in a plan:

- `saved_never_played` "Liked songs never played": liked more than 30 days ago, play class `never`.
- `saved_dislike` "Liked songs rarely played through": the skip split classes it `skipped_everywhere` (8+ plays with a known outcome), a listen ratio (listens / plays) of 0.2 or less, at least one listen, and out of rotation.
- `playlist_skipped` "Playlist songs rarely played through": in an own playlist, 8+ plays with a known outcome, a skip rate of 0.9 or more, a listen ratio of 0.2 or less, and out of rotation.
- `playlist_duplicate` "Extra copies in playlists": the same song more than once in one playlist.

Rule plans stay `open`; their dismissed and applied items keep their status across refreshes, and an item skipped as stale opens again. Items from before plans (`cleanup_proposals` rows without a plan) join their rule plan at startup and on `GET /api/library/plans`; their action is the rule's default.

### `GET /api/library/plans`

```json
{ "items": [{ "id": 3, "source": "rule", "ruleKind": "saved_never_played", "title": "Liked songs never played",
              "summary": "Liked more than 30 days ago and never played past 30 seconds.", "request": null, "threadId": null, "standingId": null, "conversationId": null, "status": "open",
              "counts": { "open": 135, "selected": 130, "dismissed": 2, "applied": 0, "skipped": 0 },
              "runningBatchId": null, "createdAt": "...", "updatedAt": "..." }] }
```

`status`: `open`, `applied` (every ticked item applied; rule plans never), `dismissed`. `selected` counts open items that are ticked. Claude plans carry the owner's first message in `request` and their conversation in `threadId` (see `GET /api/library/conversations/:threadId`); standing plans also `standingId`. `conversationId` is the chat conversation that made or changes the plan (see [Chat](#chat)).

### `POST /api/library/plans`

Body `{ "group": { "kind": "songs", "where": "liked", "classes": ["dormant"], "artist"?: "...", "savedMonth"?: "2025-03" } }`, or `{ "kind": "duplicates", "where": "<playlist id>" }`, or `{ "kind": "unsaved" }` (the groups of `GET /api/library/songs`). Songs are archived, duplicates deduped, unsaved songs saved. `201 { "id": 7 }`. An empty group is `400 invalid_selection`.

### `GET /api/library/plans/:id`

Params: `status` = `open` (default) | `dismissed` | `applied` | `skipped`, `limit` (1-500, default 100), `offset`. The plan summary plus:

```json
{ "groups": [{ "action": "archive", "where": { "kind": "liked" }, "items": 120, "selected": 118 }],
  "page": { "status": "open", "total": 135, "limit": 100, "offset": 0 },
  "items": [{ "id": 17, "action": "archive", "where": { "kind": "playlist", "id": "...", "name": "AMF" }, "uri": "spotify:track:...",
              "included": true, "status": "open", "reason": "Never played since Nov 2024",
              "evidence": { "name": "...", "artist": "...", "album": "...", "albumArtUrl": "...", "songKey": "...", "plays": 0, "listens": 0,
                            "lastPlayed": null, "finishedShare": null, "addedAt": "...", "playClass": "never" } }] }
```

`groups` count the items with this `status` by action and place. Items are sorted by place, then action. `reason` is plain words. Rule items add rule evidence (`skips`, `skipRate`, `listenRatio`; playlist items `playlistId`, `playlistName`, `positions`; duplicates `keep`, `duplicates`).

### `PATCH /api/library/plans/:id/items`

Body `{ "ids": [17, 18] | "all" | { "action": "archive", "where": "liked" | "<playlist id>" }, "included"?: false, "action"?: "archive" | "remove" }`. The object form is one group of `groups`. Only open items of an open plan; `action` only on items that take a song out (with `"all"` or a group, the others are left as they are). `{ "updated": 2 }`.

### `POST /api/library/plans/:id/dismiss` and `/restore`

Body `{ "ids"?: [...] | "all" }` (default `"all"`; dismiss also takes a group). A rule plan dismisses (restores) items; another plan with `"all"` is dismissed (restored) whole. `{ "dismissed": 3 }`, `{ "restored": 3 }`.

### `POST /api/library/plans/:id/apply`

Applies the plan's ticked open items. Answers at once, `202 { "batch": Batch }` with `status: "running"`; the writes go on on the server whether or not the page stays. Follow it with `GET /api/library/batches/:id`. Only one apply or undo runs at a time: `409 batch_running`. `409 spotify_not_connected`, `503 spotify_paused` before anything starts; `400 invalid_selection` when nothing is ticked or the plan is not open.

Each item is checked against the library as last synced; a stale one is skipped with a reason ("No longer in your liked songs", "Already in your liked songs", "Not one of your playlists any more", "No longer in the playlist", "No longer has extra copies", "Already in the playlist", "The playlist changed in Spotify since the last sync"). The last one comes from a snapshot check per playlist touched (`GET /playlists/{id}?fields=snapshot_id`) and flags the playlist for the next sync pass.

Writes are grouped, interactive priority (ahead of job calls): archive adds (`POST /playlists/{archive}/items`, 100 a call), liked removals (`DELETE /me/library`, 40 a call), saves (`PUT /me/library`, 40 a call), then per playlist one removal of every affected URI (`DELETE /playlists/{id}/items`, 100 a call), one insert per run of kept copies that land next to each other, and additions (100 a call). Calls for N items: liked songs `ceil(N/40)` (plus `ceil(N/100)` archive adds and 1 to make the archive once); songs from one playlist 1 snapshot check + `ceil(N/100)` (plus archive adds); N duplicates in one playlist 1 + 1 + one per run of kept copies (at most N).

The batch records each write and its undo entry as Spotify accepts it, so a stop part way leaves `status: "partial"` with exactly what was applied, and undo restores only that. A restart marks a running batch `partial` or `failed` ("Stopped when encore restarted").

`Batch`:

```json
{ "id": 4, "planId": 3, "planTitle": "Liked songs never played", "status": "running" | "done" | "partial" | "failed",
  "selected": 8, "applied": 5, "actions": { "archive": 5, "remove": 0, "save": 0, "add": 0, "dedupe": 0 },
  "skipped": [{ "id": 17, "name": "...", "artist": "...", "action": "archive", "reason": "No longer in your liked songs" }],
  "notApplied": [{ "id": 18, "name": "...", "artist": "...", "action": "archive" }],
  "error": "Spotify API 500: ...", "calls": 4, "canUndo": true,
  "undo": { "status": null | "running" | "done" | "failed", "error": null, "undoneAt": null },
  "appliedAt": "...", "finishedAt": "..." }
```

Progress while running: `applied + skipped.length` of `selected`. `notApplied` is filled once the batch stops.

### `POST /api/library/conversations`

Body `{ "message": "clean up what I don't listen to anymore", "threadId"?: 12, "context"?: PageContext }` (message 1-2000 characters; `context` as in [Page context](#page-context)). Without `threadId` it starts a conversation; with one it continues it. Claude (feature `library`, effort medium, at most 20 model calls) reads the library with tools and submits a plan; later messages change the same plan, keeping the owner's unticks and archive/remove switches on songs that stay. Supports `Accept: text/event-stream` (see [Assistant runs](#assistant-runs)). Response (or the `done` event):

```json
{ "planId": 9, "threadId": 12, "reply": null, "songs": 214 }
```

`planId` is `null` and `reply` holds Claude's question when the first turn asks before planning. `502 llm_incomplete` when Claude finished with neither a plan nor a reply. `503 llm_not_configured`, `402 llm_budget_exceeded` as for every Claude route.

Tools Claude gets: `library_overview` (counts by when last played, playlists, overlaps, history start), `find_library_songs` (filter by place, when last played, artists, text, month added, listens; sort; at most 100), `played_not_liked`, `submit_plan` (groups by filter and single songs; at most 3,000 songs). Tool results use plain words ("over 6 months ago", "never") and opaque song references (`#123`, the tracks row id); a title, summary or reason containing a reference, a snake_case id or a field name is sent back as an error, so none reaches the owner. Only the owner's playlists, never app-owned ones, can be named.

### `GET /api/library/conversations/:threadId`

`{ "threadId": 12, "planId": 9, "turns": [{ "role": "owner" | "assistant", "text": "..." }] }`.

### Standing instructions

A saved instruction with a schedule. The `library_plans` job (hourly, only with `JOBS_ENABLED`) starts a conversation for each switched-on instruction that is due (weekly: 7 days after the last run, monthly: 30), counted in the ledger and the monthly cap like any Claude call. The plan waits as an open plan with `source: "standing"`; the previous open plan from the same instruction is dismissed. It never applies anything. At the cap the run stops with `lastError` "The monthly AI budget is spent".

- `GET /api/library/standing`: `{ "items": [{ "id": 1, "instruction": "...", "cadence": "weekly" | "monthly", "enabled": false, "lastRunAt": null, "nextRunAt": null, "lastPlanId": null, "lastError": null }] }`. `nextRunAt` is `null` while switched off.
- `POST /api/library/standing`: body `{ "instruction", "cadence", "enabled"?: false }`, `201` with the item. Off by default.
- `PATCH /api/library/standing/:id`: any of the same fields. `DELETE /api/library/standing/:id`: `{ "deleted": true }`.

### `GET /api/library/batches` and `GET /api/library/batches/:id`

`{ "items": [Batch] }` (newest 50), `{ "batch": Batch }`.

### `POST /api/library/batches/:id/undo`

Starts the undo and answers at once, `202 { "batch": Batch }` with `undo.status: "running"`. Grouped like apply: additions taken back out, removed playlist entries re-inserted at their original positions (ascending, one call per run of neighbouring positions), liked songs saved again or removed again (40 a call), and the archive entries taken out (unless another batch not undone still holds them). Items return to `open`; an applied one-off plan opens again. A stop part way leaves `undo.status: "failed"` and keeps what is left to send; undo again to finish. Undo assumes the playlist did not change since.

## Discord

No gateway connection. Set `DISCORD_APPLICATION_ID`, `DISCORD_PUBLIC_KEY` and `DISCORD_OWNER_ID` to enable the endpoint, and `DISCORD_BOT_TOKEN` plus `DISCORD_CHANNEL_ID` for channel posts; point the Discord application's Interactions Endpoint URL at `PUBLIC_BASE_URL/api/discord/interactions`.

### `POST /api/discord/interactions` (public)

Every request must carry a valid Ed25519 signature (`X-Signature-Ed25519` over `X-Signature-Timestamp` + raw body, application public key), else `401 invalid_signature`. Answers `PING`. Only `DISCORD_OWNER_ID` may run commands or press buttons; anyone else gets an ephemeral refusal. Commands that may call Spotify answer with a deferred response (type 5) and edit the original message when done, inside Discord's 3 s limit. `404` when Discord is not configured.

Guild commands (registered with a bulk overwrite at startup when `DISCORD_BOT_TOKEN` and `DISCORD_GUILD_ID` are set, or `bun run discord:register`):

| Command | Does |
| --- | --- |
| `/now` | What is playing, with album art (watcher cache) |
| `/play query` | Plays the best match: the owner's history first (most listened song whose name contains `query`), then Spotify search |
| `/queue query` | Same match, added to the queue |
| `/skip` | Next track |
| `/stats [range]` | Hours, listens, skip rate, songs, artists, top artist and song. `range`: `week`, `month` (default, last 30 days), `year`, `all` |
| `/top [kind] [range]` | Top 10 `artists` (default) or `songs` by hours |
| `/onthisday` | Same month-day in earlier years, top 3 songs per year |
| `/forgotten` | 5 forgotten favourites (90 days, 10+ listens), each with a Queue button |
| `/releases` | Unseen new releases from the radar |
| `/cleanup` | Open item counts of the rule plans and a link to the dashboard; never applies |
| `/set moment` | Deferred. Builds a set with Claude (up to 1000 chars). Shows the title (links to the dashboard), track count, the first 4 tracks with album art and reasons, and buttons Save to Spotify, Play now, Open in dashboard. If Claude asks a question instead, the question is the message content |
| `/picks` | This week's picks: one embed per pick with album art, reason and source link; per pick (first 5) buttons Save, Not now, Never. Never generates picks |
| `/ask question` | Deferred. Plain-text answer from Claude (up to 1000 chars in, 2000 out) |

Button custom ids are `prefix:arg`:

| Custom id | Does (reply is ephemeral) |
| --- | --- |
| `queue:<track URI>` | Adds the song to the queue |
| `setsave:<set id>` | Saves the set to its private Spotify playlist (same as `POST /api/sets/:id/playlist`) |
| `setplay:<set id>` | Plays the set through a DJ session on the active device (same as `POST /api/sets/:id/play`) |
| `pick:<pick id>:save` | Pick state `saved`, and saves the song to the Spotify library (`PUT /me/library`) |
| `pick:<pick id>:notnow` | Pick state `not_now` |
| `pick:<pick id>:never` | Pick state `never` (blocks as for `PATCH /api/picks/:id`) |

Claude errors are shown as messages: not configured, budget used up (with the amounts), declined, stopped early; unknown sets and picks say "That no longer exists."

Channel posts: with `DISCORD_BOT_TOKEN` and `DISCORD_CHANNEL_ID` set, the `picks` and `digest` jobs post to the channel after every hourly run: this week's picks (same message as `/picks`, once per week, as soon as picks exist), the newest weekly recap (once per period, while under 8 days old) with an embed of up to 10 radar releases flagged new and first seen since the recap's first day, the newest monthly recap (once per month, while under 32 days old) and the newest finished yearly recap (once per year, while under 32 days old). Each recap post carries its share card (`recap.png`, 1200 x 630) as an attachment shown in the first embed; a card that cannot be drawn is logged and the post goes without it. Dates in posts are written out ("22 Oct 2026"). What was posted is stored in job state `discord_posts` (`{ picks: week, weekly: periodKey, monthly: periodKey, yearly: periodKey }`), so restarts and repeated runs do not post twice. A failed post is retried on the next run.

Seams for other modules (`src/discord/`): `DiscordRegistry.addCommand({ definition, defer, ephemeral?, handle })` and `addComponent({ prefix, defer, ephemeral?, handle })` on `discord.registry` (created in `src/main.ts` by `createDiscord`); handlers get `{ ctx: { db, config, services, now }, interaction, options | arg }` and return a message (`content`, `embeds`, `components`). Throw `UserFacingError` for a message the owner should see. Add commands before `registerCommands` runs. To post outside an interaction (a weekly digest), call `postToChannel(discord, message)` or `discord.rest.postMessage(channelId, message)`; `discord.rest.editMessage` edits it. All messages are sent with `allowed_mentions: { parse: [] }`; pass names through `plain()` (escapes markdown, breaks `@` mentions, truncates).

## MCP

`/mcp` (streamable HTTP, `@modelcontextprotocol/server`, stateless) when `MCP_TOKEN` is set or `MCP_OAUTH` is on; `404` otherwise. Needs `Authorization: Bearer <token>`, where the token is `MCP_TOKEN` or an OAuth access token (below). Without one: `401`; with OAuth on, the `401` carries `WWW-Authenticate: Bearer resource_metadata="<PUBLIC_BASE_URL>/.well-known/oauth-protected-resource/mcp", scope="mcp"` (plus `error="invalid_token"` when a token was sent). Tools return JSON text with the same shapes as the HTTP endpoints:

| Tool | Input |
| --- | --- |
| `overview` | `from?`, `to?` |
| `top` | `kind` (`artists`, `songs`, `albums`), `sort?`, `limit?`, `from?`, `to?` |
| `history` | `from?`, `to?`, `artist?`, `songKey?`, `uri?`, `outcomes?` (`through`, `early`, `midway`, `interrupted`), `q?`, `limit?`, `offset?` |
| `lookup` | `query?` (name search) or `artist` (+ `album`) or `songKey`/`uri` (entity page) |
| `on_this_day` | `date?`, `limit?` |
| `forgotten` | `days?`, `minListens?`, `limit?` |
| `discovery` | `from?`, `to?`, or `month` (`YYYY-MM`, that month's new artists and songs), `limit?` |
| `comebacks`, `loyalty`, `podcasts` | `from?`, `to?`, `limit?` |
| `records` | `from?`, `to?`. Records, `streaks` and `milestones` in one result |
| `decades` | `from?`, `to?` |
| `year_compare` | `a?`, `b?` |
| `listening_calendar` | `year?` |
| `listening_sessions` | `from?`, `to?` |
| `play_starts` | `from?`, `to?` |
| `variety` | `from?`, `to?` |
| `seasonal` | `from?`, `to?`, `limit?` |
| `staying_power`, `encore_finds`, `obsessions` | `from?`, `to?`, `limit?` |
| `now_playing` | none |
| `releases` | `status?` (`new`, `recent`), `days?`, `includeSeen?` (default `false`), `includeReissues?` (default `false`) |
| `mark_release_seen` | `ids` (release ids, album URIs or links) or `all: true` (every unseen release). `{ "marked": 2 }` |
| `create_playlist` | `name`, `description?`, `public?` (default `false`), `tracks?`. `{ "id", "url", "added" }` |
| `add_to_playlist` | `playlist` (id, URI or link), `tracks` (1-500). `{ "added", "alreadyInPlaylist" }` |
| `play` | `uris` (1-50 track URIs) |
| `add_to_queue` | `uri` |
| `pause`, `resume`, `skip_next`, `skip_previous` | `device_id?` (default: the active device). `{ "ok": true }` |
| `devices` | none. `{ "devices": [{ "id", "name", "type", "active", "restricted", "volume" }] }` |

`tracks` takes track ids, `spotify:track` URIs, `open.spotify.com` track links, or song objects with a `uri`, so the `items` of `forgotten`, `top` or `history` can be passed as they are. Repeated tracks are sent once; `add_to_playlist` reads the playlist first and skips tracks it already holds. Tracks go to Spotify 100 per request.

Spotify tools check the stored grant first: playlist tools need `playlist-modify-private` and `playlist-modify-public`, playback controls `user-modify-playback-state`, `devices` `user-read-playback-state`. A missing scope returns a tool error, `Re-authorize Encore to grant <scope>: connect Spotify again in encore Settings.`, without calling Spotify. No active device, Spotify Premium missing, and Spotify not connected or paused also return tool errors that say what to do. When a new playlist's tracks fail to add, the error names the playlist that was made.

There are no library or playlist removal tools.

### OAuth

With `MCP_OAUTH` on, encore is an OAuth 2.1 authorization server for `/mcp`, so clients that cannot send a fixed header (claude.ai custom connectors, Claude Desktop and mobile) connect by signing in with the owner's passkey. It follows the MCP authorization spec (revisions 2025-06-18 to 2026-07-28): protected resource metadata (RFC 9728), authorization server metadata (RFC 8414), dynamic client registration (RFC 7591), authorization code with PKCE `S256` only, resource indicators (RFC 8707), revocation (RFC 7009). All of it answers `404` while `MCP_OAUTH` is off. The issuer is `PUBLIC_BASE_URL`; the one resource is `PUBLIC_BASE_URL/mcp`, so a client must use that address, not one of `REDIRECT_HOSTS`. Errors from `/oauth/*` are OAuth JSON: `{ "error": "invalid_grant", "error_description": "..." }`. The `/.well-known/*` and `/oauth/register|token|revoke` responses allow any origin (CORS); none of them read cookies.

| Route | Does |
| --- | --- |
| `GET /.well-known/oauth-protected-resource/mcp`, `GET /.well-known/oauth-protected-resource` | `{ resource, authorization_servers: [issuer], scopes_supported: ["mcp"], bearer_methods_supported: ["header"], resource_name }` |
| `GET /.well-known/oauth-authorization-server` | `issuer`, the four endpoints below, `code_challenge_methods_supported: ["S256"]`, `token_endpoint_auth_methods_supported: ["none"]`, `scopes_supported: ["mcp", "offline_access"]`, `authorization_response_iss_parameter_supported: true` |
| `POST /oauth/register` | JSON `{ redirect_uris, client_name? }`. `201` with `client_id`, `client_id_issued_at`, `token_endpoint_auth_method: "none"` (public clients only, no secret). Redirect URIs must be `https`, or `http` on `localhost`, `127.0.0.1` or `[::1]`, with no fragment (`400 invalid_redirect_uri`). A client that never connects is deleted after 7 days |
| `GET /oauth/authorize` | `response_type=code`, `client_id`, `redirect_uri` (exact match; a loopback URI matches on any port), `code_challenge` + `code_challenge_method=S256`, `state?`, `scope?` (`mcp`, `offline_access`), `resource?` (must be `PUBLIC_BASE_URL/mcp`). An unknown client or redirect URI answers a `400` page and redirects nowhere. Other problems redirect with `error` (`invalid_request`, `invalid_target`, `invalid_scope`, `unsupported_response_type`). A valid request redirects to `/connect/<request id>` in the web app: sign in with the passkey if needed, then Allow or Deny. The request lives 10 minutes in memory |
| `POST /oauth/token` | `application/x-www-form-urlencoded` only. `grant_type=authorization_code` with `client_id`, `code`, `code_verifier`, `redirect_uri`, `resource?`; or `grant_type=refresh_token` with `client_id`, `refresh_token`, `resource?`, `scope?`. `{ access_token, token_type: "Bearer", expires_in: 3600, refresh_token, scope }`, `Cache-Control: no-store`. Codes live 2 minutes and work once; a second use revokes what the first issued. Access tokens live 1 hour, refresh tokens 30 days and rotate on every use. Failures: `invalid_client` (`401`; for a refresh, an unknown client is `invalid_grant`), `invalid_grant`, `invalid_target`, `invalid_scope`, `unsupported_grant_type` |
| `POST /oauth/revoke` | Form `token`, `client_id`. Always `200`. A refresh token ends the whole connection; an access token only itself |

Codes and tokens are stored as SHA-256 hashes only. The redirect after consent carries `code` (or `error=access_denied`), `state` and `iss`.

Session routes for the consent page and Settings (cookie, same-origin JSON writes like the rest of `/api`):

- `GET /api/mcp/requests/:id`: `{ "clientName": "Claude", "redirectHost": "claude.ai", "loopback": false, "tools": { "read": ["overview", ...], "playback": ["play", ...], "write": ["create_playlist", "add_to_playlist", "mark_release_seen"] } }`. `clientName` is what the client registered, not verified. `loopback`: the redirect goes to this computer. `404 oauth_request_not_found` once expired or answered.
- `POST /api/mcp/requests/:id` `{ "decision": "allow" | "deny" }`: `{ "redirectTo": "<redirect URI with code or error, state, iss>" }`. The page navigates there.
- `GET /api/mcp/connections`: `{ "connections": [{ "id": 3, "clientName": "Claude", "redirectHost": "claude.ai", "connectedAt": "...", "lastUsedAt": "..." | null }] }`, newest first. One per allowed sign-in; `lastUsedAt` has one-minute resolution.
- `DELETE /api/mcp/connections/:id`: `{ "disconnected": true }`. Deletes the connection and its tokens; the client must sign in again. `404` when unknown.

## Assistant (Claude)

AI features, through the provider chosen in Settings (Anthropic, OpenAI, Google or an OpenAI-compatible server): sets, weekly picks, ask, liner notes, digests, and the optional DJ re-planner. HTTP routes are session only (the admin token is rejected); the same features are in Discord (see Discord). Every call is recorded in a ledger and priced; see `GET /api/llm/spend`.

### Errors

| Status | `code` | When |
| --- | --- | --- |
| 503 | `llm_not_configured` | No AI provider set up (see `ai` in `GET /api/status`) |
| 409 | `llm_price_required` | An OpenAI-compatible model with no price on a server that is not local; set `aiInputPrice` and `aiOutputPrice`. `details: { model }` |
| 402 | `llm_budget_exceeded` | This month's spend reached `MONTHLY_BUDGET_USD`. `details: { month, spentUsd, capUsd }` |
| 422 | `llm_refused` | The model declined the request. `details: { category }`, `null` (providers do not report one) |
| 502 | `llm_incomplete` | The model stopped without a result (no set or picks submitted, output cut off) |
| 502 | `llm_failed` | Provider error after retries. The message carries the HTTP status only |
| 409 | `spotify_not_connected` | A Spotify lookup or playlist write was needed |
| 503 | `spotify_paused` | Spotify rate limit or quota pause. `details: { reason, until }` |
| 502 | `spotify_failed` | Spotify call failed |
| 409 | `picks_exist` | Picks for this week already exist. `details: { week }` |
| 409 | `set_empty` | Saving a set with no tracks |
| 404 | `not_found` | Unknown set, pick, thread, digest, block or note |
| 409 | `period_unavailable` | A recap period that has not ended or that the history does not reach |
| 409 | `playlist_empty` | A recap period with no song listened to twice, so no playlist to save |
| 409 | `not_attachable` | Opening a chat on a plan that has no conversation of its own |

### Streaming

`POST /api/sets`, `POST /api/sets/:id/messages`, `POST /api/picks/generate` and `POST /api/ask` return JSON by default. Send `Accept: text/event-stream` to get Server-Sent Events instead:

| Event | `data` |
| --- | --- |
| `text` | `{ "delta": "..." }`: Claude's text as it is written |
| `task` | `{ "task": "answer" | "set" | "rule" | "plan" | "play" | "refine" }`: chat only, the task the router picked, before any other work |
| `tool` | `{ "name": "find_songs", "input": { ... } }`: a tool Claude called |
| `visual` | `{ "id": "v1", "visual": Visual }`: Ask only. A visual Claude drew with `show`, sent before the text that places it as `[[v1]]` |
| `done` | The same body the JSON response would have. Last event. |
| `error` | `{ "error": { "code", "message", "details"? } }`. Last event. |

Budget and configuration errors (`402`, `503`) are returned as normal JSON errors before the stream opens. Runs take 10 s to 2+ min (measured: ask 10-14 s, set 63 s, refine 27 s, picks 135 s), so stream or show progress.

### Sets

A set is a playlist built from a free-text request: songs from the owner's history plus verified songs the owner has never played, each with a reason. Refine it by conversation; each accepted change bumps `version`.

Set shape (`GET /api/sets/:id`, and `set` in create/refine):

```json
{
  "id": 1, "title": "Late drive", "description": "Night roads.", "request": "late drive, like my Mac Miller era",
  "version": 2, "conversationId": 4,
  "constraints": { "maxPerArtist": 2, "maxPerAlbum": null, "newSongs": 4, "exclude": { "artists": ["Drake"], "songs": [{ "songKey": "nights|frank ocean", "label": "Nights - Frank Ocean" }] } },
  "playlist": { "id": "3xYz...", "url": "https://open.spotify.com/playlist/3xYz...", "savedVersion": 1, "outdated": true },
  "coverUrl": "/api/sets/1/cover?v=e3b78ab8bd4c3322",
  "createdAt": "...", "updatedAt": "...",
  "items": [{
    "position": 1, "kind": "library", "songKey": "woods|mac miller", "uri": "spotify:track:...",
    "name": "Woods", "artist": "Mac Miller", "album": "Circles",
    "albumArtUrl": "https://i.scdn.co/image/...", "artistImageUrl": "https://i.scdn.co/image/...",
    "reason": "Played through 41 of 44 night plays.",
    "pinned": false,
    "history": { "listens": 44, "lastPlayed": "..." },
    "outcome": { "plays": 3, "finished": 2, "skipped": 1, "firstPlayedAt": "..." },
    "dj": { "finished": 1, "skipped": 0 }
  }],
  "djSessions": 1,
  "conversation": [{ "role": "owner", "text": "late drive, ..." }, { "role": "assistant", "text": "..." }],
  "changes": [{ "version": 2, "source": "claude", "message": "less sad", "at": "...",
                "added": [{ "songKey": "...", "name": "...", "artist": "..." }], "removed": [], "moved": [{ "songKey": "...", "name": "...", "artist": "...", "from": 5, "to": 2 }] }]
}
```

- `conversationId`: the chat conversation that made or changes the set (see [Chat](#chat)), `null` for sets made through Discord or before the chat.
- `kind`: `library` (in the history) or `new` (never played, verified on Spotify).
- `albumArtUrl`, `artistImageUrl`: artwork for the row, or `null` when not known yet. Album art comes from any known version of the song (or the Spotify search result for new songs); the artist image is the primary artist's. Picks and notes carry the same two fields.
- A refinement that changes mood or direction ("less sad") is applied to every track: familiar songs whose tags conflict with it are rejected unless the owner asked to keep them.
- `playlist` is `null` until saved. After the first save, a refinement or a removed track updates the playlist by itself. `outdated: true` when that update failed; saving again updates the same playlist.
- `coverUrl`: the set's generated cover (see `GET /api/sets/:id/cover`), `null` while the set has no tracks. `v` changes whenever the cover would change.
- `outcome` counts plays of the song after the set was saved (or created, if never saved), from all sources: `finished` counts plays played through and `skipped` plays skipped early or midway (see Outcome); API rows have no outcome and count in neither. Refreshed hourly.
- `history`: for `library` tracks, the owner's all-time listens and last play of the song; `null` for `new` tracks.
- `pinned`: the owner pinned the track. A refinement that leaves out a pinned track is rejected and Claude must keep it; Claude is told which tracks are pinned with every refinement.
- `changes`: one entry per version after the first, oldest first. `source` is `claude` (a refinement; `message` is the owner's message) or `owner` (a track removed by hand; `message` is `null`). `moved` lists kept songs whose order relative to the other kept songs changed (songs only shifted by an insert or removal are not listed); `from` and `to` are 1-based positions.
- `constraints`: hard rules the set's songs must meet; `null` means no limit. `maxPerArtist` (1-80) counts songs by primary artist. `maxPerAlbum` (1-80) counts by album name, case-insensitive; songs without an album are not counted. `newSongs` (0-80) is the exact number of `new` songs; every other song comes from the history. `exclude.artists` (names, case-insensitive, at most 100; matched against every credited artist of a new song and the primary artist of a library song) and `exclude.songs` (`songKey` plus a display `label`, at most 200) apply to this set only; blocks (see Blocks) are the permanent exclusions and apply everywhere. The model is told the constraints with every message, and `submit_set` rejects a set that breaks one with an error that names the tracks, so the model must change the songs. Sets made before constraints existed have none (all `null`, empty lists).
- `dj`: `{ finished, skipped }` for this track across the DJ sessions started from the set (`POST /api/sets/:id/play` or the Discord Play now button), from the watcher's live plays. `djSessions` on the set counts those sessions.

#### `POST /api/sets`

`{ "request": "late drive, like my Mac Miller era, half songs I've never heard", "context"?: PageContext, "constraints"?: Partial<Constraints> }` (1-2000 chars; [Page context](#page-context)). A constraint field left out takes its default from settings (`defaultMaxPerArtist`, `defaultMaxPerAlbum`, `defaultNewSongs`; exclusions default to none); `null` turns a limit off for this set. The set keeps its values when the defaults change later. `201 { "set": Set, "reply": null }`. `reply` is text when Claude asks a question instead of building; the set then has `version: 0` and no items, and the owner answers via `POST /api/sets/:id/messages`.

#### `POST /api/sets/:id/messages`

`{ "message": "less sad, and swap track 3 for something more upbeat", "context"?: PageContext }`. `200 { "set": Set, "changed": true, "reply": null }`. `changed: false` with a `reply` when Claude answered without changing the set. When the set changed and was saved to Spotify before, its playlist is updated as by `POST /api/sets/:id/playlist` before the response; if that fails, the change stands and `playlist.outdated` stays `true`.

A refinement keeps the set's constraints. When the owner's message asks for a change ("max 2 per artist", "no Drake"), the model changes them with its `set_constraints` tool before it resubmits; the change is stored on the set even if the model then answers without resubmitting.

#### `PATCH /api/sets/:id/constraints`

Body: any of the `constraints` fields. Fields left out keep their value; `exclude` replaces both lists. `200 Set`. Works without an AI provider; does not start a run and does not change the songs or `version`: the next refinement must meet the new constraints. `400 invalid_request` for out-of-range values, `404 not_found` for an unknown set.

#### `GET /api/sets`

Params `limit` (1-100, default 20), `offset`. `{ "items": [Set without items/conversation/changes, plus "tracks": 16 and "covers": [album art URL]], "total": 3, "limit": 20, "offset": 0 }`, newest change first. `covers` has the album art of the first 4 tracks that have one.

#### `GET /api/sets/:id/cover`

The set's cover as a 640 x 640 `image/jpeg`, drawn on the server from the title and the album art of up to 8 distinct albums in set order (fetched from Spotify's image CDN, outside the Web API quota). With fewer than 2 album covers that load, it is drawn as rings in the set's colours, without the network. A title with characters the bundled fonts cannot draw (Latin and Arabic are covered; CJK, Thai and others are not) is left off the image. The image is drawn on the first request after anything it depends on changes (title, album art) and stored. Requested with the current `v` from `coverUrl`, it is cached for good (`Cache-Control: private, max-age=31536000, immutable`); otherwise `no-cache` with an `ETag` (`304` on `If-None-Match`). A cover drawn while some album art failed to load is not cached for good and is redrawn after an hour. `404 not_found` for an unknown set or a set without tracks.

#### `POST /api/sets/:id/playlist`

Saves the set to a private Spotify playlist: created on the first save, then renamed and its items replaced in place, and uploads the set's cover as the playlist image. `200 { "playlistId": "...", "playlistUrl": "...", "tracks": 16, "cover": { "status": "uploaded" } }`. Does not start playback.

`cover.status`: `uploaded`; `unchanged` (the playlist already has this cover, so nothing was sent); `missing_scope` (the Spotify grant lacks `ugc-image-upload`; connect Spotify again); `failed` (drawing or uploading failed; the save itself stands and the next save tries again). The upload is `PUT /playlists/{id}/images` through the paced Web API queue, JPEG quality stepped down from 92 until the base64 body is at most 256 KB.

#### `POST /api/sets/:id/play`

Body `{ "deviceId"? }` or no body. Starts a DJ session with the set's tracks in order (replacing any active session) and links it to the set. `200 { "session": Session }` (see DJ session). `409 set_empty`, `409 no_active_device`, `403 premium_required`.

#### `PATCH /api/sets/:id/items/:position`

`{ "pinned": true }`. Pins or unpins one track. `200 Set`. Does not change `version`. `404 not_found` for an unknown set or position.

#### `DELETE /api/sets/:id/items/:position`

Removes one track and renumbers the rest. `200 Set` with `version` + 1 and a `changes` entry with `source: "owner"`. A set saved to Spotify before has its playlist updated the same way as after a refinement. `404 not_found` for an unknown set or position.

#### `DELETE /api/sets/:id`

`{ "deleted": true }`. The Spotify playlist, if any, is left in the owner's account.

### Weekly picks

Each week (Monday-based, local time) Claude picks `PICKS_PER_WEEK` songs the owner has never played, `PICKS_FAR_OUT` of them further from their taste. Generated automatically at `PICKS_WEEKDAY`/`PICKS_HOUR` local time, or on demand.

Pick shape:

```json
{
  "id": 7, "week": "2026-11-09", "position": 1, "uri": "spotify:track:...", "songKey": "no love|lyves",
  "name": "No Love", "artist": "Lyves", "album": "...", "releaseDate": "2016-05-20",
  "albumArtUrl": "https://i.scdn.co/image/...", "artistImageUrl": null,
  "reason": "Sampled on WHEN SPARKS FLY, which you played through 38 times.",
  "source": { "url": "https://www.whosampled.com/...", "title": "..." },
  "distance": "near", "state": "new", "stateAt": "...",
  "outcome": { "plays": 2, "finished": 2, "playDays": 2, "inLibrary": true, "firstPlayedAt": "...", "hit": true }
}
```

- `distance`: `near` or `far`.
- `source`: the web search result from the run that supports the reason. With a provider that has web search (`ai.webSearch` in `GET /api/status`), a pick is stored only when its source was returned by that run's search and names the song or its artist. `null` on picks made without web search (an OpenAI-compatible provider) and on picks made before this field existed.
- Constraints: one pick per artist. The `defaultMaxPerAlbum` setting caps picks per album (by album name) and is checked like a set's constraints; `defaultMaxPerArtist` and `defaultNewSongs` do not apply (every pick is new).
- `state`: `new`, `saved`, `not_now`, `never`. `never` blocks the song from all future suggestions (sets and picks); a second `never` for the same artist blocks the artist. Moving a pick out of `never` lifts those blocks. `not_now` songs may be picked again after 28 days.
- `outcome.hit`: in the Spotify library, or state `saved`, or played through at least once and played on 2+ days; never for state `never`. Plays are refreshed hourly, library state daily.

#### `GET /api/picks`

Param `week` (`YYYY-MM-DD`, the Monday; default this week). `{ "week": "2026-11-09", "picks": [Pick], "stats": { "settled": 10, "played": 6, "hits": 3, "hitRate": 0.3 }, "playlist": { "playlistId": "...", "url": "..." } | null }`. `stats` covers picks older than 7 days. `playlist` is the Weekly picks living playlist (see Living playlists) while it exists in Spotify, else `null`.

#### `GET /api/picks/weeks`

Param `limit` (1-104, default 12). `{ "items": [{ "week": "2026-11-09", "picks": 5, "played": 2 }] }`.

#### `POST /api/picks/generate`

Generates this week's picks now. `201 { "week", "picks": [Pick], "stats" }`. `409 picks_exist` if this week already has picks.

#### `PATCH /api/picks/:id`

`{ "state": "saved" | "not_now" | "never" | "new" }`. `200 Pick`. When Weekly picks is on, it is refreshed afterwards (no call when its contents stay the same).

### Blocks

#### `GET /api/blocks`

`{ "items": [{ "id": 1, "kind": "song" | "artist", "key": "no love|lyves", "label": "No Love - Lyves", "reason": "never on weekly pick 2026-11-09", "createdAt": "..." }] }`

#### `DELETE /api/blocks/:id`

`{ "deleted": true }`.

### Ask

Natural-language questions about the listening history. Claude answers from read-only analytics tools. The tools follow the Metric definitions: skips and skip rates come from export and live rows, and API rows count as listens with no skip, device or country data.

An answer is prose with visuals in it. Every tool result reaches Claude as `{ "ref": "r3", "result": ... }`. To draw numbers, Claude calls `show` with visuals that cite results by ref and path (`{ "ref": "r3", "path": "rows.0.hours" }`); the server copies the values from the results of the same run, so a visual never holds a number Claude typed. A visual citing a ref from another run, a path that holds nothing or no number, or a label or title with a number other than a year or date is rejected, and Claude is told why. Claude places each accepted visual in its text as `[[v1]]`; markers of unknown visuals are dropped. Each number in the prose is checked against every number the run's tools returned (to the precision it is written, a share also as a percentage, a list's length too); years, dates, times and days of the month are not checked. A number that matches nothing is kept and marked `unchecked`.

`Answer`:

```json
{
  "version": 1,
  "blocks": [
    { "type": "text", "spans": [{ "text": "You listened 36.4 hours in October " }, { "visual": "v1" }, { "text": ", and played " }, { "text": "999", "unchecked": true }, { "text": " songs twice." }] },
    { "type": "visual", "id": "v2" }
  ],
  "visuals": { "v1": Visual, "v2": Visual },
  "basis": "your plays in September and October 2026."
}
```

`basis` is the closing "Based on:" line without its prefix, or `null`. A `text` block is a paragraph; a `{ "visual" }` span sits inside it (pair, share, series); a `visual` block stands alone (ranked, compare, or a series on a line of its own).

`Visual` (`unit`: `{ "type": "hours" }`, `{ "type": "percent" }` for a share of 0 to 1, or `{ "type": "count", "noun": "plays" }`):

| `kind` | Fields |
| --- | --- |
| `pair` | `label`, `unit`, `now`, `before`: one measure now against before |
| `share` | `label`, `share` (0 to 1), `before` (0 to 1 or `null`) |
| `series` | `title`, `unit`, `axis` (`year`, `month`, `week`, `day`, `hour`, `weekday`, `text`), `points: [{ "x", "y" }]` (2 to 120, in order) |
| `ranked` | `title`, `unit`, `rows: [{ "item", "value" }]` (1 to 10). `item`: `{ "kind": "song", "name", "artist", "songKey", "uri", "art" }`, `{ "kind": "artist", "name", "art" }`, `{ "kind": "album", "name", "artist", "art" }` or `{ "kind": "label", "name" }`; `uri` and `art` are looked up by the server, `null` when unknown |
| `compare` | `title`, `unit`, `nowLabel`, `beforeLabel`, `rows: [{ "label", "now", "before" }]` (2 to 8) |

An answer is stored with its values when it is written, so it reads the same after the data changes. Answers written before answers were structured have no `content`; their `text` is the whole answer.

#### `POST /api/ask`

`{ "question": "Why did I stop playing Joji?", "threadId": 3, "context": PageContext }` (`threadId` optional, continues a thread; `context` optional, see [Page context](#page-context)). `200 { "threadId": 3, "turn": 1, "answer": "...", "content": Answer, "toolCalls": [{ "name": "artist_history", "input": { "artist": "Joji" } }] }`. `turn` is the answer's index in the thread's `turns`. `answer` is the answer as plain text for a chat message: prose, each block visual as lines ("1. Woods by Mac Miller: 20 plays"), then "Based on: ...".

#### `GET /api/ask/threads`

Param `limit` (1-100, default 20). `{ "items": [{ "id": 3, "title": "Why did I stop playing Joji?", "createdAt": "...", "updatedAt": "..." }] }`.

#### `GET /api/ask/threads/:id`

`{ "id": 3, "title": "...", "createdAt": "...", "updatedAt": "...", "turns": [{ "role": "owner" | "assistant", "text": "...", "content"?: Answer }] }`. `title` is the first question (up to 120 characters), as in the list. `content` is on Claude's answers written since answers were structured; `text` is then the plain-text form.

#### `GET /api/ask/threads/:id/turns/:turn/card`

An answer's share card as a PNG download (`Content-Disposition: attachment; filename="encore-answer.png"`). `turn` is the answer's index in `turns`. Param `format`: `wide` (1200 x 630, default) or `square` (1080 x 1080, filename ends `-square`). The encore mark, the question before the answer (two lines at most, cut with "…"), the answer's first sentence, and its leading visual on ink beside or above a dithered field drawn from the visual's art: the first block visual, else the first series, pair or share in the prose. A ranked list, a comparison or a chart is drawn as rows or columns; a pair as a one-row comparison; a share as figures. Text the bundled fonts cannot draw is left out. Drawn on request from the stored answer: no model call, no Web API call (art comes from Spotify's image CDN). `404` for an unknown thread, a turn past the end or a turn that is the owner's question.

#### `DELETE /api/ask/threads/:id`

`{ "deleted": true }`. Its answers are deleted with it.

### Chat

The one assistant the web app talks to. The owner writes; the server picks the task, then answers with that task's own prompt and tools, so a conversation can hold answers, sets, plans, rule drafts and songs to play. Discord and the MCP keep their own entry points (Chat integrations, MCP).

**Routing.** Each message starts with one small structured call (feature `chat`, effort low, JSON output `{ "task" }`) that sees only the message, the page it was sent from, the attached set or plan, and one line for each of the last 3 turns. Tasks:

| Task | Does | Feature | Produces |
| --- | --- | --- | --- |
| `answer` | Answers from the history, as [Ask](#ask); follows the conversation's last answer thread | `ask` | an Answer |
| `set` | Builds a set, as `POST /api/sets` | `sets` | a set; it becomes the attached object |
| `rule` | Drafts a rule playlist: `submit_rule` takes `{ name, about, rule }`, validated by the [Rules](#rules) schema and previewed against the database (as `POST /api/living/preview`); a rule that fails the schema or matches no songs is sent back to the model to fix. At most 8 model calls | `rules` | a rule draft, or the model's words when it could not make one |
| `plan` | Plans a library cleanup, as `POST /api/library/conversations`; answers the plan's pending question when the last turn asked one | `library` | a plan; it becomes the attached object |
| `play` | Picks songs from the history (`find_songs`, `artist_profile`, then `suggest_songs` with song keys in play order, 1 to 50, blocks respected). Starts nothing: the owner taps Play or Add to queue (`/api/player/play`, `/api/player/queue`) | `play` | songs to play |
| `refine` | Only offered while a set or plan is attached: changes it, as `POST /api/sets/:id/messages` (the saved playlist is updated after a change) or the plan's conversation | `sets`, `library` | the same set or plan |

An unreadable routing reply is treated as `answer`, which changes nothing. Each task's message carries the page context and up to 5 earlier turns as a note. Every call goes through the ledger and the monthly cap; `402` and `503` come before the stream opens.

#### `POST /api/chat`

Starts a conversation. Body `{ "message": "...", "context"?: PageContext }` (1 to 2000 characters). Stream or JSON; `201` (or the `done` event) `{ "conversationId": 4, "turn": Turn }`. A failed or cancelled first message leaves no conversation.

#### `POST /api/chat/:id/messages`

The same body, in conversation `:id`. `200 { "conversationId", "turn" }`. `404` for an unknown conversation.

`Turn`: `{ "id", "position", "message", "task", "at", "outcome" }`, `outcome` by `kind`:

| `kind` | Fields |
| --- | --- |
| `answer` | `threadId`, `turn` (the answer in that Ask thread, for its share card and public links), `text`, `content` (Answer) |
| `set` | `setId`, `changed`, `reply` (the model's question or answer instead of a change), `set`: `{ id, title, coverUrl, tracks, version, playlist: { url } \| null }` or `null` once deleted |
| `plan` | `planId` (`null` while the model's question waits), `threadId`, `reply`, `plan`: `{ id, title, status, open }` or `null` |
| `rule` | `draftId`, `reply`, `draft` (as `GET /api/living/drafts/:id`) |
| `play` | `title`, `songs: [{ songKey, uri, name, artist, album, albumArtUrl }]`, `reply` |

#### `GET /api/chat/conversations`

Params `q` (matches the title or any message, ignoring case), `limit` (1 to 200, default 50). `{ "items": [{ "id", "title", "produced": "answer" | "set" | "plan" | "rule" | "play" | null, "createdAt", "updatedAt" }] }`, last changed first. `produced` is what the newest turn made.

#### `GET /api/chat/:id`

`{ "id", "title", "subject": { "kind": "set" | "plan", "id", "title" } | null, "createdAt", "updatedAt", "turns": [Turn] }`. `subject` is the attached set or plan.

#### `PATCH /api/chat/:id`

Body `{ "title" }` (1 to 120 characters). The conversation as `GET`.

#### `DELETE /api/chat/:id`

`{ "deleted": true }`. Its answers go with it; sets, plans and rule drafts it made stay and lose the link.

#### `POST /api/chat/attach`

Body `{ "kind": "set" | "plan", "id" }`. `{ "conversationId" }`: the conversation that made the object, else a new one attached to it (titled with it), so the next message refines it. A plan with no conversation of its own (made by rule, from a group of songs) is `409 not_attachable`.

### Liner notes

A short note per song (samples, place in the artist's career, how it fits the owner's listening). Written once and cached forever.

#### `GET /api/notes?songKey=...`

The cached note, or `404` if none yet. Never calls Claude.

#### `POST /api/notes`

`{ "songKey": "woods|mac miller" }` or `{ "uri": "spotify:track:..." }`. Returns the cached note or writes one (about 18 s, measured).

```json
{ "songKey": "woods|mac miller", "uri": "spotify:track:...", "name": "Woods", "artist": "Mac Miller",
  "albumArtUrl": "https://i.scdn.co/image/...", "artistImageUrl": "https://i.scdn.co/image/...",
  "text": "...", "sources": [{ "url": "https://...", "title": "..." }], "model": "claude-opus-5-6",
  "createdAt": "...", "cached": false }
```

### Digests

Recaps of a week, a month or a year, each a page of sections built from numbers computed in code (`src/digest/facts.ts`); Claude only writes the words around them. Kinds: `weekly` (the 7 local days ending the day before `DIGEST_WEEKDAY`; `periodKey` is the last day), `monthly` (a calendar month, `YYYY-MM`) and `yearly` (a calendar year, `YYYY`). A period still going can be recapped so far, up to yesterday, and is brought up to date by a later `generate`. Each period is compared with the same stretch of the period before (the week or month before, as many days into it as the period covers; the year before up to the same day) when the history covers all of that stretch; otherwise there is no comparison and the page says so once. Generated by the `digest` job at `DIGEST_WEEKDAY`/`DIGEST_HOUR` local time (weekly), on the 1st at `DIGEST_HOUR` (monthly) and on 1 January at `DIGEST_HOUR` (the year before), or on demand. One recap per kind and period.

Claude returns structured output (`output_config.format`, a JSON schema): `{ "headline": "...", "takes": [{ "section": "listening", "text": "..." }] }`. Its lines carry no digits: a reply with digits is sent back once, then any line that still has one is dropped and the page shows the numbers alone there. Without Claude (no API key, or the monthly cap spent) the recap is stored with the numbers alone (`model: "code"`, `lines: null`), and a later `generate` adds the words.

#### `GET /api/digests`

Params `kind` (`weekly` | `monthly` | `yearly`, optional), `limit` (1-100, default 20). `{ "items": [{ "id": 1, "kind": "monthly", "periodKey": "2026-10", "from": "2026-10-01", "to": "2026-10-31", "label": "October 2026", "title": "Your month, October 2026", "headline": "...", "inProgress": false, "createdAt": "..." }] }`. `label` is the period's name ("7 – 13 Nov 2026", "October 2026", "2026"); `title` is "Your week, …", "Your month, …", "Your year, …" or "Your year so far, …"; `headline` is Claude's headline, else the first line of the text.

#### `GET /api/digests/timeline`

Every period the history reaches, for the Recaps page. No params.

```json
{ "historyStart": "2021-05-16",
  "current": { "week": TimelineRow | null, "month": TimelineRow | null, "weeks": [TimelineRow] },
  "years": [{ "year": TimelineRow, "months": [{ "month": TimelineRow, "weeks": [TimelineRow] }] }] }
```

`TimelineRow` is `{ "kind", "key", "label", "from", "to", "inProgress", "hours": 17.49, "before": 19.65 | null, "topArtist": "Mac Miller" | null, "recap": { "id", "headline": "..." | null, "stale": false } | null }`. `topArtist` is the artist with the most hours in what the period covers today, `null` without listening. `current` holds the week and month still going (null on their first day, before anything of them has passed) and the weeks that ended inside that month; `years` runs newest first, each year with its months (the month still going left out) and each month with the weeks whose last day is in it, newest first. A week recapped under an earlier `DIGEST_WEEKDAY` keeps its own row beside today's weeks. `hours` is the period's hours today; `before` the same stretch of the period before, null when the history does not cover it. `recap.headline` is the written headline (or the first line of a recap from before recaps were pages), null for figures only; `stale` is true for a recap of a period still going that days have passed since. Empty history: `historyStart: null`, nothing in `current` or `years`.

#### `GET /api/digests/:id`

The list item plus `text` (plain text for a chat message, dates written out), `facts`, `lines` (`{ headline, takes: { [section]: text } }` or `null`), `model`, `page` and `rendered` (`title`, a blank line, then `text`).

`page` is what the recap page draws:

```json
{ "kind": "monthly", "key": "2026-10", "label": "October 2026", "span": { "from": "2026-10-01", "to": "2026-10-31" }, "inProgress": false,
  "headline": "...", "headlineBy": "claude" | "facts" | "text",
  "compare": { "label": "September 2026", "from": "2026-09-01", "to": "2026-09-30", "scaled": false } | null,
  "note": "Your history starts 24 Nov 2024, so there is nothing earlier to compare with." | null,
  "quiet": false, "legacyText": null,
  "sections": [
    { "id": "listening", "take": "...", "hours": 36.4, "before": 40.1, "listens": 592, "listensBefore": 650, "artists": 399, "songs": 854, "daily": [1.2, 0.8] },
    { "id": "years", "take": null, "a": { "year": 2025, "hours": 998.5, "plays": 24978, "artists": 1299, "newArtists": 1057, "newSongs": 3487 }, "b": { "year": 2026, ... }, "artists": [{ "artist": "Mac Miller", "imageUrl": "...", "a": { "rank": 12, "hours": 9.1 }, "b": { "rank": 1, "hours": 57 }, "change": 11 }], "genres": [{ "value": "hip-hop", "a": 0.52, "b": 0.37 }], "moods": [] },
    { "id": "months", "take": null, "months": [{ "month": "2026-01", "hours": 30.2, "artist": "Mac Miller", "imageUrl": "https://i.scdn.co/...", "song": { "name": "Woods", "artist": "Mac Miller" } }] },
    { "id": "artists", "take": "...", "top": [{ "artist": "Mac Miller", "imageUrl": "...", "hours": 5.7, "share": 0.16, "before": 14.3 }], "up": [{ "artist": "...", "imageUrl": null, "hours": 4.1, "before": 2.7 }], "down": [] },
    { "id": "songs", "take": null, "songs": [{ "songKey": "...", "uri": "spotify:track:...", "name": "Loser", "artist": "3 Doors Down", "albumArtUrl": "...", "listens": 8, "hours": 0.5 }] },
    { "id": "taste", "take": "...", "genres": [{ "value": "rock", "share": 0.339, "before": 0.13 }], "moods": [] },
    { "id": "finds", "take": null, "newShare": 0.68, "songs": { "count": 4, "ofNew": 166, "top": [{ "songKey": "...", "uri": "...", "name": "...", "artist": "...", "albumArtUrl": null, "listens": 8 }] }, "artists": { "count": 2, "ofNew": 60, "top": [{ "artist": "...", "imageUrl": null, "listens": 4 }] } },
    { "id": "comebacks", "take": null, "items": [{ "artist": "The 1975", "imageUrl": "...", "lastBefore": "2025-01-10", "returned": "2025-08-02", "gapDays": 204 }] },
    { "id": "records", "take": null, "records": [{ "record": "day", "day": "2026-10-22", "hours": 9.1 }], "milestones": [{ "kind": "song", "threshold": 25, "day": "2026-10-13", "song": { "songKey", "uri", "name", "artist", "albumArtUrl" } }] },
    { "id": "rhythm", "take": null, "day": { "day": "2026-10-22", "hours": 3.4 }, "hour": { "hour": 8, "hours": 6.3 }, "byHour": [0, 0.2], "streak": { "days": 12, "from": "2026-10-03", "to": "2026-10-14" } | null },
    { "id": "tops", "take": null, "artist": { "artist": "Mac Miller", "imageUrl": "...", "hours": 5.7, "share": 0.16, "listens": 80 } | null, "song": { "songKey", "uri", "name": "Loser", "artist": "3 Doors Down", "albumArtUrl": "...", "listens": 8, "hours": 0.5 } | null, "album": Album | null },
    { "id": "albums", "take": null, "albums": [{ "album": "Circles", "artist": "Mac Miller", "albumArtUrl": "...", "hours": 2.1, "songs": 11, "listens": 30 }] },
    { "id": "styles", "take": null, "count": 51, "coverage": 0.99, "top": [{ "value": "jazz rap", "share": 0.06 }] },
    { "id": "race", "take": null, "months": ["2025-01", "2025-02"], "artists": [{ "artist": "Mac Miller", "imageUrl": "...", "ranks": [2, null] }] },
    { "id": "days", "take": null, "first": { "day": "2025-01-01", "song": { "songKey", "uri", "name", "artist", "albumArtUrl" } } | null, "discovery": { "day": "2025-04-14", "songs": 57 } | null, "loop": { "day": "2025-01-28", "listens": 18, "song": { ... } } | null }
  ] }
```

- Sections appear only when the numbers support them, in this order: `listening` always; `years` for a year whose year before has music, the history covering it from January (`years.artists` are this year's top 10 with their place the year before) (`stats/years` for the two years, kept with the recap when it is written, like every other figure, so reading the page does not compute it; `artists` are those played this year; a yearly recap stored without it has no `years` section); `months` for a year with two or more months of listening; `artists`, `songs` (the period's playlist: most listens, then most time, at least 2 listens, at most 15, 25 or 50 songs for a week, month or year; skips never lower a song), `finds` (songs and artists first played in the period and listened to again on another day of it, with `newShare`, the share of hours on songs first played in it, null on recaps stored before it was kept; needs earlier history), `comebacks` (artists back inside the period, at most 10, 50 for a year), `records` (all-time records set inside the period and milestones crossed in it), `taste` (only with a comparison and not in a year with `years`, tags whose share moved 5 points or more), `rhythm` (busiest day and hour, and `streak`, the longest run of days with a listen in the period). `quiet: true` (fewer than 5 listens or under half an hour) keeps only `listening`. A year whose year before holds under a quarter of its hours drops the comparison everywhere (`compare` null, no `before` values, no `years`, `movers` or `taste`) and `note` says "<year> has only <hours> of music, too little to compare with." With no written headline, `headline` is "<hours> of music, most of it <artist>" when that artist has over half the hours, else "…, led by <artist>".
- Later sections, from facts every recap now carries (`albums`, `styles`, `race`, `days`; a recap stored before them gains them, computed for its own span, the next time its period is opened): `tops` (the period's most played artist by hours with its share of the hours, song by listens, and album, the first of `albums`); `race` (a year only: the year's top 5 artists and their rank among every artist by hours in each month with listening, `null` for a month without them); `albums` (albums with at least 3, 4 or 5 of their songs listened to in a week, month or year, by hours, at most 5; there is no album track count to compare with); `styles` (the song tags' free-form subgenres merged across spellings, "alt" as "alternative", "rnb" as "r&b"; `count` is the styles with at least 2 songs listened to, `coverage` the share of the period's hours on tagged songs, `top` the 5 largest shares of tagged hours; shown only when `coverage` is at least 0.5); `days` (a month or year: the first song listened to, the day the most songs were heard for the first time ever, and the day one song was listened to most, from 5 listens). Order: `listening`, `tops`, `years`, `months`, `race`, `artists`, `albums`, `songs`, `finds`, `comebacks`, `records`, `styles`, `taste`, `days`, `rhythm`.
- `before` values are the compared period's. `share` values are 0 to 1. `byHour` is hours per local hour 0-23; `daily` hours per day of the period.
- `facts` from recaps written after insights landed also hold `discovery` (`newSongs`, `newArtists`, `newHours`, `newShare`; `null` when the history starts inside the period), `comebacks` (returning inside the period, as in `stats/comebacks`), `records` (all-time records set inside the period, as in `stats/moments`' record kind; empty when the history starts inside it), `streak` (the longest run of days with a listen in the period) and `milestones` (crossed inside the period). The page draws them as `finds.newShare`, `comebacks`, `records` and `rhythm.streak`; older recaps lack these fields and their sections.
- Recaps stored before recaps were pages (`facts` without `version: 2`) open with the same sections from their stored numbers: `headlineBy: "text"`, `compare.scaled: true` (their comparison was a typical period, scaled), `daily` and `byHour` null, and `legacyText` holds the text Claude wrote then, ISO dates written out.

#### `GET /api/digests/playlists`

Every period playlist encore made in Spotify, newest first: `{ "items": [{ "kind": "monthly", "key": "2026-10", "label": "October 2026", "url": "https://open.spotify.com/playlist/...", "source": "recap" | "living", "savedAt": "...", "songs": 25, "coverUrl": "/api/digests/periods/monthly/2026-10/cover?v=..." | null }] }`. `source` is `recap` for one saved from a recap, `living` for a year's This year so far kept when the year ended. `songs` counts the period's songs today (the `songs` section rule); `coverUrl` is null when there are none. Read from the database only; whether the playlist still exists in Spotify is not checked.

#### `GET /api/digests/periods/:kind/:key`

One period on the timeline. Opening an available period with no recap stores its figures first (no AI, `model: "code"`), and a figures-only recap of a period still going is brought up to yesterday, so `recap` is set for every available period. `{ "kind", "key", "label", "from", "to", "inProgress", "available", "reason": null | "before_history" | "not_ended", "previous": "2026-09" | null, "next": "2026-11" | null, "historyStart": "2024-11-24", "recap": <GET /api/digests/:id body without rendered> | null, "playlist": { "songs": 25, "canSave": true, "saved": { "url": "https://open.spotify.com/playlist/...", "savedAt": "...", "source": "recap" | "living" } | null, "coverUrl": "/api/digests/periods/monthly/2026-10/cover?v=..." | null } | null }`. `playlist` describes the period's songs as a Spotify playlist (the `songs` section rule); `null` before the history or before the period starts. `canSave` is false while the period is still going (the current year lives in Spotify as the This year so far living playlist instead) and when no song was listened to twice; `coverUrl` is null then too. `from`/`to` are what the period covers today. `previous` is null before the history starts, `next` once the next period has not started covering (the week and month still going count as covering from their second day). `available: false` means `generate` would refuse this period. An invalid key is `404`.

#### `GET /api/digests/:id/card`

The recap's share card as a PNG download (`Content-Disposition: attachment; filename="encore-october-2026.png"`). Param `format`: `wide` (1200 x 630, default), `square` (1080 x 1080, filename ends `-square`) or `story` (1080 x 1920 for a phone story, filename ends `-story`; it adds the top 5 artists and top 5 songs in two columns under the headline, as many rows as fit). The encore mark, the period, the headline and two or three figures (hours, the change against the compared period, songs) on ink, beside or above a dithered field drawn from the period's art. A headline with characters the bundled fonts cannot draw is replaced by "<hours> of music". Drawn on request; the art comes from Spotify's image CDN, no Web API call.

#### `GET /api/digests/periods/:kind/:key/cover`

The cover JPEG the period's playlist gets in Spotify: the period's name ("October 2026") over the album art of its songs, in the dithered `field` style. Drawn on first request from Spotify's image CDN (no Web API call) and kept in memory. Cached for good at the versioned `coverUrl`. `404` when the period has no songs, `409 period_unavailable` while it is still going.

#### `POST /api/digests/periods/:kind/:key/playlist`

Saves the period's songs as a private playlist in the owner's account, only on the owner's tap: named after the period ("October 2026"), described "The songs that defined October 2026, from your encore recap.", with the cover above. The first save makes the playlist (3 calls: create, items, cover); saving again updates the same playlist in place (2 calls, the cover only when it changed), or makes a new one when it was deleted in Spotify. The Library never counts these playlists or plans changes to them (they are app-owned). `{ "playlistId", "playlistUrl", "tracks": 25, "cover": { "status": "uploaded" | "unchanged" | "missing_scope" | "failed" } }`. `409 period_unavailable` (still going), `409 playlist_empty` (no song listened to twice), `409 spotify_not_connected`, `409 missing_scope`.

#### `GET /api/digests/latest/:kind`

`{ "kind": "weekly", "key": "2026-11-12" }`: the newest period that has ended (the current year for `yearly`).

#### `POST /api/digests/generate`

`{ "kind": "weekly" | "monthly" | "yearly", "key"?: "2026-10" }`. Without `key`, the newest period that has ended (the current year for `yearly`). Returns the recap (same shape as `GET /api/digests/:id` without `rendered`, plus `created`). A stored recap is returned as is (`created: false`, no Claude call), except that one without Claude's lines gets them when Claude is available, and the current year is brought up to yesterday. With `Accept: text/event-stream` it runs as a run (see Runs) keyed `/api/digests/generate`; send that only when Claude is available, since a stream requires it. `409 period_unavailable` for a period that has not ended or that the history does not reach.

### Spend

#### `GET /api/llm/spend`

Params `month` (`YYYY-MM`, default current local month), `limit` (1-500, default 50).

```json
{
  "month": "2026-11",
  "byFeature": [{ "feature": "picks", "calls": 6, "usd": 0.6399, "inputTokens": 21000, "outputTokens": 9000, "cacheReadTokens": 160000, "cacheWriteTokens": 30000, "webSearches": 12 }],
  "recent": [{ "id": 12, "ts": "...", "feature": "picks", "ref": "week:2026-11-09", "requestedModel": "claude-opus-5-6", "model": "claude-opus-5-6",
               "inputTokens": 3000, "outputTokens": 1500, "cacheReadTokens": 30000, "cacheWriteTokens": 0, "webSearches": 3,
               "usd": 0.072, "stopReason": "tool_calls", "durationMs": 21000 }],
  "budget": { "month": "2026-11", "spentUsd": 1.18, "capUsd": 100, "remainingUsd": 98.82, "exhausted": false },
  "provider": "anthropic",
  "model": "claude-opus-5-6",
  "price": { "source": "known", "perMTok": { "input": 4, "output": 20, "cacheRead": 0.2, "cacheWrite": 5 } },
  "pricesPerMTok": { "claude-opus-5-6": { "input": 4, "output": 20, "cacheRead": 0.2, "cacheWrite": 5 } },
  "webSearchPerRequest": 0.01,
  "defaultModels": { "anthropic": "claude-opus-5-6", "openai": "gpt-6.2-sol", "google": "gemini-4-carbon", "openai-compatible": null },
  "knownModels": { "anthropic": ["claude-opus-5-6", "..."], "openai": ["gpt-6.2-sol", "..."], "google": ["gemini-4-carbon", "..."], "openai-compatible": [] }
}
```

`defaultModels`: the model each provider uses when `aiModel` is unset (`null`: an OpenAI-compatible server needs one). `knownModels`: the model ids with a known price, by provider; any other model needs `aiInputPrice` and `aiOutputPrice` to be priced. `model` in `recent` is the model the provider reported; it can carry a dated suffix. `stopReason`: `end`, `tool_calls`, `max_tokens`, `refusal`, `pause` or `other`, or `aborted` or `error` for a call that was cancelled or failed after the provider billed it (rows from before the provider change hold Anthropic's names, such as `end_turn`). `price`: what the current model is charged at, `null` with no model or with an unpriced OpenAI-compatible model on a server that is not local (its calls fail with `409 llm_price_required`); `source` is `known` (built-in table or `LLM_PRICES`), `owner` (`aiInputPrice` and `aiOutputPrice`), `local` (an OpenAI-compatible model with no price whose base URL is loopback, a private network address (10/8, 172.16/12, 192.168/16) a `.local` name or a name with no dot, such as a Docker Compose service: free, tokens still recorded) or `highest` (an unknown model of a hosted provider, charged at that provider's highest known rate). `pricesPerMTok` lists the current provider's known models. `webSearchPerRequest` is the current provider's rate.

### Chat integrations

Not HTTP: plain functions in `src/assistant/api.ts` for a chat bot running in the same process (the Discord commands use them). They take `services.assistant` (the `FeatureContext` the routes use) and throw the same typed errors.

| Function | Returns |
| --- | --- |
| `createSetFromText(ctx, text)` | `{ id, title, description, tracks, newTracks, lines: ["1. Woods - Mac Miller: reason"], reply }` |
| `currentPicks(ctx, { generate? })` | Same body as `GET /api/picks` without `playlist`; generates this week's picks first when `generate` is set and none exist |
| `updatePickState(ctx, pickId, state)` | Pick (blocks applied as for `PATCH /api/picks/:id`) |
| `savePick(ctx, pickId)` | Pick, after state `saved` and `PUT /me/library` for its URI |
| `setForChat(ctx, setId)` | Set (as `GET /api/sets/:id`) plus `dashboardUrl` |
| `saveSetToSpotify(ctx, setId)` | Same body as `POST /api/sets/:id/playlist` |
| `playSetNow(ctx, dj, setId)` | DJ session (as `POST /api/sets/:id/play`) |
| `askText(ctx, question, threadId?)` | `{ threadId, text }` |
| `latestDigest(db, kind?)` | Same body as `GET /api/digests/:id`, or `null` |

