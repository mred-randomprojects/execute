import type { Task } from "../types";
import { deferralBadges } from "../store/deferral";

/**
 * "carried 3×" / "postponed 5×" chips — a task's deferral ledger, rendered
 * wherever the task is.
 *
 * Deliberately not confined to the task review. The counters existed before this
 * component and were only ever shown *inside the old morning gate*, the one moment
 * you already know the task is overdue; seeing "postponed 6×" in the middle of
 * an ordinary Today list is what actually changes a decision. See
 * {@link deferralBadges} for which counts qualify and when the tone escalates.
 */
export function DeferralBadges({
  task,
  className = "",
  loudOnly = false,
}: {
  task: Task;
  className?: string;
  /** Only the escalated chips: a phone row has no room for the quiet ones (the sheet shows them). */
  loudOnly?: boolean;
}) {
  const badges = deferralBadges(task).filter((b) => !loudOnly || b.tone === "loud");
  if (badges.length === 0) return null;
  return (
    <>
      {badges.map((b) => (
        <span
          key={b.kind}
          title={b.title}
          className={[
            "mono shrink-0 rounded-sm border px-1.5 py-[1px] text-[10px]",
            b.tone === "loud"
              ? "border-bad/40 text-bad"
              : "border-line-strong text-ink-faint",
            className,
          ].join(" ")}
        >
          {b.label}
        </span>
      ))}
    </>
  );
}
