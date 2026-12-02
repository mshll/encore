import { useState, type ReactNode } from "react";
import type { Skips } from "../../api/types";
import { artistPath, songPath } from "../../app/paths";
import { fmtInt } from "../../lib/format";
import { Button } from "../../ui/Button";
import { SIDE_COLUMNS, Section } from "../../ui/Page";
import { Row, RowList } from "../../ui/Rows";
import { EmptyState } from "../../ui/States";

const SHOWN = 10;

function Shortlist<T>({ items, label, empty, actions, render }: { items: T[]; label: string; empty: string; actions?: boolean; render: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return <EmptyState size="inline" title={empty} />;
  return (
    <div className="flex flex-col gap-2">
      <RowList label={label} actions={actions}>{(all ? items : items.slice(0, SHOWN)).map(render)}</RowList>
      {!all && items.length > SHOWN && (
        <Button variant="ghost" className="-ml-3 self-start" onClick={() => setAll(true)}>
          Show more
        </Button>
      )}
    </div>
  );
}

function PlayedThrough({ through, plays }: { through: number; plays: number }) {
  return (
    <span className="flex flex-col items-end">
      <span>
        {fmtInt(through)} of {fmtInt(plays)}
      </span>
      <span className="text-caption text-secondary">played through</span>
    </span>
  );
}

export function SkipLists({ data }: { data: Skips }) {
  const floor = `At least ${fmtInt(data.minPlays)} plays with a known ending`;
  return (
    <>
      <Section title="Often moved on from" description={`${floor}, by share skipped.`} labelledBy="skips-moved-on">
        <div className={SIDE_COLUMNS}>
          <div className="flex min-w-0 flex-col gap-2">
            <h3 className="font-medium text-secondary">Songs</h3>
            <Shortlist
              items={data.mostSkippedTracks}
              label="Songs often moved on from"
              empty={`No song has ${fmtInt(data.minPlays)} plays with a known ending`}
              render={(s) => (
                <Row
                  key={s.songKey}
                  to={songPath(s.songKey)}
                  title={s.name}
                  subtitle={`${s.artist} · ${fmtInt(s.skips)} skipped`}
                  art={{ src: s.albumArtUrl, kind: "song" }}
                  wideValue
                  value={<PlayedThrough through={s.playedThrough} plays={s.plays} />}
                  song={{ uri: s.uri, name: s.name, songKey: s.songKey, artist: s.artist }}
                />
              )}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <h3 className="font-medium text-secondary">Artists</h3>
            <Shortlist
              items={data.mostSkippedArtists}
              label="Artists often moved on from"
              actions
              empty={`No artist has ${fmtInt(data.minPlays)} plays with a known ending`}
              render={(a) => (
                <Row
                  key={a.artist}
                  to={artistPath(a.artist)}
                  title={a.artist}
                  subtitle={`${fmtInt(a.skips)} skipped`}
                  art={{ src: a.imageUrl, kind: "artist" }}
                  wideValue
                  value={<PlayedThrough through={a.playedThrough} plays={a.plays} />}
                />
              )}
            />
          </div>
        </div>
      </Section>
      <Section title="Never skipped" description={`${floor}, most played first.`} labelledBy="skips-never">
        <div className={SIDE_COLUMNS}>
          <div className="min-w-0">
            <Shortlist
              items={data.neverSkipped}
              label="Songs never skipped"
              empty={`Every song with ${fmtInt(data.minPlays)} plays or more was skipped at least once`}
              render={(s) => (
                <Row
                  key={s.songKey}
                  to={songPath(s.songKey)}
                  title={s.name}
                  subtitle={s.artist}
                  art={{ src: s.albumArtUrl, kind: "song" }}
                  wideValue
                  value={<PlayedThrough through={s.playedThrough} plays={s.plays} />}
                  song={{ uri: s.uri, name: s.name, songKey: s.songKey, artist: s.artist }}
                />
              )}
            />
          </div>
        </div>
      </Section>
    </>
  );
}
