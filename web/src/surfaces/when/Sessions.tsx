import { useSessionHabits } from "../../api/queries";
import { FactRow, InlineColumns } from "../../charts/Inline";
import { fmtDay, fmtHour, fmtOne } from "../../lib/format";
import { fmtMinutes, plural } from "../../lib/insights";
import type { Range } from "../../lib/range";
import { cx } from "../../ui/cx";
import { Section, dimWhile } from "../../ui/Page";
import { Skeleton } from "../../ui/Skeleton";
import { ErrorState } from "../../ui/States";

export function SessionsSection({ range }: { range: Range }) {
  const q = useSessionHabits(range);
  if (q.data && q.data.count === 0) return null;
  return (
    <Section title="Sessions" description={q.data && `A session ends after ${q.data.gapMinutes} minutes with nothing playing.`} labelledBy="when-sessions">
      {q.isError ? (
        <ErrorState size="inline" error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <div aria-busy className="flex flex-col gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-5 w-full" />
          ))}
        </div>
      ) : (
        <div className={cx("flex flex-col gap-3", dimWhile(q.isPlaceholderData))}>
          <FactRow label="Average length" figure={fmtMinutes(q.data.averageMinutes ?? 0)}>
            <span className="text-secondary">{plural(q.data.count, "session", "sessions")}</span>
          </FactRow>
          <FactRow label="A day with music" figure={`${fmtOne(q.data.perDay ?? 0)} sessions`}>
            <span className="text-secondary">Over {plural(q.data.days, "day", "days")}</span>
          </FactRow>
          {q.data.usualStart !== null && (
            <FactRow
              label="Usually starts"
              figure={fmtHour(q.data.usualStart)}
              mark={<InlineColumns values={q.data.startHours} mark={q.data.usualStart} bars={24} label={`Sessions started in each hour; the most from ${fmtHour(q.data.usualStart)}`} />}
            />
          )}
          {q.data.longest && (
            <FactRow label="Longest" figure={fmtMinutes(q.data.longest.minutes)}>
              <span className="text-secondary">
                {fmtDay(q.data.longest.day)}, {plural(q.data.longest.plays, "play", "plays")}
              </span>
            </FactRow>
          )}
        </div>
      )}
    </Section>
  );
}
