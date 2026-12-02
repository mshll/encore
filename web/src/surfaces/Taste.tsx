import { useMemo, useState, type ReactNode } from "react";
import { useDecades, useEnergy, usePendingTags, useTagSeries, useTimeSeries } from "../api/queries";
import type { Energy, TagSeries } from "../api/types";
import { DitherArea, DitherBars } from "../charts/Dither";
import { DitherMeter } from "../charts/DitherMeter";
import { InlineFact, InlineShare } from "../charts/Inline";
import { periodTick } from "../charts/ticks";
import { monthSequence } from "../lib/dates";
import { fmtHour, fmtHours, fmtInt, fmtMonth, fmtMonthLong, fmtPct } from "../lib/format";
import { leadInEnd } from "../lib/leadIn";
import { useRange, type Range } from "../lib/range";
import { tagLabel } from "../lib/tags";
import { useDesktop } from "../lib/useMedia";
import { cx } from "../ui/cx";
import { WaveformIcon } from "../ui/icons";
import { SECTIONS, SIDE_COLUMNS, Section, dimWhile } from "../ui/Page";
import { RangePicker } from "../ui/RangePicker";
import { Segmented } from "../ui/Segmented";
import { ChartSkeleton, Skeleton } from "../ui/Skeleton";
import { EmptyState, ErrorState } from "../ui/States";
import { PatternsFrame } from "./PatternsFrame";
import { VarietyAndSeasons } from "./taste/Variety";

type Kind = "genres" | "moods";

const TAGS = 8;
const pct = (v: number) => `${Math.round(v)}%`;

function TagList({ data, selected, onSelect, kind }: { data: TagSeries; selected: string; onSelect: (tag: string) => void; kind: Kind }) {
  const tagged = data.coverage.hoursTagged || 1;
  const top = data.totals.slice(0, TAGS);
  const max = top[0]?.hours || 1;
  return (
    <ul aria-label={kind === "genres" ? "Genres" : "Moods"} className="flex flex-col">
      {top.map((t) => {
        const active = t.value === selected;
        return (
          <li key={t.value}>
            <button
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(t.value)}
              className={cx(
                "-mx-2 grid h-(--row-h-compact) w-[calc(100%+1rem)] grid-cols-[minmax(0,7rem)_minmax(0,1fr)_3rem] items-center gap-3 rounded-md px-2 text-left transition-colors duration-150 hover:bg-fill",
                active && "bg-fill",
              )}
            >
              <span className={cx("truncate", active ? "font-medium text-primary" : "text-secondary")}>{tagLabel(t.value)}</span>
              <DitherMeter share={t.hours / max} />
              <span className="text-right text-secondary tabular">{fmtPct(t.hours / tagged)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function TagTrend({ data, tag, range }: { data: TagSeries; tag: string; range: Range }) {
  const months = useTimeSeries(range, "month");
  const trend = useMemo(() => {
    const periods = data.series.map((p) => p.period).sort();
    if (!months.data || periods.length === 0) return null;
    const totals = new Map(months.data.points.map((p) => [p.period, p.hours]));
    const hours = new Map(data.series.filter((p) => p.value === tag).map((p) => [p.period, p.hours]));
    const all = monthSequence(periods[0]!, periods[periods.length - 1]!);
    const start = leadInEnd(all.map((m) => totals.get(m) ?? 0));
    const rows = all.slice(start).map((m) => {
      const total = totals.get(m) ?? 0;
      return { month: m, title: fmtMonth(m), share: total > 0 ? Math.round(((hours.get(m) ?? 0) / total) * 1000) / 10 : 0 };
    });
    return { rows, from: start > 0 ? all[start]! : null };
  }, [data, tag, months.data]);
  if (months.isError) return <ErrorState size="inline" error={months.error} onRetry={() => months.refetch()} />;
  if (!months.data) return <ChartSkeleton className="h-60" />;
  if (!trend) return null;
  return (
    <>
      <DitherArea
        label={`Share of listening hours tagged ${tagLabel(tag)}, by month`}
        rows={trend.rows}
        xKey="month"
        tipLabel="title"
        valueKey="share"
        valueLabel={tagLabel(tag)}
        xFormat={(m) => periodTick(m, "month")}
        format={pct}
        table={{ format: (v) => String(Math.round(v)), unit: "%" }}
      />
      {trend.from && <p className="text-caption text-secondary">Starts {fmtMonthLong(trend.from)}; the quiet months before it are left out.</p>}
    </>
  );
}

const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}`;

function standoutLine(hours: Energy["hours"]): string {
  const out = hours.filter((h) => h.standsOut);
  const high = out.filter((h) => h.difference! > 0).sort((a, b) => b.difference! - a.difference!)[0];
  const low = out.filter((h) => h.difference! < 0).sort((a, b) => a.difference! - b.difference!)[0];
  const parts = [
    high && `more intense than usual around ${fmtHour(high.hour)} (${signed(high.difference!)})`,
    low && `calmer around ${fmtHour(low.hour)} (${signed(low.difference!)})`,
  ].filter(Boolean);
  const line = parts.join(", ");
  return `${line.charAt(0).toUpperCase()}${line.slice(1)}.`;
}

function EnergyByHour({ range }: { range: Range }) {
  const q = useEnergy(range);
  if (q.isError) return <ErrorState size="inline" error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <ChartSkeleton className="h-52" />;
  const { verdict, average, hours, rules } = q.data;
  if (verdict === "unknown" || average === null) return null;
  if (verdict === "level")
    return (
      <Section title="Energy through the day" description={`Level all day: no hour stands apart from your average of ${average.toFixed(1)} of 5.`}>
        {null}
      </Section>
    );
  const judged = hours.filter((h) => h.difference !== null);
  const reach = Math.max(rules.minDifference, Math.ceil(Math.max(...judged.map((h) => Math.abs(h.difference!))) * 10) / 10);
  const rows = judged.map((h) => ({ hour: h.hour, title: fmtHour(h.hour), difference: h.difference! }));
  return (
    <Section title="Energy through the day" description={standoutLine(hours)}>
      <DitherBars
        label={`Song energy by hour against your average of ${average.toFixed(1)} of 5, hours with listens on ${rules.minDays} days or more`}
        rows={rows}
        xKey="hour"
        tipLabel="title"
        valueKey="difference"
        valueLabel="Against your average"
        xHeading="Hour"
        xFormat={(h) => fmtHour(Number(h))}
        format={signed}
        yDomain={[-reach, reach]}
        height={180}
      />
    </Section>
  );
}

function Decades({ range }: { range: Range }) {
  const q = useDecades(range);
  const desktop = useDesktop();
  if (q.isError) return <ErrorState size="inline" error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <ChartSkeleton className="h-52" />;
  const { decades, listeningAge, coverage } = q.data;
  if (listeningAge === null || coverage.share === null) return null;
  const peak = decades.reduce((a, b) => ((b.share ?? 0) > (a.share ?? 0) ? b : a));
  return (
    <Section title="Release decades" description={`The ${peak.decade}s hold ${fmtPct(peak.share)} of your listening to dated songs.`} labelledBy="taste-decades">
      <InlineFact label="Listening age" figure={String(listeningAge)}>
        <span className="text-secondary">the median release year of what you played, weighted by time listened</span>
      </InlineFact>
      <DitherBars
        label="Share of listening by release decade"
        rows={decades.map((d) => ({ decade: `${d.decade}s`, title: `${d.decade}s`, share: Math.round((d.share ?? 0) * 1000) / 10 }))}
        xKey="decade"
        tipLabel="title"
        valueKey="share"
        valueLabel="Share"
        xFormat={(d) => (desktop ? d : `’${d.slice(2)}`)}
        maxTicks={decades.length}
        format={pct}
        table={{ format: (v) => String(Math.round(v)), unit: "%" }}
        height={desktop ? 180 : 140}
      />
      {coverage.share < 0.98 && <p className="text-caption text-secondary">Release dates cover {fmtPct(coverage.share)} of listening hours in this range.</p>}
    </Section>
  );
}

function Untagged() {
  const pending = usePendingTags();
  const count = pending.data?.total;
  return (
    <EmptyState
      size="section"
      icon={WaveformIcon}
      title="No songs tagged yet"
      description={`${count ? `${fmtInt(count)} played songs have no tags. ` : ""}Tag them through the tags API or MCP to see genres, moods and energy here.`}
    />
  );
}

function TasteView({ range }: { range: Range }) {
  const [kind, setKind] = useState<Kind>("genres");
  const [picked, setPicked] = useState<Record<Kind, string | null>>({ genres: null, moods: null });
  const q = useTagSeries(kind, range, "month");

  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data)
    return (
      <div aria-busy className="flex flex-col gap-6">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-5 w-full max-w-md" />
        <div className={SIDE_COLUMNS}>
          <ChartSkeleton className="h-60" />
          <ChartSkeleton className="h-60" />
        </div>
      </div>
    );
  const { coverage, totals } = q.data;
  if (coverage.hoursTotal === 0) return <EmptyState size="section" title="No plays in this range" description="Pick a wider range to see your genres and moods." action={<RangePicker />} />;
  if (!coverage.share || totals.length === 0) return <Untagged />;

  const tag = picked[kind] && totals.some((t) => t.value === picked[kind]) ? picked[kind]! : totals[0]!.value;
  const lead = totals[0]!;
  const noun = kind === "genres" ? "genre" : "mood";

  return (
    <div className={cx(SECTIONS, dimWhile(q.isPlaceholderData))}>
      <div className="flex flex-col gap-5">
        <Segmented<Kind>
          label="Tag kind"
          value={kind}
          onChange={setKind}
          options={[
            { value: "genres", label: "Genres" },
            { value: "moods", label: "Moods" },
          ]}
          className="w-full max-w-60"
        />
        <InlineFact
          label={`Top ${noun}`}
          figure={fmtPct(lead.hours / coverage.hoursTagged)}
          mark={<InlineShare share={lead.hours / coverage.hoursTagged} label={`${tagLabel(lead.value)}: ${fmtPct(lead.hours / coverage.hoursTagged)} of tagged listening`} />}
        >
          {tagLabel(lead.value)}
          <span className="text-secondary">, {fmtHours(lead.hours)} of tagged listening</span>
        </InlineFact>
        <div className={SIDE_COLUMNS}>
          <div className="flex min-w-0 flex-col gap-3 max-lg:order-2">
            <h2 className="text-heading font-medium">{tagLabel(tag)} over time</h2>
            <TagTrend data={q.data} tag={tag} range={range} />
          </div>
          <TagList data={q.data} kind={kind} selected={tag} onSelect={(t) => setPicked((p) => ({ ...p, [kind]: t }))} />
        </div>
        {coverage.share < 0.98 && <p className="text-caption text-secondary">Tags cover {fmtPct(coverage.share)} of listening hours in this range.</p>}
      </div>
      <EnergyByHour range={range} />
    </div>
  );
}

export function Taste(): ReactNode {
  const { range } = useRange();
  return (
    <PatternsFrame icon={WaveformIcon} firstUse="Once plays come in and songs are tagged, this shows your genres, moods and energy over time.">
      <div className={SECTIONS}>
        <TasteView range={range} />
        <Decades range={range} />
        <VarietyAndSeasons range={range} />
      </div>
    </PatternsFrame>
  );
}
