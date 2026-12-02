export type Period = "day" | "week" | "month" | "year";
export type Device = "ios" | "android" | "mac" | "windows" | "linux" | "web" | "console" | "tv" | "speaker" | "car" | "unknown" | "other";
export type PlayKind = "track" | "episode" | "audiobook" | "video";
export type MomentClass = "keeper" | "wrong_moment" | "skipped_everywhere" | "mixed";
export type PlayOutcome = "through" | "early" | "midway" | "interrupted";
export type ContextDimension = "hourBucket" | "dayType" | "shuffle" | "device" | "startMode";

export type Stats = {
  hours: number;
  plays: number;
  listens: number;
  skips: number;
  skipRate: number | null;
  earlySkips: number;
  firstPlayed: string | null;
  lastPlayed: string | null;
};

export type SongIdentity = {
  songKey: string;
  uri: string;
  name: string;
  artist: string;
  album: string | null;
  albumArtUrl: string | null;
};

export type Song = SongIdentity & Stats;
export type ArtistStats = { artist: string; imageUrl: string | null; songs?: number } & Stats;
export type AlbumStats = { album: string; artist: string; albumArtUrl: string | null; songs?: number } & Stats;

export type TimePoint = { period: string; hours: number; plays: number; listens: number };

export type ContextStat = { value: string; plays: number; skips: number; skipRate: number | null };
export type SkipProfile = Record<ContextDimension, ContextStat[]>;

export type Status = {
  timezone: string;
  weekendDays: number[];
  homeCountry: string | null;
  spotify: {
    connected: boolean;
    userId: string | null;
    scopes: string[];
    missingScopes: string[];
    paused: null | { reason: "rate_limited" | "quota_exceeded"; until: string | null; since: string | null };
    pacing: { minIntervalMs: number; queued: { interactive: number; background: number }; calls: number };
  };
  poll: JobStatus;
  enrichment: JobStatus & {
    total: number;
    enriched: number;
    failed: number;
    withArt: number;
    artists: { total: number; fetched: number; withImage: number };
    art: JobStatus;
  };
  import: null | { lastImportAt: string | null; result: ImportResult | null };
  tags: { songs: number; tagged: number; coverage: number | null };
  plays: { plays: number; music: number; api: number; live: number };
  live: { watch: JobStatus; radar: JobStatus; library: JobStatus; living: JobStatus };
  integrations: { discord: boolean; mcp: boolean };
  ai: AiStatus;
  llm: LlmStatus;
};

export type AiProvider = "anthropic" | "openai" | "google" | "openai-compatible";

export type AiStatus = { configured: boolean; provider: AiProvider; model: string | null; webSearch: boolean };

export type LlmFeature = "sets" | "picks" | "ask" | "notes" | "digest" | "dj" | "library" | "verify" | "chat" | "rules" | "play";

export type Budget = { month: string; spentUsd: number; capUsd: number; remainingUsd: number; exhausted: boolean };

export type LlmStatus = Budget & {
  configured: boolean;
  model: string | null;
  byFeature: { feature: LlmFeature; calls: number; usd: number }[];
  jobs: { picks: JobStatus; digest: JobStatus; outcomes: JobStatus };
  schedule: { enabled: boolean; picks: Slot; digest: Slot };
};

export type Slot = { weekday: number; hour: number };

export type Spend = {
  month: string;
  byFeature: { feature: LlmFeature; calls: number; usd: number; webSearches: number }[];
  recent: {
    id: number;
    ts: string;
    feature: LlmFeature;
    ref: string | null;
    model: string;
    requestedModel: string;
    usd: number;
    durationMs: number;
    webSearches: number;
  }[];
  budget: Budget;
  provider: AiProvider;
  model: string | null;
  price: { source: PriceSource; perMTok: ModelPrice } | null;
  pricesPerMTok: Record<string, ModelPrice>;
  webSearchPerRequest: number;
  defaultModels: Record<AiProvider, string | null>;
  knownModels: Record<AiProvider, string[]>;
};

export type ModelPrice = { input: number; output: number; cacheRead: number; cacheWrite: number };

/** known: built-in or LLM_PRICES; owner: the prices entered in Settings; local: an OpenAI-compatible model with no price (free); highest: an unknown hosted model, charged at its provider's top rate. */
export type PriceSource = "known" | "owner" | "local" | "highest";

export type Artwork = { albumArtUrl: string | null; artistImageUrl: string | null };

export type SetTrack = Artwork & {
  position: number;
  kind: "library" | "new";
  songKey: string;
  uri: string;
  name: string;
  artist: string;
  album: string | null;
  reason: string;
  pinned: boolean;
  history: { listens: number; lastPlayed: string } | null;
  outcome: { plays: number; finished: number; skipped: number; firstPlayedAt: string | null };
  dj: { finished: number; skipped: number };
};

export type SetChangeTrack = { songKey: string; name: string; artist: string };
export type SetChange = {
  version: number;
  source: "claude" | "owner";
  message: string | null;
  added: SetChangeTrack[];
  removed: SetChangeTrack[];
  moved: (SetChangeTrack & { from: number; to: number })[];
  at: string;
};

/** Hard rules a set's songs must meet. `null` means no limit. */
export type SetConstraints = {
  maxPerArtist: number | null;
  maxPerAlbum: number | null;
  /** Exactly this many songs the owner has never played. */
  newSongs: number | null;
  exclude: { artists: string[]; songs: { songKey: string; label: string }[] };
};

export type SetSummary = {
  id: number;
  title: string;
  description: string;
  request: string;
  version: number;
  constraints: SetConstraints;
  /** The chat conversation that made or changes the set. */
  conversationId: number | null;
  playlist: { id: string; url: string; savedVersion: number; outdated: boolean } | null;
  /** The generated cover; null while the set has no songs. */
  coverUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SavedPlaylist = {
  playlistId: string;
  playlistUrl: string;
  tracks: number;
  cover: { status: "uploaded" | "unchanged" | "missing_scope" | "failed" };
};

export type SetDetail = SetSummary & {
  items: SetTrack[];
  djSessions: number;
  conversation: { role: "owner" | "assistant"; text: string }[];
  changes: SetChange[];
};


export type PickState = "new" | "saved" | "not_now" | "never";

export type Pick = Artwork & {
  id: number;
  week: string;
  position: number;
  uri: string;
  songKey: string;
  name: string;
  artist: string;
  album: string | null;
  releaseDate: string | null;
  reason: string;
  source: { url: string; title: string } | null;
  distance: "near" | "far";
  state: PickState;
  stateAt: string | null;
  outcome: { plays: number; finished: number; playDays: number; inLibrary: boolean; firstPlayedAt: string | null; hit: boolean };
};

export type PickStats = { settled: number; played: number; hits: number; hitRate: number | null };
export type PicksWeek = { week: string; picks: Pick[]; stats: PickStats };

export type Block = { id: number; kind: "song" | "artist"; key: string; label: string; reason: string; createdAt: string };

/** How a value in an answer is printed: hours, a share of 0 to 1, or a count of `noun` ("plays"). */
export type AnswerUnit = { type: "hours" } | { type: "percent" } | { type: "count"; noun: string };

export type AnswerItem =
  | { kind: "song"; name: string; artist: string; songKey: string; uri: string | null; art: string | null }
  | { kind: "artist"; name: string; art: string | null }
  | { kind: "album"; name: string; artist: string; art: string | null }
  | { kind: "label"; name: string };

export type AnswerAxis = "year" | "month" | "week" | "day" | "hour" | "weekday" | "text";

/** A chart in an answer. Every value was copied by the server from a tool result of the run that wrote it. */
export type AnswerVisual =
  | { kind: "pair"; label: string; unit: AnswerUnit; now: number; before: number }
  | { kind: "share"; label: string; share: number; before: number | null }
  | { kind: "series"; title: string; unit: AnswerUnit; axis: AnswerAxis; points: { x: string; y: number }[] }
  | { kind: "ranked"; title: string; unit: AnswerUnit; rows: { item: AnswerItem; value: number }[] }
  | { kind: "compare"; title: string; unit: AnswerUnit; nowLabel: string; beforeLabel: string; rows: { label: string; now: number; before: number }[] };

/** Prose; `unchecked` marks a number no tool returned in that run. `visual` is an inline visual's id. */
export type AnswerSpan = { text: string; unchecked?: true } | { visual: string };

export type AnswerBlock = { type: "text"; spans: AnswerSpan[] } | { type: "visual"; id: string };

/** A structured answer: prose with visuals in it, the visuals' values, and the closing "Based on" line. */
export type Answer = { version: 1; blocks: AnswerBlock[]; visuals: Record<string, AnswerVisual>; basis: string | null };

/** `content` is absent on answers written before answers were structured: `text` is all there is. */

export type Note = Artwork & {
  songKey: string;
  uri: string;
  name: string;
  artist: string;
  text: string;
  sources: { url: string; title: string }[];
  createdAt: string;
  cached: boolean;
};

export type RecapKind = "weekly" | "monthly" | "yearly";
export type SavedRecapPlaylist = { kind: RecapKind; key: string; label: string; url: string; source: "recap" | "living"; savedAt: string; songs: number; coverUrl: string | null };
export type DigestItem = { id: number; kind: RecapKind; periodKey: string; from: string; to: string; label: string; title: string; headline: string; inProgress: boolean; createdAt: string };
export type RecapSectionId = RecapSection["id"];
export type RecapLines = { headline: string | null; takes: Partial<Record<RecapSectionId, string>> };
export type RecapShare = { value: string; share: number; before: number | null };
export type RecapMover = { artist: string; imageUrl: string | null; hours: number; before: number };
export type RecapSong = { songKey: string; uri: string | null; name: string; artist: string; albumArtUrl: string | null; listens: number };
export type RecapSection =
  | { id: "listening"; take: string | null; hours: number; before: number | null; listens: number; listensBefore: number | null; artists: number; songs: number; daily: number[] | null }
  | { id: "months"; take: string | null; months: { month: string; hours: number; artist: string | null; imageUrl: string | null; song: { name: string; artist: string } | null }[] }
  | { id: "artists"; take: string | null; top: { artist: string; imageUrl: string | null; hours: number; share: number; before: number | null }[]; up: RecapMover[]; down: RecapMover[] }
  | { id: "songs"; take: string | null; songs: (RecapSong & { hours: number })[] }
  | { id: "taste"; take: string | null; genres: RecapShare[]; moods: RecapShare[] }
  | { id: "finds"; take: string | null; newShare: number | null; songs: { count: number; ofNew: number; top: RecapSong[] }; artists: { count: number; ofNew: number; top: { artist: string; imageUrl: string | null; listens: number }[] } }
  | { id: "comebacks"; take: string | null; items: { artist: string; imageUrl: string | null; lastBefore: string; returned: string; gapDays: number }[] }
  | { id: "records"; take: string | null; records: RecapRecord[]; milestones: RecapMilestone[] }
  | {
      id: "years";
      take: string | null;
      a: RecapYearSide;
      b: RecapYearSide;
      artists: { artist: string; imageUrl: string | null; a: { rank: number; hours: number } | null; b: { rank: number; hours: number } | null; change: number | null }[];
      genres: { value: string; a: number; b: number }[];
      moods: { value: string; a: number; b: number }[];
    }
  | { id: "rhythm"; take: string | null; day: { day: string; hours: number }; hour: { hour: number; hours: number } | null; byHour: number[] | null; streak: { days: number; from: string; to: string } | null }
  | {
      id: "tops";
      take: string | null;
      artist: { artist: string; imageUrl: string | null; hours: number; share: number; listens: number } | null;
      song: (RecapSong & { hours: number }) | null;
      album: RecapAlbum | null;
    }
  | { id: "albums"; take: string | null; albums: RecapAlbum[] }
  | { id: "styles"; take: string | null; count: number; coverage: number; top: { value: string; share: number }[] }
  | { id: "race"; take: string | null; months: string[]; artists: { artist: string; imageUrl: string | null; ranks: (number | null)[] }[] }
  | {
      id: "days";
      take: string | null;
      first: { day: string; song: RecapMilestoneSong } | null;
      discovery: { day: string; songs: number } | null;
      loop: { day: string; listens: number; song: RecapMilestoneSong } | null;
    };
export type RecapAlbum = { album: string; artist: string; albumArtUrl: string | null; hours: number; songs: number; listens: number };
export type RecapYearSide = { year: number; hours: number; plays: number; artists: number; newArtists: number; newSongs: number };
type RecapMilestoneSong = { songKey: string; uri: string; name: string; artist: string; albumArtUrl: string | null };
export type RecapRecord =
  | { record: "day"; day: string; hours: number }
  | { record: "session"; day: string; minutes: number; hours: number }
  | { record: "songDay"; day: string; listens: number; song: RecapMilestoneSong }
  | { record: "week"; week: string; hours: number }
  | { record: "month"; month: string; hours: number };
export type RecapMilestone =
  | { kind: "song"; threshold: number; day: string; song: RecapMilestoneSong }
  | { kind: "artist"; threshold: number; day: string; artist: string; imageUrl: string | null }
  | { kind: "total"; threshold: number; day: string };
/** One period on the Recaps timeline: its hours so far against the same stretch before, and its recap when one is stored. */
export type TimelineRow = {
  kind: RecapKind;
  key: string;
  label: string;
  from: string;
  to: string;
  inProgress: boolean;
  hours: number;
  before: number | null;
  topArtist: string | null;
  recap: { id: number; headline: string | null; stale: boolean } | null;
};
export type RecapTimeline = {
  historyStart: string | null;
  current: { week: TimelineRow | null; month: TimelineRow | null; weeks: TimelineRow[] };
  years: { year: TimelineRow; months: { month: TimelineRow; weeks: TimelineRow[] }[] }[];
};
export type RecapPage = {
  kind: RecapKind;
  key: string;
  label: string;
  span: { from: string; to: string };
  inProgress: boolean;
  headline: string;
  headlineBy: "claude" | "facts" | "text";
  compare: { label: string; from: string; to: string; scaled: boolean } | null;
  note: string | null;
  quiet: boolean;
  sections: RecapSection[];
  legacyText: string | null;
};
export type Digest = DigestItem & { text: string; facts: Record<string, unknown>; lines: RecapLines | null; model: string; page: RecapPage };
export type RecapPeriod = {
  kind: RecapKind;
  key: string;
  label: string;
  from: string;
  to: string;
  inProgress: boolean;
  available: boolean;
  reason: "before_history" | "not_ended" | null;
  previous: string | null;
  next: string | null;
  historyStart: string | null;
  recap: Digest | null;
  playlist: RecapPlaylist | null;
};
/** A public link to a frozen copy of a recap. The link itself is shown only in the answer that made it. */
export type ShareLink = { id: number; kind: "recap" | "answer"; ref: number; turn: number | null; createdAt: string; expiresAt: string | null; revokedAt: string | null; views: number; lastViewedAt: string | null; status: "active" | "expired" | "revoked" };
/** The songs that defined a period as a Spotify playlist. Only an ended period can be saved. */
export type RecapPlaylist = { songs: number; canSave: boolean; saved: { url: string; savedAt: string; source: "recap" | "living" } | null; coverUrl: string | null };

export type JobStatus = {
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastResult: Record<string, unknown> | null;
};

export type ImportResult = {
  files: { name: string; kind: string; rows: number; invalid: number }[];
  ignoredFiles: string[];
  rowsParsed: number;
  invalidRows: number;
  inserted: number;
  alreadyPresent: number;
  beforeHistoryStart: number;
  apiPlaysRemoved: number;
  range: { from: string; to: string } | null;
};

export type Session = { authenticated: boolean; setupRequired: boolean; setupTokenConfigured: boolean };

export type SettingGroup = "spotify" | "locale" | "ai" | "picks" | "digest" | "dj" | "discord" | "mcp" | "access" | "jobs" | "history" | "backup" | "alerts";
export type SettingType = "string" | "integer" | "number" | "boolean" | "enum" | "timezone" | "weekdays" | "date";
export type SettingUnit = "ms" | "seconds" | "minutes" | "hours" | "days" | "usd" | "usdPerMTok" | "weekday" | "hour";
export type SettingValue = string | number | boolean | number[];
export type SettingSource = "env" | "db" | "default";

export type SettingField = {
  key: string;
  env: string;
  type: SettingType;
  secret: boolean;
  value: SettingValue | null;
  default: SettingValue | null;
  source: SettingSource;
  locked: boolean;
  set: boolean;
  hint: string | null;
  unreadable: boolean;
  stored: boolean;
  min?: number;
  max?: number;
  unit?: SettingUnit;
  options?: string[];
};

export type SecretStorage = { available: boolean; envVar: "SECRETS_KEY" };
export type Settings = { groups: { id: SettingGroup; fields: SettingField[] }[]; secretStorage: SecretStorage };

export type OpsJob = { lastRunAt: string | null; lastSuccessAt: string | null; lastError: string | null };
export type BackupFile = { name: string; size: number; createdAt: string | null };
export type Backups = { local: BackupFile[]; remote: BackupFile[] | null; remoteError: string | null; running: boolean; job: OpsJob };
export type BackupRun = { backup: { file: string; size: number; pruned: string[]; remote: { uploaded: string; pruned: string[] } | null }; job: OpsJob };

export type AlertChannel = "ntfy" | "discord_webhook" | "discord_channel";
export type Alerts = { channels: AlertChannel[]; open: { key: string; title: string; since: string }[]; job: OpsJob };
export type AlertTest = { results: { channel: AlertChannel; ok: boolean; error?: string }[] };

export type PlaysBefore = { plays: number; firstDay: string | null; lastDay: string | null; hours: number };
export type HistoryStartResult = Settings & { removed: PlaysBefore; snapshot: string | null };

export type SettingsEffect =
  | { type: "spotify_disconnected" }
  | { type: "timezone_forward_only" }
  | { type: "discord_commands_registered"; count: number }
  | { type: "discord_registration_failed"; message: string };

export type SettingsPatchResult = Settings & { changed: string[]; effects: SettingsEffect[] };
export type SettingsAdoptResult = Settings & { adopted: string[]; replaced: string[]; skipped: { key: string; reason: "invalid" | "secrets_key_missing" }[] };
export type SettingIssue = { key: string; reason: "unknown" | "locked" | "invalid" | "secrets_key_missing"; message: string };

export type AiKeyCheck = { valid: true; provider: AiProvider; model: string } | { valid: false; provider: AiProvider; model: string; message: string };
export type DiscordRegistration = { registered: number; commands: string[] };

type OnboardingStep = { required: boolean; done: boolean };
type SourceInfo = { source: SettingSource; locked: boolean };
export type OnboardingStepId = "passkey" | "spotifyApp" | "spotifyConnect" | "locale" | "import" | "claude" | "discord" | "mcp";

export type Onboarding = {
  complete: boolean;
  order: OnboardingStepId[];
  steps: {
    passkey: OnboardingStep & { passkeys: number };
    spotifyApp: OnboardingStep & SourceInfo & { redirectUri: string };
    spotifyConnect: OnboardingStep & { userId: string | null; missingScopes: string[] };
    locale: OnboardingStep & SourceInfo & { timezone: string; playsStored: number };
    import: OnboardingStep & { plays: number; exportPlays: number; lastImportAt: string | null };
    claude: OnboardingStep & SourceInfo;
    discord: OnboardingStep & { interactionsUrl: string; commandsRegistrable: boolean };
    mcp: OnboardingStep & SourceInfo & { url: string };
  };
  secretStorage: SecretStorage;
};

export type Overview = {
  hours: number;
  plays: number;
  listens: number;
  uniqueTracks: number;
  uniqueArtists: number;
  skipRate: number | null;
  shuffleRate: number | null;
  firstPlayed: string | null;
  lastPlayed: string | null;
  topArtist: { artist: string; imageUrl: string | null; hours: number; listens: number } | null;
  topTrack: { songKey: string; uri: string; name: string; artist: string; albumArtUrl: string | null; hours: number; listens: number } | null;
};

export type TimeSeries = { period: Period; points: TimePoint[] };

export type WeekSoFar = {
  from: string;
  to: string;
  today: string;
  hours: number;
  plays: number;
  listens: number;
  usual: { hours: number; plays: number; listens: number; weeks: number } | null;
  topArtist: Overview["topArtist"];
  topTrack: Overview["topTrack"];
  /** The seven days of the week; `hours` is null for a day still to come. */
  days: { day: string; hours: number | null; usual: number | null }[];
  repeats: { listens: number; repeats: number; share: number | null };
};

export type Eras = {
  months: string[];
  series: { artist: string; hours: number[] }[];
  artists: { artist: string; imageUrl: string | null; hours: number; firstPlayed: string; lastPlayed: string; peakMonth: string; peakMonthHours: number }[];
};

export type Clock = { cells: { weekday: number; hour: number; hours: number; plays: number }[] };

export type PlayedThrough = { playedThrough: number };

export type Skips = {
  minPlays: number;
  summary: { plays: number; skips: number; skipRate: number | null; earlySkips: number; outcomes: Record<PlayOutcome | "unknown", number> };
  mostSkippedTracks: (Song & PlayedThrough)[];
  mostSkippedArtists: (ArtistStats & PlayedThrough)[];
  earlySkips: (Song & PlayedThrough)[];
  neverSkipped: (Song & PlayedThrough)[];
  profile: SkipProfile;
};

export type ContextRef = { dimension: ContextDimension; value: string; plays: number; skips: number; skipRate: number };

export type SkipSplit = {
  params: { minPlays: number; minContextPlays: number; keeperBelow: number; skippedEverywhereAtLeast: number; worksAtMost: number; failsAtLeast: number };
  eligibleSongs: number;
  counts: Record<MomentClass, number>;
  songs: (Song & { class: MomentClass; bestContext: ContextRef | null; worstContext: ContextRef | null })[];
};

export type Forgotten = { days: number; minListens: number; asOf: string; items: Song[] };

export type OnThisDay = {
  date: string;
  years: { year: number; day: string; hours: number; plays: number; listens: number; topTracks: Song[] }[];
};

export type Trip = {
  start: string;
  end: string;
  startDay: string;
  endDay: string;
  days: number;
  countries: { country: string; plays: number }[];
  plays: number;
  hours: number;
  topTracks: { songKey: string; uri: string; name: string; artist: string; albumArtUrl: string | null; plays: number; listens: number; hours: number }[];
};

export type Trips = { homeCountry: string | null; trips: Trip[] };

export type Devices = {
  period: Period;
  totals: { device: Device; hours: number; plays: number; share: number | null }[];
  series: { period: string; device: Device; hours: number; plays: number }[];
};

export type PendingTags = { items: { uri: string; name: string; artist: string; album: string | null; listens: number }[]; total: number; limit: number; offset: number };

export type EnergyVerdict = "varies" | "level" | "unknown";

export type Energy = {
  coverage: { hoursTagged: number; hoursTotal: number; share: number | null };
  average: number | null;
  verdict: EnergyVerdict;
  rules: { minDays: number; minDifference: number; minZ: number; minJudgedHours: number };
  hours: { hour: number; energy: number | null; valence: number | null; listens: number; days: number; difference: number | null; standsOut: boolean }[];
};

export type TagSeries = {
  period: Period;
  coverage: { hoursTagged: number; hoursTotal: number; share: number | null };
  totals: { value: string; hours: number; plays: number }[];
  series: { period: string; value: string; hours: number; plays: number }[];
};

/** Where an artist, album or song stands in all listening, all time. Ranks are competition ranks; null where there is nothing to rank by. */
export type EntityStanding = {
  rank: number | null;
  share: number | null;
  firstPlayed: string;
  lastPlayed: string;
  peakMonth: { month: string; hours: number } | null;
  /** Every month from the entity's first to the last month of any listening; `rank` is null where it has none. */
  months: { month: string; rank: number | null; hours: number; listens: number }[];
};

export type ArtistPage = {
  artist: string;
  imageUrl: string | null;
  /** Artist names that count as this artist. */
  alsoCounts: string[];
  totals: Stats;
  timeline: TimePoint[];
  skipProfile: SkipProfile;
  standing: EntityStanding;
  tracks: Song[];
  albums: ({ album: string; albumArtUrl: string | null } & Stats)[];
};

export type AlbumPage = {
  album: string;
  artist: string;
  albumArtUrl: string | null;
  totals: Stats;
  timeline: TimePoint[];
  skipProfile: SkipProfile;
  standing: EntityStanding;
  tracks: Song[];
};

export type TrackPage = Song & {
  totals: Stats;
  timeline: TimePoint[];
  skipProfile: SkipProfile;
  standing: EntityStanding;
  class: MomentClass | null;
  uris: { uri: string; name: string; album: string | null; plays: number }[];
};

export type SearchResult = { artists: ArtistStats[]; songs: Song[]; albums: AlbumStats[] };

export type HistoryItem = {
  id: number;
  ts: string;
  day: string;
  hour: number;
  kind: PlayKind;
  uri: string | null;
  songKey: string | null;
  name: string | null;
  artist: string | null;
  album: string | null;
  albumArtUrl: string | null;
  msPlayed: number | null;
  outcome: PlayOutcome | null;
  shuffle: boolean | null;
  reasonStart: string | null;
  reasonEnd: string | null;
  device: Device;
  country: string | null;
  source: "export" | "api" | "live";
  /** When the play was deleted; null outside the trash. */
  trashedAt: string | null;
};

export type History = { total: number; limit: number; offset: number; items: HistoryItem[] };

export type ArtistAlias = { alias: string; canonical: string; createdAt: string };

export type TrackRef = { uri: string; name: string; artist: string; albumArtUrl: string | null };
export type TrackIdentity = TrackRef & { songKey: string; album: string | null };

export type PlayerNow = {
  playing: boolean;
  track: (TrackRef & { album: string | null; durationMs: number }) | null;
  progressMs: number | null;
  shuffle: boolean | null;
  device: { name: string; type: string } | null;
  contextUri: string | null;
  fetchedAt: string;
};

export type PlayerQueue = { current: TrackRef | null; queue: TrackRef[] };

export type DjSession = {
  id: number;
  status: "active" | "stopped" | "ended";
  playlistUri: string;
  position: number;
  current: string | null;
  upcoming: string[];
  played: { uri: string; outcome: "finished" | "skipped" | string }[];
  skipStreak: number;
  replans: number;
  replannedAt: string | null;
  replanSkips: number | null;
  set: { id: number; title: string } | null;
  startedAt: string;
  endedAt: string | null;
  endReason: "stopped" | "replaced" | "left_playlist" | null;
};

export type Release = {
  id: string;
  uri: string;
  url: string;
  name: string;
  artist: string;
  artistId: string;
  albumType: "album" | "single" | "compilation";
  releaseDate: string;
  totalTracks: number;
  imageUrl: string | null;
  isNew: boolean;
  seen: boolean;
  firstSeenAt: string;
};

export type Radar = { artists: number; withId: number; checkedRecently: number; unseenNew: number; lastRunAt: string | null; items: Release[] };

export type PlayClass = "active" | "fading" | "dormant" | "never";
export type ClassCounts = Record<PlayClass, number>;
export type LibraryPlace = { kind: "liked" } | { kind: "playlist"; id: string; name: string };

export type LibraryAnalysis = {
  library: { savedTracks: number; playlists: number; syncing: boolean; lastSyncAt: string | null };
  historyStart: string | null;
  rules: { fadingAfterDays: number; dormantAfterDays: number; unsavedMinListens: number };
  liked: { total: number; classes: ClassCounts };
  savedMonths: ({ month: string } & ClassCounts)[];
  artists: ({ artist: string; total: number } & ClassCounts)[];
  playlists: {
    id: string;
    name: string;
    items: number;
    songs: number;
    duplicates: number;
    classes: ClassCounts;
    lastPlayed: string | null;
    overlap: { id: string; name: string; shared: number } | null;
  }[];
  overlaps: { a: { id: string; name: string }; b: { id: string; name: string }; shared: number }[];
  unsaved: { total: number; songs: { songKey: string; uri: string; name: string; artist: string; albumArtUrl: string | null; listens: number; lastPlayed: string | null }[] };
};

/** The songs behind one figure of the analysis; also the body of "make a plan from this group". */
export type SongGroup =
  | { kind: "songs"; where: string; classes?: PlayClass[]; artist?: string; savedMonth?: string }
  | { kind: "duplicates"; where: string }
  | { kind: "unsaved" };

export type SongEvidence = {
  name: string;
  artist: string;
  album?: string | null;
  albumArtUrl: string | null;
  songKey: string | null;
  plays: number;
  listens: number;
  lastPlayed: string | null;
  finishedShare?: number | null;
  addedAt?: string | null;
  playClass?: PlayClass;
};

export type LibrarySongs = {
  group: SongGroup;
  total: number;
  limit: number;
  offset: number;
  items: (SongEvidence & { uri: string; where: LibraryPlace; positions: number[]; reason: string })[];
};

export type LivingKind = "picks" | "forgotten" | "most-played" | "new-releases" | "this-month" | "this-year" | "right-now";
/** A living playlist's id: a built-in kind, or an owner's rule (`rule-` and 10 hex characters). */
export type LivingId = LivingKind | `rule-${string}`;
export type LivingStatus = "refreshed" | "unchanged" | "empty" | "deferred" | "failed" | "removed";
export type LivingSchedule = "daily" | "weekly" | "monthly" | "yearly-weekly" | "picks" | "releases" | "window";

/** A point a time filter compares with: days before the refresh, or a local day. */
export type RuleWhen = { daysAgo: number } | { day: string };
export type RuleWindow = { type: "all" } | { type: "days"; days: number } | { type: "range"; from: string; to?: string } | { type: "year-to-date" } | { type: "month-in-past-years" };
export type RuleSource =
  | { type: "history"; window: RuleWindow }
  | { type: "moment"; weekdays: number[] | "today"; hours: { from: number; to: number } | "now" }
  | { type: "releases"; days: number }
  | { type: "picks" }
  | { type: "liked" };
export type RuleSort = "source" | "listens" | "recent" | "first-played" | "keepers" | "shuffle" | "listens-by-key";
export type LivingRule = {
  source: RuleSource;
  filters: {
    listens?: { min?: number; max?: number };
    lastPlayed?: { before?: RuleWhen; after?: RuleWhen };
    firstPlayed?: { before?: RuleWhen; after?: RuleWhen };
    artists?: { include?: string[]; exclude?: string[] };
    releaseYears?: { min?: number; max?: number };
    keepers?: { minPlayedThrough: number };
  };
  sort: RuleSort;
  limit: number;
  perArtist?: number;
  rolling?: { perRefresh: number };
  schedule: LivingSchedule;
};
/** Body of `POST /api/living` and `PUT /api/living/:kind`. An owner's rule refreshes daily, weekly or monthly and cannot use `today`, `now` or `listens-by-key`. */
export type RuleInput = { name: string; about?: string | null; rule: { source: RuleSource; schedule: "daily" | "weekly" | "monthly" } & Partial<Omit<LivingRule, "source" | "schedule">> };
export type RulePreview = { count: number; songs: (LivingSong & { artistImageUrl: string | null })[] };
export type LivingTrigger = "enable" | "schedule" | "manual" | "picks" | "year-end";

export type LivingSong = { uri: string; songKey: string; name: string; artist: string; album: string | null; albumArtUrl: string | null };

export type LivingPlaylist = {
  kind: LivingId;
  /** False for the owner's rules. */
  builtin: boolean;
  name: string;
  about: string;
  mode: "replace" | "rolling";
  schedule: LivingSchedule;
  cap: number;
  rule: LivingRule;
  enabled: boolean;
  /** Scheduled refreshes skip it; Refresh now still fills it. */
  frozen: boolean;
  playlist: { id: string; url: string } | null;
  removedAt: string | null;
  coverUrl: string;
  status: LivingStatus | null;
  error: string | null;
  attemptedAt: string | null;
  checkedAt: string | null;
  changedAt: string | null;
  /** Local day `YYYY-MM-DD`; null while off and for kinds refreshed when their source changes. */
  nextRefresh: string | null;
  count: number;
  available: number;
};

/** A playlist in the list, with its first songs: what is in it now, else what a refresh would put in it. */
export type LivingListItem = LivingPlaylist & { songs: (LivingSong & { artistImageUrl: string | null })[] };

export type LivingList = { spotify: { connected: boolean; canWrite: boolean; canUploadCovers: boolean }; items: LivingListItem[] };

export type LivingChange = { id: number; at: string; trigger: LivingTrigger; count: number; added: LivingSong[]; removed: LivingSong[]; current: boolean };

export type LivingDetail = LivingPlaylist & {
  items: (LivingSong & { artistImageUrl: string | null })[];
  preview: (LivingSong & { artistImageUrl: string | null })[];
  history: LivingChange[];
};

export type LivingRefresh = { id: number; at: string; trigger: LivingTrigger; items: (LivingSong & { artistImageUrl: string | null })[]; added: LivingSong[]; removed: LivingSong[] };

export type LivingOutcome = { kind: LivingId; status: LivingStatus | "off"; calls: number; cover?: "uploaded" | "unchanged" | "missing_scope" | "failed" };

export type LivingUpdate = { outcome: LivingOutcome; playlist: LivingDetail };
/** `PATCH` with `frozen` alone, or `PUT` when nothing was written to Spotify. */
export type LivingQuietUpdate = { outcome: null; playlist: LivingDetail };
/** `DELETE /api/living/:kind`: the Spotify playlist that stays in the owner's account, if any. */
export type RuleDeleted = { deleted: true; spotifyPlaylist: { id: string; url: string } | null };

export type PlanAction = "archive" | "remove" | "save" | "add" | "dedupe";
export type PlanSource = "rule" | "analysis" | "claude" | "standing";
export type ItemStatus = "open" | "dismissed" | "applied" | "skipped";

export type PlanSummary = {
  id: number;
  source: PlanSource;
  ruleKind: string | null;
  title: string;
  summary: string;
  request: string | null;
  threadId: number | null;
  standingId: number | null;
  conversationId: number | null;
  status: "open" | "applied" | "dismissed";
  counts: { open: number; selected: number; dismissed: number; applied: number; skipped: number };
  runningBatchId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type PlanItem = { id: number; action: PlanAction; where: LibraryPlace; uri: string; included: boolean; status: ItemStatus; reason: string; evidence: SongEvidence };

export type PlanDetail = PlanSummary & {
  groups: { action: PlanAction; where: LibraryPlace; items: number; selected: number }[];
  page: { status: ItemStatus; total: number; limit: number; offset: number };
  items: PlanItem[];
};

export type BatchSong = { id: number; name: string; artist: string; action: PlanAction };

export type Batch = {
  id: number;
  planId: number | null;
  planTitle: string | null;
  status: "running" | "done" | "partial" | "failed";
  selected: number;
  applied: number;
  actions: Record<PlanAction, number>;
  skipped: (BatchSong & { reason: string })[];
  notApplied: BatchSong[];
  error: string | null;
  calls: number;
  canUndo: boolean;
  undo: { status: null | "running" | "done" | "failed"; error: string | null; undoneAt: string | null };
  appliedAt: string;
  finishedAt: string | null;
};


export type Standing = {
  id: number;
  instruction: string;
  cadence: "weekly" | "monthly";
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastPlanId: number | null;
  lastError: string | null;
};

export type PatternView = "when" | "eras" | "taste" | "discovery" | "records" | "skips" | "places";

/** The page a message to Claude was sent from (`context` on the run start routes): ids and names only. */
export type PageContext =
  | { kind: "artist"; artist: string }
  | { kind: "album"; artist: string; album: string }
  | { kind: "song"; songKey: string; name: string; artist: string }
  | { kind: "playlist"; playlist: LivingId; name: string }
  | { kind: "recap"; period: RecapKind; key: string; label: string }
  | { kind: "patterns"; view: PatternView; from?: string; to?: string }
  | { kind: "library"; planId?: number; title?: string }
  | { kind: "set"; setId: number; title: string };

/** `GET /api/mcp/requests/:id`: an MCP client asking to connect through OAuth. `clientName` is what the client calls itself. */
export type McpConsentRequest = {
  clientName: string;
  redirectHost: string;
  /** The redirect goes to this computer (a native client on a loopback port). */
  loopback: boolean;
  tools: { read: string[]; playback: string[] };
};

export type McpConsentDecision = { redirectTo: string };

/** `GET /api/mcp/connections`: one per OAuth sign-in the owner allowed. */
export type McpConnection = { id: number; clientName: string; redirectHost: string; connectedAt: string; lastUsedAt: string | null };

export type MonthDiscovery = { month: string; hours: number; newHours: number; newShare: number | null; newArtists: number; newSongs: number };

export type Discovery = {
  historyStart: string | null;
  months: MonthDiscovery[];
  totals: { hours: number; newHours: number; newShare: number | null; newArtists: number; newSongs: number };
};

export type MonthDiscoveries = {
  month: string;
  artists: { artist: string; imageUrl: string | null; firstDay: string; hours: number; listens: number; songs: number; hoursSince: number }[];
  songs: (Song & { firstDay: string; hoursSince: number; listensSince: number })[];
};

export type Comeback = { artist: string; imageUrl: string | null; lastBefore: string; returned: string; gapMonths: number; gapDays: number; hoursBefore: number; hoursSince: number };

export type Comebacks = {
  rules: { gapMonths: number; floorHours: number; beforeHours: number; sinceHours: number; activeMonthHours: number };
  items: Comeback[];
};

export type Loyalty = {
  rules: { floorHours: number; minYears: number };
  years: number[];
  items: { artist: string; imageUrl: string | null; years: number[]; hours: number; run: { from: number; to: number; years: number } }[];
};

export type DayRun = { days: number; from: string; to: string };

export type Streaks = {
  today: string;
  current: DayRun | null;
  longest: DayRun | null;
  artists: ({ artist: string; imageUrl: string | null } & DayRun)[];
};

export type MilestoneSong = { songKey: string; uri: string; name: string; artist: string; albumArtUrl: string | null };

export type Records = {
  sessionGapMinutes: number;
  day: { day: string; hours: number } | null;
  week: { week: string; hours: number } | null;
  month: { month: string; hours: number } | null;
  songDay: { day: string; listens: number; song: MilestoneSong } | null;
  session: { start: string; end: string; day: string; minutes: number; hours: number; plays: number } | null;
};

export type Milestone =
  | { kind: "song"; threshold: number; day: string; song: MilestoneSong }
  | { kind: "artist"; threshold: number; day: string; artist: string; imageUrl: string | null }
  | { kind: "total"; threshold: number; day: string };

export type Milestones = {
  thresholds: { songListens: number[]; artistHours: number[]; totalHours: number[] };
  items: Milestone[];
};

export type RecordSet =
  | { record: "day"; day: string; hours: number }
  | { record: "session"; day: string; minutes: number; hours: number }
  | { record: "songDay"; day: string; listens: number; song: MilestoneSong }
  | { record: "week"; week: string; hours: number }
  | { record: "month"; month: string; hours: number };

export type MomentTarget = "records" | "discovery";

export type Moment =
  | ({ kind: "record"; target: MomentTarget } & RecordSet)
  | { kind: "milestone"; target: MomentTarget; milestone: Milestone }
  | { kind: "newArtists"; target: MomentTarget; count: number; artists: { artist: string; hours: number; imageUrl: string | null }[] }
  | ({ kind: "streak"; target: MomentTarget } & DayRun)
  | { kind: "comeback"; target: MomentTarget; comeback: Comeback };

export type OnRepeat = {
  rules: { recentDays: number; baselineDays: number; minListens: number; lift: number };
  from: string;
  to: string;
  items: (Song & { usualListens: number })[];
};

export type Decades = {
  decades: { decade: number; hours: number; plays: number; share: number | null }[];
  listeningAge: number | null;
  coverage: { hoursDated: number; hoursTotal: number; share: number | null; playsShare: number | null };
};

export type YearSide = { year: number; hours: number; plays: number; listens: number; artists: number; songs: number; newArtists: number; newSongs: number };

export type YearCompare = {
  years: number[];
  a: YearSide;
  b: YearSide;
  artists: { artist: string; imageUrl: string | null; a: { rank: number; hours: number } | null; b: { rank: number; hours: number } | null; change: number | null }[];
  genres: { value: string; a: number; b: number }[];
  moods: { value: string; a: number; b: number }[];
};

export type Podcasts = {
  hours: number;
  plays: number;
  shows: { show: string | null; hours: number; plays: number; episodes: number; firstPlayed: string | null; lastPlayed: string | null }[];
  recent: { ts: string; day: string; show: string | null; episode: string | null; uri: string | null; minutes: number }[];
};

// More stats (November 2026): Patterns additions. docs/api.md, "More stats (November 2026)".

export type ListeningCalendar = { years: number[]; year: number | null; days: { day: string; hours: number; plays: number }[] };

export type SessionHabits = {
  gapMinutes: number;
  count: number;
  days: number;
  perDay: number | null;
  averageMinutes: number | null;
  usualStart: number | null;
  startHours: number[];
  longest: { start: string; end: string; day: string; minutes: number; hours: number; plays: number } | null;
};

export type StartKind = "chosen" | "playedOn" | "nextBack" | "other";
export type StartCounts = Record<StartKind | "plays" | "shuffled", number> & { shares: Record<StartKind | "shuffled", number | null> };

export type PlayStarts = {
  coverage: { plays: number; counted: number; share: number | null };
  totals: StartCounts & { skipRates: Record<StartKind, number | null> };
  months: (StartCounts & { month: string })[];
};

export type Variety = {
  topArtists: number;
  averageArtists: number | null;
  averageTopShare: number | null;
  weeks: { week: string; artists: number; hours: number; topShare: number | null }[];
};

export type Seasonal = {
  rules: { artistHours: number; songListens: number; ratio: number; minYears: number; minMonths: number };
  artists: { artist: string; imageUrl: string | null; hours: number; seasons: { month: number; years: number[]; hours: number }[] }[];
  songs: (MilestoneSong & { listens: number; seasons: { month: number; years: number[]; listens: number }[] })[];
};

export type Rotation = {
  rules: { gapDays: number };
  songs: number;
  inRotation: number;
  medianDays: number | null;
  medianActiveDays: number | null;
  buckets: { from: number; to: number | null; songs: number }[];
  longest: (MilestoneSong & { from: string; to: string; days: number; activeDays: number; listens: number; ongoing: boolean })[];
};

export type FindSource = "picks" | "sets" | "releases";

export type EncoreFinds = {
  suggested: number;
  heardBefore: number;
  listened: number;
  listens: number;
  hours: number;
  items: (MilestoneSong & { sources: FindSource[]; suggested: string; listens: number; hours: number; firstListen: string | null; lastListen: string | null })[];
};

export type Obsessions = {
  rules: { windowDays: number; minListens: number; ratio: number; fadeDays: number; fadeShare: number };
  items: (MilestoneSong & { from: string; to: string; listens: number; usualPerWeek: number; after: number })[];
};

/** What the chat's router picked for a message. `refine` changes the attached set or plan. */
export type ChatTask = "answer" | "set" | "rule" | "plan" | "play" | "refine";

export type ChatSong = { songKey: string; uri: string; name: string; artist: string; album: string | null; albumArtUrl: string | null };

export type RuleDraft = { id: number; name: string; about: string | null; rule: LivingRule; count: number; createdAt: string };

export type ChatSetCard = { id: number; title: string; coverUrl: string | null; tracks: number; version: number; playlist: { url: string | null } | null };

export type ChatOutcome =
  | { kind: "answer"; threadId: number; turn: number; text: string | null; content: Answer | null }
  | { kind: "set"; setId: number; changed: boolean; reply: string | null; set: ChatSetCard | null }
  | { kind: "plan"; planId: number | null; threadId: number; reply: string | null; plan: { id: number; title: string; status: PlanSummary["status"]; open: number } | null }
  | { kind: "rule"; draftId: number | null; reply: string | null; draft: RuleDraft | null }
  | { kind: "play"; title: string | null; songs: ChatSong[]; reply: string | null };

export type ChatOutcomeKind = ChatOutcome["kind"];

export type ChatTurn = { id: number; position: number; message: string; task: ChatTask; at: string; outcome: ChatOutcome };

export type ChatSubject = { kind: "set" | "plan"; id: number; title: string };

export type ChatConversation = { id: number; title: string; subject: ChatSubject | null; createdAt: string; updatedAt: string; turns: ChatTurn[] };

export type ChatListItem = { id: number; title: string; produced: ChatOutcomeKind | null; createdAt: string; updatedAt: string };

export type ChatResult = { conversationId: number; turn: ChatTurn };
