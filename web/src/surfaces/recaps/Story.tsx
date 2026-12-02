import { useCallback, useEffect, useMemo, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useRecapPeriod } from "../../api/queries";
import type { RecapPage, RecapSection } from "../../api/types";
import { recapPath } from "../../app/paths";
import { fmtDay, fmtHours, fmtInt, fmtMonthShort } from "../../lib/format";
import { styleLabel } from "../../lib/tags";
import { AppLink } from "../../ui/AppLink";
import { Artwork, type ArtKind } from "../../ui/Artwork";
import { buttonClass, IconButton } from "../../ui/Button";
import { cx } from "../../ui/cx";
import { XIcon } from "../../ui/icons";
import { useDocumentTitle } from "../../ui/Page";
import { Skeleton } from "../../ui/Skeleton";

type Of<K extends RecapSection["id"]> = Extract<RecapSection, { id: K }>;
type Slide = { key: string; label: string; body: (next: () => void) => ReactNode };

const plural = (n: number, one: string, many: string) => `${fmtInt(n)} ${n === 1 ? one : many}`;
const pct = (share: number) => `${Math.round(share * 100)}%`;
const OPTIONS = 4;

/** Each child rises in after the one before it; the global reduced-motion rule makes it instant. */
function Rise({ i, children, className }: { i: number; children: ReactNode; className?: string }) {
  const style: CSSProperties = { animation: "fade-up var(--dur-move) var(--ease-move) both", animationDelay: `${i * 80}ms` };
  return (
    <div className={className} style={style}>
      {children}
    </div>
  );
}

function Kicker({ children }: { children: ReactNode }) {
  return <p className="text-body text-secondary">{children}</p>;
}

function Figure({ children }: { children: ReactNode }) {
  return <p className="font-display text-[clamp(56px,16vw,112px)] leading-none font-semibold tracking-tight text-primary tabular [overflow-wrap:anywhere]">{children}</p>;
}

function Name({ children }: { children: ReactNode }) {
  return <p className="font-display text-[clamp(32px,8vw,48px)] leading-tight font-semibold text-balance text-primary [overflow-wrap:anywhere]">{children}</p>;
}

function Ranked({ items }: { items: { name: string; detail?: string; art?: { src: string | null; kind: ArtKind } }[] }) {
  return (
    <ol className="flex flex-col gap-3">
      {items.map((item, i) => (
        <Rise key={item.name + i} i={i + 1}>
          <li className="flex min-w-0 items-center gap-3">
            <span className="w-5 shrink-0 text-right text-secondary tabular">{i + 1}</span>
            {item.art && <Artwork src={item.art.src} kind={item.art.kind} box={48} />}
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-heading font-medium text-primary">{item.name}</span>
              {item.detail && <span className="truncate text-secondary">{item.detail}</span>}
            </span>
          </li>
        </Rise>
      ))}
    </ol>
  );
}

/** Songs in a fixed shuffled order: the same year always asks the same way. */
function shuffled<T>(items: T[], seed: string): T[] {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return [...items].map((item, i) => ({ item, k: (h ^ (i * 2654435761)) >>> 0 })).sort((a, b) => a.k - b.k).map((x) => x.item);
}

function Guess({ songs, seed, onDone }: { songs: Of<"songs">["songs"]; seed: string; onDone: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const options = useMemo(() => shuffled(songs.slice(0, OPTIONS), seed), [songs, seed]);
  const top = songs[0]!;
  return (
    <div className="flex flex-col gap-6">
      <Rise i={0}>
        <Name>Guess your most played song</Name>
      </Rise>
      <ul className="flex flex-col gap-2">
        {options.map((s, i) => {
          const right = picked !== null && s.songKey === top.songKey;
          const wrong = picked === s.songKey && s.songKey !== top.songKey;
          return (
            <Rise key={s.songKey} i={i + 1}>
              <li>
                <button
                  type="button"
                  disabled={picked !== null}
                  onClick={(e) => {
                    e.stopPropagation();
                    setPicked(s.songKey);
                  }}
                  className={cx(
                    "flex w-full min-w-0 items-center gap-3 rounded-lg p-2 text-left transition-colors duration-(--dur-hover)",
                    picked === null && "hover:bg-fill",
                    right && "bg-accent-subtle",
                    wrong && "opacity-60",
                  )}
                >
                  <Artwork src={s.albumArtUrl} kind="song" box={48} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium text-primary">{s.name}</span>
                    <span className="truncate text-secondary">{s.artist}</span>
                  </span>
                  {picked !== null && <span className="shrink-0 text-secondary tabular">{plural(s.listens, "listen", "listens")}</span>}
                </button>
              </li>
            </Rise>
          );
        })}
      </ul>
      <p aria-live="polite" className="min-h-6 text-body text-secondary">
        {picked === null ? "" : picked === top.songKey ? "That's it." : `It was ${top.name}.`}
      </p>
      {picked !== null && (
        <button
          type="button"
          className={buttonClass({ variant: "primary" })}
          onClick={(e) => {
            e.stopPropagation();
            onDone();
          }}
        >
          Next
        </button>
      )}
    </div>
  );
}

/** The year as screens, one figure each, built from the recap page's own sections; a section the year lacks has no screen. */
function storySlides(page: RecapPage, recapId: number): Slide[] {
  const get = <K extends RecapSection["id"]>(id: K) => page.sections.find((s): s is Of<K> => s.id === id);
  const listening = get("listening");
  const tops = get("tops");
  const songs = get("songs");
  const artists = get("artists");
  const albums = get("albums");
  const styles = get("styles");
  const months = get("months");
  const days = get("days");
  const finds = get("finds");
  const slides: Slide[] = [
    {
      key: "intro",
      label: `${page.label}, your year in music`,
      body: () => (
        <>
          <Rise i={0}>
            <Kicker>{page.inProgress ? "Your year so far" : "Your year in music"}</Kicker>
          </Rise>
          <Rise i={1}>
            <Figure>{page.label}</Figure>
          </Rise>
          <Rise i={2}>
            <p className="text-body text-secondary">Tap to go on</p>
          </Rise>
        </>
      ),
    },
  ];
  if (listening && listening.hours > 0) {
    const minutes = Math.round(listening.hours * 60);
    slides.push({
      key: "minutes",
      label: `${fmtInt(minutes)} minutes of music`,
      body: () => (
        <>
          <Rise i={0}>
            <Kicker>You listened for</Kicker>
          </Rise>
          <Rise i={1}>
            <Figure>{fmtInt(minutes)}</Figure>
          </Rise>
          <Rise i={2}>
            <Name>minutes</Name>
          </Rise>
          {listening.hours >= 24 && (
            <Rise i={3}>
              <p className="text-heading text-secondary">That is {plural(Math.round(listening.hours / 24), "day", "days")} end to end, across {plural(listening.artists, "artist", "artists")}.</p>
            </Rise>
          )}
        </>
      ),
    });
  }
  if (songs && songs.songs.length >= OPTIONS)
    slides.push({ key: "guess", label: "Guess your most played song", body: (next) => <Guess songs={songs.songs} seed={`${recapId}`} onDone={next} /> });
  if (tops?.song) {
    const song = tops.song;
    slides.push({
      key: "song",
      label: `Your most played song: ${song.name}`,
      body: () => (
        <>
          <Rise i={0}>
            <div className="w-[min(240px,34dvh)]"><Artwork src={song.albumArtUrl} kind="song" box="fill" /></div>
          </Rise>
          <Rise i={1}>
            <Kicker>Your most played song</Kicker>
          </Rise>
          <Rise i={2}>
            <Name>{song.name}</Name>
          </Rise>
          <Rise i={3}>
            <p className="text-heading text-secondary">
              {song.artist} · {plural(song.listens, "listen", "listens")}
            </p>
          </Rise>
        </>
      ),
    });
  }
  if (songs && songs.songs.length >= 2)
    slides.push({
      key: "songs",
      label: "Your top songs",
      body: () => (
        <>
          <Rise i={0}>
            <Name>Top songs</Name>
          </Rise>
          <Ranked items={songs.songs.slice(0, 5).map((s) => ({ name: s.name, detail: `${s.artist} · ${plural(s.listens, "listen", "listens")}`, art: { src: s.albumArtUrl, kind: "song" } }))} />
        </>
      ),
    });
  if (tops?.artist) {
    const artist = tops.artist;
    slides.push({
      key: "artist",
      label: `Your top artist: ${artist.artist}`,
      body: () => (
        <>
          <Rise i={0}>
            <div className="w-[min(240px,34dvh)]"><Artwork src={artist.imageUrl} kind="artist" box="fill" /></div>
          </Rise>
          <Rise i={1}>
            <Kicker>Your top artist</Kicker>
          </Rise>
          <Rise i={2}>
            <Name>{artist.artist}</Name>
          </Rise>
          <Rise i={3}>
            <p className="text-heading text-secondary">
              {fmtHours(artist.hours)}, {pct(artist.share)} of your year
            </p>
          </Rise>
        </>
      ),
    });
  }
  if (artists && artists.top.length >= 2)
    slides.push({
      key: "artists",
      label: "Your top artists",
      body: () => (
        <>
          <Rise i={0}>
            <Name>Top artists</Name>
          </Rise>
          <Ranked items={artists.top.map((a) => ({ name: a.artist, detail: fmtHours(a.hours), art: { src: a.imageUrl, kind: "artist" } }))} />
        </>
      ),
    });
  if (albums && albums.albums.length > 0)
    slides.push({
      key: "albums",
      label: "Your top albums",
      body: () => (
        <>
          <Rise i={0}>
            <Name>Top albums</Name>
          </Rise>
          <Ranked items={albums.albums.map((a) => ({ name: a.album, detail: `${a.artist} · ${fmtHours(a.hours)}`, art: { src: a.albumArtUrl, kind: "album" } }))} />
        </>
      ),
    });
  if (styles)
    slides.push({
      key: "styles",
      label: `${plural(styles.count, "style", "styles")} of music`,
      body: () => (
        <>
          <Rise i={0}>
            <Figure>{fmtInt(styles.count)}</Figure>
          </Rise>
          <Rise i={1}>
            <Name>styles of music</Name>
          </Rise>
          <Ranked items={styles.top.map((t) => ({ name: styleLabel(t.value), detail: pct(t.share) }))} />
        </>
      ),
    });
  if (months && months.months.length >= 2)
    slides.push({
      key: "months",
      label: "Who led each month",
      body: () => (
        <>
          <Rise i={0}>
            <Name>Who led each month</Name>
          </Rise>
          <Rise i={1}>
            <ul className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
              {months.months.map((m) => (
                <li key={m.month} className="contents">
                  <span className="text-secondary">{fmtMonthShort(m.month)}</span>
                  <span className="truncate font-medium text-primary">{m.artist ?? ""}</span>
                </li>
              ))}
            </ul>
          </Rise>
        </>
      ),
    });
  if (days?.loop || days?.discovery) {
    const d = days;
    slides.push({
      key: "days",
      label: "Days to remember",
      body: () => (
        <>
          <Rise i={0}>
            <Name>Days to remember</Name>
          </Rise>
          {d.loop && (
            <Rise i={1}>
              <Kicker>{fmtDay(d.loop.day)}</Kicker>
              <p className="text-heading text-primary">
                {d.loop.song.name} on repeat, {plural(d.loop.listens, "listen", "listens")}
              </p>
            </Rise>
          )}
          {d.discovery && (
            <Rise i={2}>
              <Kicker>{fmtDay(d.discovery.day)}</Kicker>
              <p className="text-heading text-primary">{plural(d.discovery.songs, "song", "songs")} heard for the first time</p>
            </Rise>
          )}
          {d.first && (
            <Rise i={3}>
              <Kicker>{fmtDay(d.first.day)}</Kicker>
              <p className="text-heading text-primary">The year began with {d.first.song.name}</p>
            </Rise>
          )}
        </>
      ),
    });
  }
  if (finds?.newShare != null && finds.newShare > 0) {
    const f = finds;
    slides.push({
      key: "finds",
      label: `${pct(f.newShare!)} of the year on songs new to you`,
      body: () => (
        <>
          <Rise i={0}>
            <Figure>{pct(f.newShare!)}</Figure>
          </Rise>
          <Rise i={1}>
            <Name>of the year on songs new to you</Name>
          </Rise>
          {f.songs.top[0] && (
            <Rise i={2}>
              <p className="text-heading text-secondary">
                The one that stuck most: {f.songs.top[0].name}, {f.songs.top[0].artist}
              </p>
            </Rise>
          )}
        </>
      ),
    });
  }
  slides.push({
    key: "end",
    label: `${page.label} in full`,
    body: () => (
      <>
        <Rise i={0}>
          <Kicker>{page.label}</Kicker>
        </Rise>
        <Rise i={1}>
          <Name>{page.headline}</Name>
        </Rise>
        <Rise i={2} className="flex flex-wrap gap-2 pt-2">
          <a className={buttonClass({ variant: "primary" })} href={`/api/digests/${recapId}/card?format=story`} download onClick={(e) => e.stopPropagation()}>
            Save the image
          </a>
          <AppLink to={recapPath("yearly", page.key)} className={buttonClass({ variant: "secondary" })} onClick={(e) => e.stopPropagation()}>
            Open the full recap
          </AppLink>
        </Rise>
      </>
    ),
  });
  return slides;
}

/** `/recaps/year/:key/story`: the year one screen at a time. Tap or the arrow keys move; nothing moves by itself. */
export function RecapStory({ periodKey }: { periodKey: string }) {
  const q = useRecapPeriod("yearly", periodKey);
  const [, navigate] = useLocation();
  const [at, setAt] = useState(0);
  const recap = q.data?.recap ?? null;
  const slides = useMemo(() => (recap ? storySlides(recap.page, recap.id) : []), [recap]);
  useDocumentTitle(`${periodKey}, your year`);
  const close = useCallback(() => navigate(recapPath("yearly", periodKey)), [navigate, periodKey]);
  const next = useCallback(() => setAt((i) => Math.min(slides.length - 1, i + 1)), [slides.length]);
  const back = useCallback(() => setAt((i) => Math.max(0, i - 1)), []);
  const slide = slides[at];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        next();
      } else if (e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, next, back]);

  const tap = (e: MouseEvent<HTMLDivElement>) => {
    if (slide?.key === "guess") return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (e.clientX - rect.left < rect.width * 0.3) back();
    else next();
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={`${periodKey}, your year in music`} className="fixed inset-0 z-50 flex justify-center bg-page pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="flex h-dvh w-full max-w-[520px] flex-col px-5">
        <header className="flex items-center gap-3 py-3">
          <ol aria-label={`Screen ${at + 1} of ${slides.length || 1}`} className="flex flex-1 gap-1">
            {(slides.length ? slides : [null]).map((s, i) => (
              <li key={s?.key ?? i} className="h-1 flex-1 overflow-hidden rounded-full bg-fill">
                <span className={cx("block h-full bg-primary transition-[width] duration-(--dur-move) ease-(--ease-move)", i <= at ? "w-full" : "w-0")} />
              </li>
            ))}
          </ol>
          <IconButton icon={XIcon} label="Close" variant="ghost" onClick={close} />
        </header>
        {q.isError ? (
          <p className="m-auto text-secondary">This year could not be loaded.</p>
        ) : !slide ? (
          <div aria-busy className="m-auto flex w-full flex-col gap-4">
            <Skeleton className="h-24 w-3/4" />
            <Skeleton className="h-8 w-1/2" />
          </div>
        ) : (
          <div className="relative flex flex-1 cursor-pointer flex-col justify-center gap-5 pb-16 select-none" onClick={tap}>
            <div key={slide.key} aria-live="polite" aria-label={slide.label} className="flex flex-col gap-5">
              {slide.body(next)}
            </div>
            <p className="sr-only">Press the right arrow for the next screen, the left arrow for the one before, Escape to close.</p>
          </div>
        )}
      </div>
    </div>
  );
}
