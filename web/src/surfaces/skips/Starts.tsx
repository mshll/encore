import { useState } from "react";
import { usePlayStarts } from "../../api/queries";
import type { PlayStarts, StartKind } from "../../api/types";
import { DitherBars } from "../../charts/Dither";
import { RateMeter } from "../../charts/RateMeter";
import { periodTick } from "../../charts/ticks";
import { monthSequence } from "../../lib/dates";
import { fmtInt, fmtMonth, fmtMonthLong, fmtPct, START_LABELS } from "../../lib/format";
import { leadInEnd } from "../../lib/leadIn";
import type { Range } from "../../lib/range";
import { useDesktop } from "../../lib/useMedia";
import { cx } from "../../ui/cx";
import { Section, dimWhile } from "../../ui/Page";
import { ChartSkeleton } from "../../ui/Skeleton";
import { EmptyState, ErrorState } from "../../ui/States";

type Line = StartKind | "shuffled";

const KINDS: StartKind[] = ["chosen", "playedOn", "nextBack", "other"];
const LABELS: Record<Line, string> = { ...START_LABELS, shuffled: "On shuffle" };
/** How plays end and how they start stack on one grid: label, meter, share, then the share skipped (starts only). */
export const SKIP_GRID = "grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_2.75rem_4rem] items-center gap-3";

type Month = PlayStarts["months"][number];

function trend(months: Month[], line: Line) {
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const all = monthSequence(months[0]!.month, months.at(-1)!.month);
  const start = leadInEnd(all.map((m) => byMonth.get(m)?.plays ?? 0));
  return {
    rows: all.slice(start).map((month) => ({ month, title: fmtMonth(month), value: Math.round((byMonth.get(month)?.shares[line] ?? 0) * 1000) / 10 })),
    cutFrom: start > 0 ? all[start]! : null,
  };
}

function LineRow({ line, totals, active, onSelect }: { line: Line; totals: PlayStarts["totals"]; active: boolean; onSelect: (line: Line) => void }) {
  const share = totals.shares[line];
  const skipped = line === "shuffled" ? undefined : totals.skipRates[line];
  return (
    <li>
      <button
        type="button"
        aria-pressed={active}
        aria-label={`${LABELS[line]}: ${fmtPct(share)} of plays${skipped === undefined ? "" : `, ${fmtPct(skipped)} of them skipped`}`}
        onClick={() => onSelect(line)}
        className={cx(SKIP_GRID, "-mx-2 h-(--row-h-compact) w-[calc(100%+1rem)] rounded-md px-2 text-left transition-colors duration-150 hover:bg-fill", active && "bg-fill")}
      >
        <span className={cx("truncate", active ? "font-medium text-primary" : "text-secondary")} title={`${fmtInt(totals[line])} plays`}>
          {LABELS[line]}
        </span>
        <RateMeter rate={share ?? 0} />
        <span className="text-right text-secondary tabular">{fmtPct(share)}</span>
        <span className="text-right text-secondary tabular">{skipped === undefined ? null : fmtPct(skipped)}</span>
      </button>
    </li>
  );
}

function StartsBody({ data }: { data: PlayStarts }) {
  const desktop = useDesktop();
  const [line, setLine] = useState<Line>("chosen");
  const { totals, coverage } = data;
  const t = trend(data.months, line);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex max-w-xl flex-col">
        <div className={cx(SKIP_GRID, "pb-1 text-caption text-secondary")} aria-hidden>
          <span />
          <span className="col-span-2 truncate">Share of plays</span>
          <span className="text-right">Skipped</span>
        </div>
        <ul aria-label="How plays start" className="flex flex-col">
          {KINDS.map((kind) => (
            <LineRow key={kind} line={kind} totals={totals} active={line === kind} onSelect={setLine} />
          ))}
        </ul>
        <ul aria-label="Shuffle" className="mt-2 flex flex-col pt-2 hairline-t">
          <LineRow line="shuffled" totals={totals} active={line === "shuffled"} onSelect={setLine} />
        </ul>
      </div>
      <div className="flex flex-col gap-3">
        <DitherBars
          label={`${LABELS[line]}, share of plays each month`}
          rows={t.rows}
          xKey="month"
          tipLabel="title"
          valueKey="value"
          valueLabel={LABELS[line]}
          xFormat={(p) => periodTick(p, "month")}
          format={(v) => `${Math.round(v)}%`}
          table={{ format: (v) => String(Math.round(v)), unit: "%" }}
          height={desktop ? 160 : 120}
        />
        {t.cutFrom && <p className="text-caption text-secondary">Starts {fmtMonthLong(t.cutFrom)}; the quiet months before it are left out.</p>}
      </div>
      {coverage.share !== null && coverage.share < 0.98 && (
        <p className="text-caption text-secondary">
          Counts {fmtInt(coverage.counted)} of {fmtInt(coverage.plays)} plays: only the Spotify export records how a play started.
        </p>
      )}
    </div>
  );
}

export function StartsSection({ range }: { range: Range }) {
  const q = usePlayStarts(range);
  return (
    <Section title="How plays start" labelledBy="skips-starts">
      {q.isError ? (
        <ErrorState size="inline" error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <ChartSkeleton className="h-[248px]" />
      ) : q.data.totals.plays === 0 ? (
        <EmptyState size="inline" title="No play in this range records how it started" description="Start reasons come from the Spotify export. Pick a range it covers." />
      ) : (
        <div className={dimWhile(q.isPlaceholderData)}>
          <StartsBody data={q.data} />
        </div>
      )}
    </Section>
  );
}
