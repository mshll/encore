import type { Answer } from "../answers/answer";
import { answerCardInput, publicVisual, type AnswerCardInput, type PublicVisual } from "../answers/card";
import type { CardInput } from "../covers/card";
import { recapCardInput } from "../digest/card";
import type { RecapMilestone, RecapPage, RecapRecord, RecapSection } from "../digest/page";
import type { RecapKind } from "../digest/periods";

/**
 * What a public link shows, frozen when the link is made. Built field by field from the recap page, so nothing the
 * page does not list here can reach a stranger: no ids, no song keys, no model, no Claude spend, no settings, no
 * owner name, account, devices, countries or IP data. Changing or deleting plays later does not change it.
 */
export type RecapSnapshot = {
  version: 1;
  kind: "recap";
  recap: {
    kind: RecapKind;
    label: string;
    from: string;
    to: string;
    inProgress: boolean;
    headline: string;
    compare: { label: string } | null;
    note: string | null;
    quiet: boolean;
    sections: SnapshotSection[];
  };
  card: Omit<CardInput, "fetchFn"> & { fallbackHeadline: string };
};

type Song = { uri: string | null; name: string; artist: string; albumArtUrl: string | null; listens: number };
type NamedSong = { uri: string | null; name: string; artist: string; albumArtUrl: string | null };
type YearSide = { year: number; hours: number; plays: number; artists: number; newArtists: number; newSongs: number };
type SnapshotRecord =
  | { record: "day"; day: string; hours: number }
  | { record: "session"; day: string; minutes: number; hours: number }
  | { record: "songDay"; day: string; listens: number; song: NamedSong }
  | { record: "week"; week: string; hours: number }
  | { record: "month"; month: string; hours: number };
type SnapshotMilestone =
  | { kind: "song"; threshold: number; day: string; song: NamedSong }
  | { kind: "artist"; threshold: number; day: string; artist: string; imageUrl: string | null }
  | { kind: "total"; threshold: number; day: string };
type Artist = { artist: string; imageUrl: string | null; hours: number; before: number | null };

export type SnapshotSection =
  | { id: "listening"; take: string | null; hours: number; before: number | null; listens: number; artists: number; songs: number; daily: number[] | null }
  | { id: "months"; take: string | null; months: { month: string; hours: number; artist: string | null; imageUrl: string | null }[] }
  | { id: "artists"; take: string | null; top: (Artist & { share: number })[]; up: Artist[]; down: Artist[] }
  | { id: "songs"; take: string | null; songs: Song[] }
  | { id: "taste"; take: string | null; genres: { value: string; share: number; before: number | null }[]; moods: { value: string; share: number; before: number | null }[] }
  | { id: "finds"; take: string | null; newShare?: number | null; songs: { count: number; ofNew: number; top: Song[] }; artists: { count: number; ofNew: number; top: { artist: string; imageUrl: string | null }[] } }
  | { id: "comebacks"; take: string | null; items: { artist: string; imageUrl: string | null; lastBefore: string; returned: string; gapDays: number }[] }
  | { id: "records"; take: string | null; records: SnapshotRecord[]; milestones: SnapshotMilestone[] }
  | {
      id: "years";
      take: string | null;
      a: YearSide;
      b: YearSide;
      artists: { artist: string; imageUrl: string | null; a: { rank: number } | null; b: { rank: number } | null; change: number | null }[];
      genres: { value: string; a: number; b: number }[];
      moods: { value: string; a: number; b: number }[];
    }
  | { id: "rhythm"; take: string | null; day: { day: string; hours: number }; hour: { hour: number; hours: number } | null; byHour: number[] | null; streak?: { days: number; from: string; to: string } | null }
  | { id: "tops"; take: string | null; artist: { artist: string; imageUrl: string | null; hours: number } | null; song: (NamedSong & { listens: number }) | null; album: Album | null }
  | { id: "albums"; take: string | null; albums: Album[] }
  | { id: "styles"; take: string | null; count: number; top: { value: string; share: number }[] }
  | { id: "race"; take: string | null; months: string[]; artists: { artist: string; imageUrl: string | null; ranks: (number | null)[] }[] }
  | { id: "days"; take: string | null; first: { day: string; song: NamedSong } | null; discovery: { day: string; songs: number } | null; loop: { day: string; listens: number; song: NamedSong } | null };
type Album = { album: string; artist: string; albumArtUrl: string | null; hours: number; songs: number };

const song = (s: { uri: string | null; name: string; artist: string; albumArtUrl: string | null; listens: number }): Song => ({
  uri: s.uri,
  name: s.name,
  artist: s.artist,
  albumArtUrl: s.albumArtUrl,
  listens: s.listens,
});
const artist = (a: { artist: string; imageUrl: string | null; hours: number; before: number | null }): Artist => ({ artist: a.artist, imageUrl: a.imageUrl, hours: a.hours, before: a.before });
const share = (s: { value: string; share: number; before: number | null }) => ({ value: s.value, share: s.share, before: s.before });
const named = (s: { uri: string | null; name: string; artist: string; albumArtUrl: string | null }): NamedSong => ({ uri: s.uri, name: s.name, artist: s.artist, albumArtUrl: s.albumArtUrl });
const side = (y: YearSide): YearSide => ({ year: y.year, hours: y.hours, plays: y.plays, artists: y.artists, newArtists: y.newArtists, newSongs: y.newSongs });
const tagPair = (t: { value: string; a: number; b: number }) => ({ value: t.value, a: t.a, b: t.b });

function record(r: RecapRecord): SnapshotRecord {
  switch (r.record) {
    case "day":
      return { record: r.record, day: r.day, hours: r.hours };
    case "session":
      return { record: r.record, day: r.day, minutes: r.minutes, hours: r.hours };
    case "songDay":
      return { record: r.record, day: r.day, listens: r.listens, song: named(r.song) };
    case "week":
      return { record: r.record, week: r.week, hours: r.hours };
    case "month":
      return { record: r.record, month: r.month, hours: r.hours };
  }
}

function milestone(m: RecapMilestone): SnapshotMilestone {
  switch (m.kind) {
    case "song":
      return { kind: m.kind, threshold: m.threshold, day: m.day, song: named(m.song) };
    case "artist":
      return { kind: m.kind, threshold: m.threshold, day: m.day, artist: m.artist, imageUrl: m.imageUrl };
    case "total":
      return { kind: m.kind, threshold: m.threshold, day: m.day };
  }
}

const album = (a: Album): Album => ({ album: a.album, artist: a.artist, albumArtUrl: a.albumArtUrl, hours: a.hours, songs: a.songs });

function section(s: RecapSection): SnapshotSection {
  switch (s.id) {
    case "tops":
      return {
        id: s.id,
        take: s.take,
        artist: s.artist ? { artist: s.artist.artist, imageUrl: s.artist.imageUrl, hours: s.artist.hours } : null,
        song: s.song ? { ...named(s.song), listens: s.song.listens } : null,
        album: s.album ? album(s.album) : null,
      };
    case "albums":
      return { id: s.id, take: s.take, albums: s.albums.map(album) };
    case "styles":
      return { id: s.id, take: s.take, count: s.count, top: s.top.map((t) => ({ value: t.value, share: t.share })) };
    case "race":
      return { id: s.id, take: s.take, months: s.months, artists: s.artists.map((a) => ({ artist: a.artist, imageUrl: a.imageUrl, ranks: a.ranks })) };
    case "days":
      return {
        id: s.id,
        take: s.take,
        first: s.first ? { day: s.first.day, song: named(s.first.song) } : null,
        discovery: s.discovery ? { day: s.discovery.day, songs: s.discovery.songs } : null,
        loop: s.loop ? { day: s.loop.day, listens: s.loop.listens, song: named(s.loop.song) } : null,
      };
    case "listening":
      return { id: s.id, take: s.take, hours: s.hours, before: s.before, listens: s.listens, artists: s.artists, songs: s.songs, daily: s.daily };
    case "months":
      return { id: s.id, take: s.take, months: s.months.map((m) => ({ month: m.month, hours: m.hours, artist: m.artist, imageUrl: m.imageUrl })) };
    case "artists":
      return { id: s.id, take: s.take, top: s.top.map((a) => ({ ...artist(a), share: a.share })), up: s.up.map(artist), down: s.down.map(artist) };
    case "songs":
      return { id: s.id, take: s.take, songs: s.songs.map(song) };
    case "taste":
      return { id: s.id, take: s.take, genres: s.genres.map(share), moods: s.moods.map(share) };
    case "finds":
      return {
        id: s.id,
        take: s.take,
        newShare: s.newShare,
        songs: { count: s.songs.count, ofNew: s.songs.ofNew, top: s.songs.top.map(song) },
        artists: { count: s.artists.count, ofNew: s.artists.ofNew, top: s.artists.top.map((a) => ({ artist: a.artist, imageUrl: a.imageUrl })) },
      };
    case "rhythm":
      return {
        id: s.id,
        take: s.take,
        day: { day: s.day.day, hours: s.day.hours },
        hour: s.hour ? { hour: s.hour.hour, hours: s.hour.hours } : null,
        byHour: s.byHour,
        streak: s.streak ? { days: s.streak.days, from: s.streak.from, to: s.streak.to } : null,
      };
    case "comebacks":
      return { id: s.id, take: s.take, items: s.items.map((c) => ({ artist: c.artist, imageUrl: c.imageUrl, lastBefore: c.lastBefore, returned: c.returned, gapDays: c.gapDays })) };
    case "records":
      return { id: s.id, take: s.take, records: s.records.map(record), milestones: s.milestones.map(milestone) };
    case "years":
      return {
        id: s.id,
        take: s.take,
        a: side(s.a),
        b: side(s.b),
        artists: s.artists.map((a) => ({ artist: a.artist, imageUrl: a.imageUrl, a: a.a ? { rank: a.a.rank } : null, b: a.b ? { rank: a.b.rank } : null, change: a.change })),
        genres: s.genres.map(tagPair),
        moods: s.moods.map(tagPair),
      };
  }
}

/** The recap as a stranger may see it. A recap from before recaps were pages keeps its sections but not its old text. */
export function recapSnapshot(page: RecapPage): RecapSnapshot {
  return {
    version: 1,
    kind: "recap",
    recap: {
      kind: page.kind,
      label: page.label,
      from: page.span.from,
      to: page.span.to,
      inProgress: page.inProgress,
      headline: page.headline,
      compare: page.compare ? { label: page.compare.label } : null,
      note: page.note,
      quiet: page.quiet,
      sections: page.sections.map(section),
    },
    card: recapCardInput(page),
  };
}

/**
 * An answer as a stranger may see it, frozen when the link is made: the question, the prose with its visuals, and
 * the "Based on" line. Built field by field like the recap, so the thread, the tool calls, the model, song keys and
 * every other answer in the thread stay out.
 */
export type AnswerSnapshot = {
  version: 1;
  kind: "answer";
  question: string;
  answer: { blocks: Answer["blocks"]; visuals: Record<string, PublicVisual>; basis: string | null };
  card: AnswerCardInput;
};

export type ShareSnapshot = RecapSnapshot | AnswerSnapshot;

const block = (b: Answer["blocks"][number]): Answer["blocks"][number] =>
  b.type === "visual"
    ? { type: "visual", id: b.id }
    : { type: "text", spans: b.spans.map((s) => ("visual" in s ? { visual: s.visual } : s.unchecked ? { text: s.text, unchecked: true as const } : { text: s.text })) };

export function answerSnapshot(question: string, answer: Answer): AnswerSnapshot {
  return {
    version: 1,
    kind: "answer",
    question,
    answer: {
      blocks: answer.blocks.map(block),
      visuals: Object.fromEntries(Object.entries(answer.visuals).map(([id, v]) => [id, publicVisual(v)])),
      basis: answer.basis,
    },
    card: answerCardInput(question, answer),
  };
}
