import { useState, type ReactNode } from "react";
import type { RecapAlbum, RecapMilestone, RecapPage, RecapRecord, RecapSection, RecapShare } from "../../api/types";
import { albumPath, artistPath, songPath } from "../../app/paths";
import { DitherBars } from "../../charts/Dither";
import { ArtChip, FactRow, InlineChange, InlineColumns, InlinePair, InlineShare } from "../../charts/Inline";
import { fmtDayShort, fmtHour, fmtHours, fmtInt, fmtMonthLong, fmtMonthShort, hoursParts, WEEKDAYS } from "../../lib/format";
import { styleLabel, tagLabel } from "../../lib/tags";
import { AppLink } from "../../ui/AppLink";
import { BestTile } from "../../ui/BestTile";
import { Button } from "../../ui/Button";
import { cx } from "../../ui/cx";
import { Section } from "../../ui/Page";
import { RowList, TrackRow } from "../../ui/Rows";

type Of<K extends RecapSection["id"]> = Extract<RecapSection, { id: K }>;

const hours = (h: number) => {
  const p = hoursParts(h);
  return `${p.value} ${p.unit}`;
};
const shortHours = (h: number) => (h <= 0 ? "none" : fmtHours(h));
const pct = (share: number) => `${Math.round(share * 100)}%`;
const plural = (n: number, one: string, many: string) => `${fmtInt(n)} ${n === 1 ? one : many}`;
const weekday = (day: string) => WEEKDAYS[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7]!;
const dayLong = (day: string) => `${weekday(day)} ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`))}`;
const gap = (days: number) => (days >= 60 ? `${Math.round(days / 30.4)} months` : plural(days, "day", "days"));

/** A short list that shows its first few and opens the rest on a tap. */
function useMore<T>(items: T[], first: number) {
  const [all, setAll] = useState(false);
  const toggle =
    items.length > first ? (
      <Button variant="ghost" size="sm" className="-ml-2.5 self-start" onClick={() => setAll((v) => !v)}>
        {all ? "Show fewer" : `Show all ${fmtInt(items.length)}`}
      </Button>
    ) : null;
  return { shown: all ? items : items.slice(0, first), toggle };
}

function Take({ text }: { text: string | null }) {
  return text ? <p className="max-w-(--measure) text-body text-pretty text-primary">{text}</p> : null;
}

/** A line of figures and the small charts that draw them. */
function Line({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx("flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-primary", className)}>{children}</p>;
}

function ArtistLink({ name, imageUrl }: { name: string; imageUrl: string | null }) {
  return (
    <AppLink to={artistPath(name)} className="inline-flex min-h-7 min-w-0 items-center rounded-xs hover:underline hover:underline-offset-2" title={name}>
      <ArtChip src={imageUrl} kind="artist">
        {name}
      </ArtChip>
    </AppLink>
  );
}

function SongLink({ song }: { song: { songKey: string; name: string; artist: string; albumArtUrl: string | null } }) {
  return (
    <AppLink to={songPath(song.songKey)} className="inline-flex min-h-7 min-w-0 items-center rounded-xs hover:underline hover:underline-offset-2" title={`${song.name}, ${song.artist}`}>
      <ArtChip src={song.albumArtUrl} kind="song">
        {song.name} <span className="text-secondary">{song.artist}</span>
      </ArtChip>
    </AppLink>
  );
}

function SubHeading({ children }: { children: ReactNode }) {
  return <h3 className="text-body-sm font-medium text-secondary">{children}</h3>;
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** "59,940 minutes, or 42 days": the hours said the long way, the way they add up. */
function minutesAndDays(h: number): string {
  const minutes = `${fmtInt(Math.round(h * 60))} minutes`;
  return h >= 24 ? `${minutes}, or ${plural(Math.round(h / 24), "day", "days")}` : minutes;
}

/** Each day of a week or month, each week of a year. */
function PeriodBars({ daily, page }: { daily: number[]; page: RecapPage }) {
  const step = page.kind === "yearly" ? 7 : 1;
  const rows = Array.from({ length: Math.ceil(daily.length / step) }, (_, i) => {
    const day = addDays(page.span.from, i * step);
    const hours = daily.slice(i * step, (i + 1) * step).reduce((a, b) => a + b, 0);
    return { day, hours, tip: step === 7 ? `Week from ${fmtDayShort(day)}` : dayLong(day) };
  });
  const xFormat = (day: string) => (page.kind === "weekly" ? weekday(day).slice(0, 3) : page.kind === "yearly" ? fmtMonthShort(day.slice(0, 7)) : String(Number(day.slice(8))));
  return (
    <DitherBars
      label={`Listening each ${step === 7 ? "week" : "day"}, ${fmtDayShort(page.span.from)} to ${fmtDayShort(page.span.to)}`}
      rows={rows}
      xKey="day"
      valueKey="hours"
      valueLabel="Hours"
      xFormat={xFormat}
      tipLabel="tip"
      format={fmtHours}
      height={160}
    />
  );
}

function Listening({ s, page }: { s: Of<"listening">; page: RecapPage }) {
  const figure = hoursParts(s.hours);
  return (
    <Section title="Listening">
      <Take text={s.take} />
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="flex items-baseline gap-1.5">
          <span className="font-display text-figure text-primary tabular">{figure.value}</span>
          <span className="text-secondary">{figure.unit}</span>
        </span>
        {s.hours >= 1 && <span className="text-secondary tabular">{minutesAndDays(s.hours)}</span>}
      </p>
      {page.compare && s.before !== null && (
        <Line>
          <InlinePair now={s.hours} before={s.before} label={`${hours(s.hours)}, against ${hours(s.before)} in ${page.compare.label}`} />
          <InlineChange now={s.hours} before={s.before} />
          <span className="min-w-0 text-secondary">
            against {shortHours(s.before)} in {page.compare.label}
          </span>
        </Line>
      )}
      <p className="text-secondary">
        {plural(s.listens, "listen", "listens")}, {plural(s.artists, "artist", "artists")}, {plural(s.songs, "song", "songs")}
      </p>
      {s.daily && s.daily.length > 1 && <PeriodBars daily={s.daily} page={page} />}
    </Section>
  );
}

const rankChange = (change: number | null, before: { rank: number } | null) => {
  if (change === null) return before ? "" : "new";
  if (change === 0) return "same place";
  return `${change > 0 ? "↑" : "↓"} ${fmtInt(Math.abs(change))}`;
};

/**
 * One share of tagged listening: the name, its track, the figure. Every share list on a recap uses the same three
 * columns, so the tracks start at one x down the side column. `before` draws the tick and "from" figure; `scale`
 * stretches the track so the largest share fills it (Styles, where every share is small).
 */
function ShareRow({ name, share, before, compare, scale = 1 }: { name: string; share: number; before?: number; compare?: string; scale?: number }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_4rem_7rem] items-center gap-x-3">
      <span className="line-clamp-1 [overflow-wrap:anywhere]">{name}</span>
      <InlineShare
        share={share / scale}
        before={before === undefined ? undefined : before / scale}
        label={`${name}: ${pct(share)} of tagged listening${before === undefined ? "" : `, from ${pct(before)} in ${compare}`}`}
      />
      <span className="text-right whitespace-nowrap text-secondary tabular">
        {pct(share)}
        {before !== undefined && <span className="text-tertiary"> from {pct(before)}</span>}
      </span>
    </li>
  );
}

function YearShares({ title, rows, before }: { title: string; rows: Of<"years">["genres"]; before: number }) {
  if (rows.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <SubHeading>{title}</SubHeading>
      <ul className="flex flex-col gap-1.5">
        {rows.map((r) => (
          <ShareRow key={r.value} name={tagLabel(r.value)} share={r.b} before={r.a} compare={String(before)} />
        ))}
      </ul>
    </div>
  );
}

/** A year against the year before. Hours stay with Listening; while the year runs, so do the totals, which Listening compares over the same days. */
function Years({ s, page }: { s: Of<"years">; page: RecapPage }) {
  const figures: [string, number, number, (n: number) => string][] = [
    ["Plays", s.a.plays, s.b.plays, fmtInt],
    ["New artists", s.a.newArtists, s.b.newArtists, fmtInt],
    ["New songs", s.a.newSongs, s.b.newSongs, fmtInt],
  ];
  return (
    <Section title={`Against ${s.a.year}`}>
      <Take text={s.take} />
      {!page.inProgress && (
        <ul className="flex flex-col">
          {figures.map(([label, a, b, fmt]) => (
            <li key={label} className="grid min-h-(--row-h-compact) grid-cols-[minmax(0,1fr)_3rem_4.5rem_4rem] items-center gap-x-3 py-1 sm:grid-cols-[10rem_3rem_4.5rem_minmax(0,1fr)]">
              <span className="text-secondary">{label}</span>
              <InlinePair now={b} before={a} label={`${label}: ${fmt(b)} in ${s.b.year}, against ${fmt(a)} in ${s.a.year}`} />
              <span className="text-right text-primary tabular">{fmt(b)}</span>
              <span className="text-secondary tabular">
                <InlineChange now={b} before={a} /> <span className="hidden sm:inline">from {fmt(a)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-2">
        <SubHeading>Top artists, with their place in {s.a.year}</SubHeading>
        <ol className="flex flex-col">
          {s.artists.map((a) => (
            <li key={a.artist} className="grid min-h-(--row-h-compact) grid-cols-[1.25rem_minmax(0,1fr)_auto_3.5rem] items-center gap-x-3 py-1">
              <span className="text-right text-caption text-tertiary tabular">{a.b?.rank}</span>
              <ArtistLink name={a.artist} imageUrl={a.imageUrl} />
              <span className="text-secondary tabular whitespace-nowrap">{rankChange(a.change, a.a)}</span>
              <span className="text-right text-secondary tabular">{a.b ? shortHours(a.b.hours) : ""}</span>
            </li>
          ))}
        </ol>
      </div>
      {(s.genres.length > 0 || s.moods.length > 0) && (
        <div className="grid gap-6 md:grid-cols-2">
          <YearShares title="Genres" rows={s.genres} before={s.a.year} />
          <YearShares title="Moods" rows={s.moods} before={s.a.year} />
        </div>
      )}
    </Section>
  );
}

function Months({ s }: { s: Of<"months"> }) {
  const max = Math.max(...s.months.map((m) => m.hours)) || 1;
  return (
    <Section title="Month by month" description="Most played artist and song">
      <Take text={s.take} />
      <ol className="flex flex-col">
        {s.months.map((m) => (
          <li key={m.month} className="grid min-h-(--row-h) grid-cols-[2.5rem_4rem_3.5rem_minmax(0,1fr)] items-center gap-x-3 py-1">
            <span className="text-secondary">{fmtMonthShort(m.month)}</span>
            <InlineShare share={m.hours / max} label={`${hours(m.hours)} in ${fmtMonthShort(m.month)}`} />
            <span className="text-right text-secondary tabular">{shortHours(m.hours)}</span>
            <span className="flex min-w-0 flex-col">
              {m.artist && <ArtistLink name={m.artist} imageUrl={m.imageUrl} />}
              {m.song && (
                <span className="truncate pl-6.5 text-body-sm text-secondary" title={`${m.song.name}, ${m.song.artist}`}>
                  {m.song.name}
                  {m.song.artist !== m.artist && <span className="text-tertiary">, {m.song.artist}</span>}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
    </Section>
  );
}

function Mover({ m }: { m: { artist: string; imageUrl: string | null; hours: number; before: number } }) {
  return (
    <li className="grid min-h-(--row-h-compact) grid-cols-[minmax(0,1fr)_3rem_7.5rem] items-center gap-x-3">
      <ArtistLink name={m.artist} imageUrl={m.imageUrl} />
      <InlinePair now={m.hours} before={m.before} label={`${m.artist}: ${hours(m.hours)}, from ${hours(m.before)}`} />
      <span className="text-right whitespace-nowrap text-secondary tabular">
        <span className="text-primary">{shortHours(m.hours)}</span> from {shortHours(m.before)}
      </span>
    </li>
  );
}

/** In a year with a year before, Against already ranks the top artists, so only who rose and fell is added. */
function Artists({ s, page }: { s: Of<"artists">; page: RecapPage }) {
  const ranked = page.sections.some((x) => x.id === "years");
  if (ranked && s.up.length === 0 && s.down.length === 0) return null;
  return (
    <Section title={ranked ? "Rising and falling" : "Artists"}>
      <Take text={s.take} />
      {!ranked && <ol className="flex flex-col">
        {s.top.map((a, i) => (
          <li key={a.artist} className="grid min-h-(--row-h-compact) grid-cols-[1.25rem_minmax(0,1fr)_auto_3.5rem] items-center gap-x-3 py-1">
            <span className="text-right text-caption text-tertiary tabular">{i + 1}</span>
            <ArtistLink name={a.artist} imageUrl={a.imageUrl} />
            <InlineShare share={a.share / (s.top[0]!.share || 1)} label={`${pct(a.share)} of your listening`} />
            <span className="text-right text-secondary tabular">{shortHours(a.hours)}</span>
          </li>
        ))}
      </ol>}
      {(s.up.length > 0 || s.down.length > 0) && page.compare && (
        <div className="grid gap-4 md:grid-cols-2">
          {s.up.length > 0 && (
            <div className="flex min-w-0 flex-col gap-2">
              <SubHeading>More than {page.compare.label}</SubHeading>
              <ul className="flex flex-col">
                {s.up.map((m) => (
                  <Mover key={m.artist} m={m} />
                ))}
              </ul>
            </div>
          )}
          {s.down.length > 0 && (
            <div className="flex min-w-0 flex-col gap-2">
              <SubHeading>Less than {page.compare.label}</SubHeading>
              <ul className="flex flex-col">
                {s.down.map((m) => (
                  <Mover key={m.artist} m={m} />
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

const SONGS_SHOWN = 10;

export function Songs({ s, title, actions }: { s: Of<"songs">; title: string; actions?: ReactNode }) {
  const { shown, toggle } = useMore(s.songs, SONGS_SHOWN);
  return (
    <Section title={title} actions={actions}>
      <Take text={s.take} />
      <RowList label={title}>
        {shown.map((t, i) => (
          <TrackRow
            key={t.songKey}
            rank={i + 1}
            song={{ songKey: t.songKey, uri: t.uri ?? "", name: t.name, artist: t.artist, album: null, albumArtUrl: t.albumArtUrl, hours: t.hours, plays: t.listens, listens: t.listens, skips: 0, skipRate: null, earlySkips: 0, firstPlayed: null, lastPlayed: null }}
            wideValue="sm"
            value={
              <>
                {fmtInt(t.listens)}
                <span className="max-sm:hidden"> {t.listens === 1 ? "listen" : "listens"}</span>
              </>
            }
          />
        ))}
      </RowList>
      {toggle}
    </Section>
  );
}

function ShareRows({ title, rows, compare }: { title: string; rows: RecapShare[]; compare: string }) {
  if (rows.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <SubHeading>{title}</SubHeading>
      <ul className="flex flex-col gap-1.5">
        {rows.map((r) => (
          <ShareRow key={r.value} name={tagLabel(r.value)} share={r.share} before={r.before ?? 0} compare={compare} />
        ))}
      </ul>
    </div>
  );
}

function Taste({ s, page }: { s: Of<"taste">; page: RecapPage }) {
  const compare = page.compare?.label ?? "before";
  return (
    <Section title="Genres and moods">
      <Take text={s.take} />
      <ShareRows title="Genres" rows={s.genres} compare={compare} />
      <ShareRows title="Moods" rows={s.moods} compare={compare} />
    </Section>
  );
}

function Finds({ s, page }: { s: Of<"finds">; page: RecapPage }) {
  const legacy = page.legacyText !== null;
  const lead = (count: number, ofNew: number, one: string, many: string) =>
    legacy ? `${plural(count, `new ${one}`, `new ${many}`)}` : `${fmtInt(count)} of ${plural(ofNew, `new ${one}`, `new ${many}`)} came back on another day`;
  return (
    <Section title="New to you">
      <Take text={s.take} />
      {s.newShare !== null && s.newShare !== undefined && (
        <FactRow label="Time on new songs" figure={pct(s.newShare)} mark={<InlineShare share={s.newShare} label={`${pct(s.newShare)} of the time on songs new to you`} />} />
      )}
      {s.songs.count > 0 && (
        <div className="flex flex-col gap-2">
          <Line>
            <span className="min-w-0 flex-1 text-secondary">{lead(s.songs.count, s.songs.ofNew, "song", "songs")}</span>
          </Line>
          <ul className="flex flex-col gap-1.5">
            {s.songs.top.map((t) => (
              <li key={t.songKey} className="flex min-w-0 items-center justify-between gap-2">
                <SongLink song={t} />
                <span className="shrink-0 text-secondary tabular">{plural(t.listens, "listen", "listens")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {s.artists.count > 0 && (
        <div className="flex flex-col gap-2">
          <Line>
            <span className="min-w-0 flex-1 text-secondary">{lead(s.artists.count, s.artists.ofNew, "artist", "artists")}</span>
          </Line>
          <ul className="flex flex-col gap-1.5">
            {s.artists.top.map((a) => (
              <li key={a.artist} className="flex min-w-0">
                <ArtistLink name={a.artist} imageUrl={a.imageUrl} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}

const COMEBACKS_SHOWN = 5;

function Comebacks({ s }: { s: Of<"comebacks"> }) {
  const { shown, toggle } = useMore(s.items, COMEBACKS_SHOWN);
  return (
    <Section title="Back again">
      <Take text={s.take} />
      <ul className="flex flex-col gap-1.5">
        {shown.map((c) => (
          <li key={`${c.artist}:${c.returned}`} className="flex min-w-0 items-center justify-between gap-3">
            <ArtistLink name={c.artist} imageUrl={c.imageUrl} />
            <span className="shrink-0 text-secondary" title={`Last played ${fmtDayShort(c.lastBefore)}, back ${fmtDayShort(c.returned)}`}>
              after {gap(c.gapDays)}
            </span>
          </li>
        ))}
      </ul>
      {toggle}
    </Section>
  );
}

function RecordItem({ r }: { r: RecapRecord }) {
  switch (r.record) {
    case "day":
      return <FactRow label="Biggest day yet" figure={shortHours(r.hours)}><span className="text-secondary">{dayLong(r.day)}</span></FactRow>;
    case "session":
      return <FactRow label="Longest session yet" figure={shortHours(r.minutes / 60)}><span className="text-secondary">{dayLong(r.day)}</span></FactRow>;
    case "week":
      return <FactRow label="Biggest week yet" figure={shortHours(r.hours)}><span className="text-secondary">from {fmtDayShort(r.week)}</span></FactRow>;
    case "month":
      return <FactRow label="Biggest month yet" figure={shortHours(r.hours)}><span className="text-secondary">{fmtMonthLong(r.month)}</span></FactRow>;
    case "songDay":
      return (
        <FactRow label="One song, most in a day" figure={plural(r.listens, "listen", "listens")}>
          <span className="flex flex-col items-start gap-0.5">
            <SongLink song={r.song} />
            <span className="text-secondary">{dayLong(r.day)}</span>
          </span>
        </FactRow>
      );
  }
}

function MilestoneItem({ m }: { m: RecapMilestone }) {
  const when = <span className="shrink-0 text-secondary">{fmtDayShort(m.day)}</span>;
  if (m.kind === "total")
    return (
      <li className="flex items-center justify-between gap-3">
        <span>All your music passed {plural(m.threshold, "hour", "hours")}</span>
        {when}
      </li>
    );
  return (
    <li className="flex min-w-0 flex-col gap-0.5">
      {m.kind === "song" ? <SongLink song={m.song} /> : <ArtistLink name={m.artist} imageUrl={m.imageUrl} />}
      <span className="flex justify-between gap-3 text-secondary">
        <span>passed {m.kind === "song" ? plural(m.threshold, "listen", "listens") : plural(m.threshold, "hour", "hours")}</span>
        {when}
      </span>
    </li>
  );
}

const MILESTONES_SHOWN = 5;

function Records({ s }: { s: Of<"records"> }) {
  const { shown, toggle } = useMore(s.milestones, MILESTONES_SHOWN);
  return (
    <Section title="Records">
      <Take text={s.take} />
      {s.records.map((r) => (
        <RecordItem key={r.record} r={r} />
      ))}
      {s.milestones.length > 0 && (
        <div className="flex flex-col gap-2">
          <SubHeading>Milestones</SubHeading>
          <ul className="flex flex-col gap-2.5">
            {shown.map((m, i) => (
              <MilestoneItem key={i} m={m} />
            ))}
          </ul>
          {toggle}
        </div>
      )}
    </Section>
  );
}

const DAY_BARS: Record<RecapPage["kind"], number> = { weekly: 7, monthly: 31, yearly: 53 };
/** A run of days worth a line: shorter ones happen in almost every period. */
const STREAK_SHOWN_FROM = 3;

function Rhythm({ s, page }: { s: Of<"rhythm">; page: RecapPage }) {
  const listening = page.sections.find((x): x is Of<"listening"> => x.id === "listening");
  const dayIndex = listening?.daily ? Math.round((Date.parse(`${s.day.day}T00:00:00Z`) - Date.parse(`${page.span.from}T00:00:00Z`)) / 86_400_000) : -1;
  const each = page.kind === "yearly" ? "week" : "day";
  return (
    <Section title="When">
      <Take text={s.take} />
      <FactRow
        label="Busiest day"
        figure={shortHours(s.day.hours)}
        mark={
          listening?.daily &&
          dayIndex >= 0 && (
            <InlineColumns values={listening.daily} mark={dayIndex} bars={DAY_BARS[page.kind]} label={`Listening each ${each}; the most ${page.kind === "yearly" ? "in the week of" : "on"} ${dayLong(s.day.day)}`} />
          )
        }
      >
        <span className="text-secondary">{dayLong(s.day.day)}</span>
      </FactRow>
      {s.hour && (
        <FactRow
          label="Busiest hour"
          figure={shortHours(s.hour.hours)}
          mark={s.byHour && <InlineColumns values={s.byHour} mark={s.hour.hour} bars={24} label={`Listening by hour of the day; the most from ${fmtHour(s.hour.hour)}`} />}
        >
          <span className="text-secondary">
            {fmtHour(s.hour.hour)} to {fmtHour((s.hour.hour + 1) % 24)}
          </span>
        </FactRow>
      )}
      {s.streak && s.streak.days >= STREAK_SHOWN_FROM && (
        <FactRow label="Longest run" figure={plural(s.streak.days, "day", "days")}>
          <span className="text-secondary">
            in a row, {fmtDayShort(s.streak.from)} to {fmtDayShort(s.streak.to)}
          </span>
        </FactRow>
      )}
    </Section>
  );
}


const NOUN: Record<RecapPage["kind"], string> = { weekly: "week", monthly: "month", yearly: "year" };

/** The period's most played artist, song and album, as Home leads its week. */
function Tops({ s, page }: { s: Of<"tops">; page: RecapPage }) {
  if (!s.artist && !s.song && !s.album) return null;
  const of = `of the ${NOUN[page.kind]}`;
  return (
    <Section title="Most played">
      <Take text={s.take} />
      <div className="grid gap-4 @min-[560px]/page:grid-cols-2 @min-[1000px]/page:grid-cols-3">
        {s.artist && (
          <BestTile to={artistPath(s.artist.artist)} label={`Artist ${of}`} name={s.artist.artist} detail={`${fmtHours(s.artist.hours)} · ${pct(s.artist.share)} of the ${NOUN[page.kind]}`} art={{ src: s.artist.imageUrl, kind: "artist" }} />
        )}
        {s.song && (
          <BestTile to={songPath(s.song.songKey)} label={`Song ${of}`} name={s.song.name} detail={`${s.song.artist} · ${plural(s.song.listens, "listen", "listens")}`} art={{ src: s.song.albumArtUrl, kind: "song" }} />
        )}
        {s.album && <BestTile to={albumPath(s.album.artist, s.album.album)} label={`Album ${of}`} name={s.album.album} detail={`${s.album.artist} · ${fmtHours(s.album.hours)}`} art={{ src: s.album.albumArtUrl, kind: "album" }} />}
      </div>
    </Section>
  );
}

function AlbumLink({ a }: { a: RecapAlbum }) {
  return (
    <AppLink to={albumPath(a.artist, a.album)} className="inline-flex min-h-7 min-w-0 items-center rounded-xs hover:underline hover:underline-offset-2" title={`${a.album}, ${a.artist}`}>
      <ArtChip src={a.albumArtUrl} kind="album">
        {a.album} <span className="text-secondary">{a.artist}</span>
      </ArtChip>
    </AppLink>
  );
}

function Albums({ s }: { s: Of<"albums"> }) {
  return (
    <Section title="Albums">
      <Take text={s.take} />
      <ol className="flex flex-col">
        {s.albums.map((a, i) => (
          <li key={`${a.artist}|${a.album}`} className="grid min-h-(--row-h-compact) grid-cols-[1.25rem_minmax(0,1fr)_auto_3.5rem] items-center gap-x-3 py-1">
            <span className="text-right text-caption text-tertiary tabular">{i + 1}</span>
            <AlbumLink a={a} />
            <span className="text-secondary tabular whitespace-nowrap">{plural(a.songs, "song", "songs")}</span>
            <span className="text-right text-secondary tabular">{shortHours(a.hours)}</span>
          </li>
        ))}
      </ol>
    </Section>
  );
}

function Styles({ s }: { s: Of<"styles"> }) {
  const top = s.top[0]?.share || 1;
  return (
    <Section title="Styles" description={`${plural(s.count, "style", "styles")} in all`}>
      <Take text={s.take} />
      <ul className="flex flex-col gap-1.5">
        {s.top.map((t) => (
          <ShareRow key={t.value} name={styleLabel(t.value)} share={t.share} scale={top} />
        ))}
      </ul>
    </Section>
  );
}

/** Below this place a rank is shown faint: the artist was there, not near the top. */
const RACE_NEAR = 10;

/** The year's top artists and their place in each month: who led when. */
function Race({ s }: { s: Of<"race"> }) {
  const cols = `minmax(5.5rem,9rem) repeat(${s.months.length}, minmax(1.25rem, 1fr))`;
  return (
    <Section title="Top artists, month by month" description="Their place among every artist that month">
      <Take text={s.take} />
      <div role="table" aria-label="Each top artist's place by month" className="flex flex-col gap-[2px]">
        <div role="row" className="grid gap-[2px] text-caption text-tertiary" style={{ gridTemplateColumns: cols }}>
          <span role="columnheader" />
          {s.months.map((m) => (
            <span role="columnheader" key={m} className="text-center" aria-label={fmtMonthLong(m)}>
              {fmtMonthShort(m).slice(0, 1)}
            </span>
          ))}
        </div>
        {s.artists.map((a) => (
          <div role="row" key={a.artist} className="grid min-h-8 items-center gap-[2px]" style={{ gridTemplateColumns: cols }}>
            <span role="rowheader" className="min-w-0 pr-2">
              <ArtistLink name={a.artist} imageUrl={a.imageUrl} />
            </span>
            {a.ranks.map((rank, i) => (
              <span
                role="cell"
                key={s.months[i]}
                aria-label={rank === null ? `No plays in ${fmtMonthLong(s.months[i]!)}` : `Number ${rank} in ${fmtMonthLong(s.months[i]!)}`}
                className={cx(
                  "flex h-7 items-center justify-center rounded-[2px] text-caption tabular",
                  rank === 1 ? "bg-accent font-medium text-on-accent" : rank !== null && rank <= RACE_NEAR ? "bg-chart-empty text-primary" : "bg-chart-empty text-tertiary",
                )}
              >
                {rank === null ? "" : rank > 99 ? "99+" : rank}
              </span>
            ))}
          </div>
        ))}
      </div>
    </Section>
  );
}

function Days({ s }: { s: Of<"days"> }) {
  return (
    <Section title="Days">
      <Take text={s.take} />
      {s.first && (
        <FactRow label="First song" figure={fmtDayShort(s.first.day)}>
          <SongLink song={s.first.song} />
        </FactRow>
      )}
      {s.discovery && (
        <FactRow label="Most new songs" figure={plural(s.discovery.songs, "song", "songs")}>
          <span className="text-secondary">{dayLong(s.discovery.day)}</span>
        </FactRow>
      )}
      {s.loop && (
        <FactRow label="One song on repeat" figure={plural(s.loop.listens, "listen", "listens")}>
          <span className="flex flex-col items-start gap-0.5">
            <SongLink song={s.loop.song} />
            <span className="text-secondary">{dayLong(s.loop.day)}</span>
          </span>
        </FactRow>
      )}
    </Section>
  );
}

const SONGS_TITLE: Record<RecapPage["kind"], (label: string) => string> = {
  weekly: () => "Songs of the week",
  monthly: (label) => `Songs of ${label.split(" ")[0]}`,
  yearly: (label) => `Songs of ${label}`,
};

/** Sections that answer how much and what: they read down the main column. The rest are side lists. */
const MAIN: RecapSection["id"][] = ["listening", "tops", "years", "months", "race", "artists", "albums", "songs"];

function SectionView({ s, page, songsActions }: { s: RecapSection; page: RecapPage; songsActions?: ReactNode }) {
  switch (s.id) {
    case "listening":
      return <Listening s={s} page={page} />;
    case "years":
      return <Years s={s} page={page} />;
    case "months":
      return <Months s={s} />;
    case "artists":
      return <Artists s={s} page={page} />;
    case "songs":
      return <Songs s={s} title={SONGS_TITLE[page.kind](page.label)} actions={songsActions} />;
    case "taste":
      return <Taste s={s} page={page} />;
    case "finds":
      return <Finds s={s} page={page} />;
    case "comebacks":
      return <Comebacks s={s} />;
    case "records":
      return <Records s={s} />;
    case "rhythm":
      return <Rhythm s={s} page={page} />;
    case "tops":
      return <Tops s={s} page={page} />;
    case "albums":
      return <Albums s={s} />;
    case "styles":
      return <Styles s={s} />;
    case "race":
      return <Race s={s} />;
    case "days":
      return <Days s={s} />;
  }
}

/**
 * The recap's sections: how much and what down the main column, held to the reading measure; discoveries, comebacks,
 * records, when and genres in the side column. On a phone the side follows the main.
 */
export function RecapSections({ page, songsActions }: { page: RecapPage; songsActions?: ReactNode }) {
  const main = page.sections.filter((s) => MAIN.includes(s.id));
  const side = page.sections.filter((s) => !MAIN.includes(s.id));
  return (
    <div className="grid gap-10 md:gap-12 @min-[700px]/page:grid-cols-[minmax(0,1fr)_minmax(0,320px)] @min-[700px]/page:gap-16">
      <div className="flex min-w-0 max-w-(--measure) flex-col gap-10 md:gap-12">
        {main.map((s) => (
          <SectionView key={s.id} s={s} page={page} songsActions={songsActions} />
        ))}
      </div>
      {side.length > 0 && (
        <div className="flex min-w-0 flex-col gap-10 md:gap-12">
          {side.map((s) => (
            <SectionView key={s.id} s={s} page={page} />
          ))}
        </div>
      )}
    </div>
  );
}
