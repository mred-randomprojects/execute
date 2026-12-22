import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Habit, HabitId, HabitMark, HabitMeasure, ISODate } from "../types";
import {
  cadenceLabel,
  everyLabel,
  formatValue,
  kpiEditText,
  kpiSummary,
  loggedInPeriod,
  rangeLabel,
  valueOn,
  habitStart,
  notedDays,
  noteOn,
  markOn,
  nudge,
  recentDays,
  streak,
  streakLabel,
  strength,
  weekProgress,
  nextMark,
} from "../store/habits";
import { MONTH_SHORT, WEEKDAY_SHORT, addDays, formatLong, isoWeekday } from "../store/dates";
import { NO_SPELLCHECK } from "../ui/noSpellcheck";
import { KpiValueInput } from "../components/KpiValueInput";
import { HabitTrendPanel } from "../components/HabitTrendChart";
import { useElementWidth } from "../ui/useElementWidth";
import type { TrendRange } from "../store/habitTrend";

/**
 * How many days the check-in strip shows (and ←/→ can reach) before the view
 * has measured itself: two weeks. Measured, it shows as many whole weeks as
 * fit, up to {@link MAX_STRIP_WEEKS} (see stripDaysFor).
 */
export const HABIT_STRIP_DAYS = 14;
const MAX_STRIP_WEEKS = 8;

/**
 * Past this many active habits the header says so. Not a cap — a nudge. Every
 * habit app that lets you start twelve at once watches you abandon all twelve;
 * the ones that work start with one and add the next when the first is boring.
 */
const PLENTY = 5;

export type HabitField = "name" | "cue" | "category" | "value" | "note";

export interface HabitEditing {
  id: HabitId;
  field: HabitField;
}

// ─── The grid every row shares ───────────────────────────────────────
//
// A habit row, a KPI row and both column heads are the same four slots — a
// lead (the check-in button), the name, the day strip, the trailing numbers —
// at the same widths, so a day sits in the same column on every row whatever
// the row draws in it. Change a width here and every row moves together.

/** One day's column, and the square drawn in it: the same for a habit and a KPI, so their edges line up. */
const DAY_SLOT = 22;
const DAY_BOX = "h-[20px] w-[20px]";
const DAY_GAP = 3;
/** The extra space before each Monday, so the weeks read as weeks. */
const WEEK_GAP = 6;
const LEAD_W = 24;
/** The trailing numbers' slot at its widest (lg); see {@link Trail}. */
const TRAIL_W = 184;
const ROW_GAP = 12;
const ROW_PAD = 24;
/** The name keeps at least this much before the strip grows another week. */
const NAME_MIN = 200;

/**
 * How many days of strip fit a list `width` px wide, the name keeping its
 * room: whole weeks while at least one fits, fewer days on a narrow window
 * (never under three).
 */
function stripDaysFor(width: number): number {
  if (width <= 0) return HABIT_STRIP_DAYS;
  const week = 7 * (DAY_SLOT + DAY_GAP) + WEEK_GAP;
  const room = width - ROW_PAD - LEAD_W - TRAIL_W - 3 * ROW_GAP - NAME_MIN;
  if (room >= week) return 7 * Math.min(MAX_STRIP_WEEKS, Math.floor(room / week));
  return Math.max(3, Math.floor((room + NAME_MIN / 2) / (DAY_SLOT + DAY_GAP)));
}

function Lead({ children }: { children: ReactNode }) {
  return (
    <span className="flex shrink-0 items-center" style={{ width: LEAD_W }}>
      {children}
    </span>
  );
}

function isMonthStart(d: ISODate): boolean {
  return d.endsWith("-01");
}

/** Over a day's column: the month where it starts (and at the strip's edge), the date on Mondays. */
function dateMark(d: ISODate, first: boolean): string {
  if (first || isMonthStart(d)) return MONTH_SHORT[Number(d.slice(5, 7))];
  return isoWeekday(d) === 1 ? String(Number(d.slice(8, 10))) : "";
}

/**
 * The day strip: a gap before each Monday, a line before each 1st
 * (drawn past the slot; the row clips it to its own height). Rows and heads alike.
 */
function DayStrip({ days, children }: { days: ISODate[]; children: (d: ISODate) => ReactNode }) {
  return (
    <div className="flex shrink-0 items-center" style={{ gap: DAY_GAP }}>
      {days.map((d, i) => (
        <span
          key={d}
          className="relative flex justify-center"
          style={{ width: DAY_SLOT, marginLeft: i > 0 && isoWeekday(d) === 1 ? WEEK_GAP : 0 }}
        >
          {i > 0 && isMonthStart(d) && (
            <span aria-hidden="true" className="pointer-events-none absolute -inset-y-24 -left-[2px] w-px bg-line-strong" />
          )}
          {children(d)}
        </span>
      ))}
    </div>
  );
}

/** The trailing numbers: one width for every row, right-aligned inside it. */
function Trail({ children }: { children: ReactNode }) {
  return <div className="flex w-[132px] shrink-0 items-center justify-end gap-3 lg:w-[184px]">{children}</div>;
}

/** A column head: months, Mondays' dates and weekday letters over the rows' own slots. Stays put while the rows scroll. */
function ColumnHead({
  days,
  today,
  label,
  trail,
  className = "",
}: {
  days: ISODate[];
  today: ISODate;
  label: ReactNode;
  trail: ReactNode;
  className?: string;
}) {
  return (
    <div className={`sticky top-0 z-10 mb-1 flex shrink-0 items-end gap-3 overflow-hidden bg-bg px-3 pb-1 text-[10px] text-ink-faint ${className}`}>
      {/* No lead slot: a section's heading starts at the row's left edge, like every other heading. */}
      <span className="min-w-0 flex-1">{label}</span>
      <div className="mono" aria-hidden="true">
        <DayStrip days={days}>
          {(d) => (
            <span className="flex flex-col items-center gap-1 leading-none" title={formatLong(d)}>
              <span className={`h-[10px] whitespace-nowrap ${d === days[0] || isMonthStart(d) ? "font-semibold text-ink" : ""}`}>
                {dateMark(d, d === days[0])}
              </span>
              <span className={d === today ? "text-accent" : ""}>{WEEKDAY_SHORT[isoWeekday(d)][0]}</span>
            </span>
          )}
        </DayStrip>
      </div>
      <Trail>{trail}</Trail>
    </div>
  );
}

/** A row's frame: the focus bar, the click target, the keep-in-view scroll. */
function RowFrame({
  rowRef,
  focused,
  archived,
  onSelect,
  children,
}: {
  rowRef: RefObject<HTMLDivElement>;
  focused: boolean;
  archived: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <div
      ref={rowRef}
      onClick={onSelect}
      className={[
        "relative flex shrink-0 scroll-mt-10 flex-col overflow-hidden rounded px-3 py-2.5 select-none",
        focused ? "bg-surface-2" : "cursor-default hover:bg-surface-2/60",
        archived ? "opacity-60" : "",
      ].join(" ")}
    >
      {focused && <span className="absolute left-0 top-2 bottom-2 w-[2px] bg-accent" />}
      <div className="flex items-center gap-3">{children}</div>
    </div>
  );
}

/**
 * One day in the strip. Click cycles: unlogged → done → not today → rest day →
 * unlogged. Not today scores like unlogged, but its × is plain to see: looking
 * back, "I didn't" and "I forgot to log" have to read as different answers.
 */
function DayCell({
  date,
  mark,
  note,
  beforeStart,
  isToday,
  isCursor,
  onClick,
}: {
  date: ISODate;
  mark: HabitMark | null;
  note: string;
  beforeStart: boolean;
  isToday: boolean;
  isCursor: boolean;
  onClick: () => void;
}) {
  const state =
    mark === "done"
      ? "done"
      : mark === "skip"
        ? "rest day"
        : mark === "missed"
          ? "not done"
          : beforeStart
            ? "before this habit"
            : isToday
              ? "open"
              : "not logged";
  return (
    <button
      tabIndex={-1}
      onClick={(e) => {
        e.stopPropagation();
        e.currentTarget.blur();
        onClick();
      }}
      title={`${formatLong(date)} — ${state}${note === "" ? "" : `\n${note}`}`}
      aria-label={`${formatLong(date)}: ${state}${note === "" ? "" : `, note: ${note}`}`}
      className={[
        `relative grid ${DAY_BOX} shrink-0 place-items-center rounded-none text-[9px] leading-none transition-colors`,
        mark === "done"
          ? "bg-accent"
          : mark === "skip"
            ? "bg-surface-3 text-ink-faint"
            : mark === "missed"
              ? "border border-line-strong text-ink-soft"
              : beforeStart
              ? "border border-dashed border-line opacity-50"
              : isToday
                ? "border border-accent"
                : "border border-line-strong",
        isCursor ? "outline outline-2 outline-offset-1 outline-ink" : "",
      ].join(" ")}
    >
      {mark === "skip" ? "–" : mark === "missed" ? <span className="text-[11px] font-semibold">×</span> : null}
      {note !== "" && <NoteDot />}
    </button>
  );
}

/** A day that carries a note: a dot on the cell's corner. */
function NoteDot() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute -right-[2px] -top-[2px] h-[5px] w-[5px] rounded-full bg-ink-soft ring-1 ring-bg"
    />
  );
}

/** "Today", "Yesterday", or the long date. */
function dayWord(d: ISODate, today: ISODate): string {
  if (d === today) return "Today";
  if (d === addDays(today, -1)) return "Yesterday";
  return formatLong(d);
}

/** Earlier notes shown before asking for the rest. */
const NOTES_SHOWN = 3;

/**
 * The picked day's note (or the way to write one) and the last few others,
 * newest first; the whole diary of the habit is one click away. Keyed by
 * habit, so each one starts folded.
 */
function DayNotes({
  habit,
  today,
  day,
  editing,
  onEdit,
  onCommit,
}: {
  habit: Habit;
  today: ISODate;
  day: ISODate;
  editing: boolean;
  onEdit: () => void;
  onCommit: (value: string) => void;
}) {
  const note = noteOn(habit, day);
  const [showAll, setShowAll] = useState(false);
  const others = notedDays(habit).filter((d) => d !== day);
  const shown = showAll ? others : others.slice(0, NOTES_SHOWN);
  const hidden = others.length - NOTES_SHOWN;
  return (
    <div className="flex flex-col gap-3 text-[12px]">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-ink-soft">{dayWord(day, today)}</span>
        {editing ? (
          <span className="min-w-0 text-ink">
            <InlineInput
              initial={note}
              placeholder="A line about the day — “Steamed broccoli!”"
              onCommit={onCommit}
            />
          </span>
        ) : note === "" ? (
          <button
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              e.currentTarget.blur();
              onEdit();
            }}
            className="text-left text-ink-faint hover:text-ink-soft"
          >
            Add a note <span className="kbd ml-1">c</span>
          </button>
        ) : (
          <span className="min-w-0 whitespace-pre-wrap break-words text-ink" onDoubleClick={onEdit}>
            {note}
          </span>
        )}
      </div>
      {others.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Earlier notes">
          {shown.map((d) => (
            <li key={d} className="flex min-w-0 flex-col gap-0.5">
              <span className="text-ink-faint">{dayWord(d, today)}</span>
              <span className="min-w-0 whitespace-pre-wrap break-words text-ink-soft">{habit.notes[d]}</span>
            </li>
          ))}
        </ul>
      )}
      {hidden > 0 && (
        <button
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            setShowAll(!showAll);
          }}
          className="self-start text-ink-faint hover:text-ink-soft"
        >
          {showAll ? "Show fewer" : `${hidden} older ${hidden === 1 ? "note" : "notes"}`}
        </button>
      )}
    </div>
  );
}

/**
 * The right sidebar: what doesn't fit on one line of the focused row — the
 * KPI's value being typed and the habit's notes. The rows keep one height;
 * only this column fills up, and it scrolls on its own.
 */
function HabitAside({
  habit,
  today,
  day,
  editing,
  onEdit,
  onCommit,
  onValue,
}: {
  habit: Habit | null;
  today: ISODate;
  day: ISODate;
  editing: HabitField | null;
  onEdit: (field: HabitField) => void;
  onCommit: (field: HabitField, value: string, then: HabitField | null) => void;
  onValue: (date: ISODate, value: number | null) => void;
}) {
  return (
    <aside
      aria-label="Habit notes"
      className="w-[220px] shrink-0 overflow-auto border-l border-line pl-4 lg:w-[280px] lg:pl-5 xl:w-[320px]"
    >
      {habit == null ? (
        <div className="text-[12px] text-ink-faint">Pick a habit to read its notes.</div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="eyebrow">{habit.measure != null && editing === "value" ? "Value & notes" : "Notes"}</div>
          {habit.measure != null && editing === "value" && (
            <div className="flex flex-col gap-1 text-[12px] text-ink-soft">
              <span>{day === today ? "Today" : formatLong(day)}:</span>
              <KpiValueInput
                measure={habit.measure}
                value={valueOn(habit, day)}
                autoFocus
                onCommit={(v) => onValue(day, v)}
                onCancel={() => onCommit("value", "", null)}
              />
            </div>
          )}
          <DayNotes
            key={habit.id}
            habit={habit}
            today={today}
            day={day}
            editing={editing === "note"}
            onEdit={() => onEdit("note")}
            onCommit={(v) => onCommit("note", v, null)}
          />
        </div>
      )}
    </aside>
  );
}

function StrengthMeter({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  return (
    <span className="flex w-[32px] shrink-0 items-center gap-1.5 lg:w-[84px]" title={`Strength ${pct}% — forgiving: a miss dents it, it doesn't reset it`}>
      <span className="hidden h-[4px] flex-1 overflow-hidden rounded-full bg-surface-3 lg:block">
        <span className="block h-full bg-accent" style={{ width: `${pct}%` }} />
      </span>
      <span className="mono w-[28px] text-right text-[11px] text-ink-soft">{pct}%</span>
    </span>
  );
}

function InlineInput({
  initial,
  placeholder,
  onCommit,
  onTab,
}: {
  initial: string;
  placeholder: string;
  onCommit: (value: string) => void;
  onTab?: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const commit = (v: string) => {
    if (done.current) return;
    done.current = true;
    onCommit(v);
  };
  return (
    <input
      autoFocus
      {...NO_SPELLCHECK}
      value={value}
      placeholder={placeholder}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => commit(value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          commit(value);
        } else if (e.key === "Tab" && onTab != null) {
          e.preventDefault();
          done.current = true;
          onTab(value);
        }
      }}
      className="w-full min-w-0 bg-transparent text-inherit outline-none placeholder:text-ink-faint"
    />
  );
}

function HabitRow({
  habit,
  today,
  days,
  focused,
  cursorDay,
  editing,
  onSelect,
  onSelectDay,
  onMark,
  onCommit,
  onEdit,
}: {
  habit: Habit;
  today: ISODate;
  days: ISODate[];
  focused: boolean;
  cursorDay: ISODate | null;
  editing: HabitField | null;
  onSelect: () => void;
  onSelectDay: (date: ISODate) => void;
  onMark: (date: ISODate, mark: HabitMark | null) => void;
  onCommit: (field: HabitField, value: string, then: HabitField | null) => void;
  onEdit: (field: HabitField) => void;
}) {
  const archived = habit.archivedAt != null;
  const start = habitStart(habit);
  const todayMark = markOn(habit, today);
  const week = weekProgress(habit, today);
  const tip = archived ? null : nudge(habit, today);
  const run = streak(habit, today);
  // Daily is the norm and goes without saying.
  const cadence = [habit.perWeek < 7 ? cadenceLabel(habit.perWeek) : "", archived ? "archived" : ""]
    .filter((s) => s !== "")
    .join(" · ");

  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focused) rowRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [focused, habit.rank]); // ⌥↑/↓ moves the row: keep it in view

  return (
    <RowFrame rowRef={rowRef} focused={focused} archived={archived} onSelect={onSelect}>
      <Lead>
      <button
        tabIndex={-1}
        onClick={(e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          onMark(today, todayMark === "done" ? null : "done");
        }}
        title={todayMark === "done" ? "Done today — click to undo" : "Check in for today"}
        aria-label={`Check in ${habit.name || "habit"} for today`}
        aria-pressed={todayMark === "done"}
        className={[
          "grid h-[18px] w-[18px] shrink-0 place-items-center rounded-sm border text-[12px] leading-none",
          todayMark === "done" ? "border-accent bg-accent text-bg" : "border-line-strong text-transparent hover:border-accent",
        ].join(" ")}
      >
        ✓
      </button>
      </Lead>

      <div className="min-w-0 flex-1">
        <div className="break-words text-[14px] text-ink">
          {editing === "name" ? (
            <InlineInput
              initial={habit.name}
              placeholder="A habit, small enough to do on a bad day"
              onCommit={(v) => onCommit("name", v, null)}
              onTab={(v) => onCommit("name", v, "cue")}
            />
          ) : (
            <span onDoubleClick={() => onEdit("name")}>
              {habit.name === "" ? <span className="text-ink-faint">Untitled habit</span> : habit.name}
            </span>
          )}
        </div>
        <div className={`mt-0.5 min-w-0 text-[12px] text-ink-faint ${editing === "cue" || editing === "category" ? "flex items-center gap-1.5" : "break-words"}`}>
          {editing === "cue" ? (
            <span className="min-w-0 flex-1 italic">
              <InlineInput
                initial={habit.cue}
                placeholder="When? “after my morning coffee”"
                onCommit={(v) => onCommit("cue", v, null)}
              />
            </span>
          ) : editing === "category" ? (
            <span className="min-w-0 flex-1">
              <InlineInput
                initial={habit.category}
                placeholder="Category: “Sprint”, “Morning”… (empty = none)"
                onCommit={(v) => onCommit("category", v, null)}
              />
            </span>
          ) : (
            <>
              {habit.cue !== "" && (
                <>
                  <span className="italic" onDoubleClick={() => onEdit("cue")}>
                    {habit.cue}
                  </span>
                  {(cadence !== "" || tip != null) && " · "}
                </>
              )}
              <span className="whitespace-nowrap">{cadence}</span>
              {tip != null && (
                <>
                  {cadence !== "" && " · "}
                  <span className={tip.tone === "good" ? "text-good" : tip.tone === "warn" ? "text-mid" : ""}>{tip.text}</span>
                </>
              )}
            </>
          )}
        </div>
      </div>

      <DayStrip days={days}>
        {(d) => (
          <DayCell
            date={d}
            mark={markOn(habit, d)}
            note={noteOn(habit, d)}
            beforeStart={d < start}
            isToday={d === today}
            isCursor={focused && cursorDay === d}
            onClick={() => {
              onSelectDay(d);
              onMark(d, nextMark(markOn(habit, d)));
            }}
          />
        )}
      </DayStrip>

      <Trail>
      <span
        className="mono w-[36px] shrink-0 text-right text-[11px] text-ink-soft"
        title="Done this week, of this week's target"
      >
        {week.done}/{week.target}
      </span>
      <StrengthMeter value={strength(habit, today)} />
      <span className="mono w-[40px] shrink-0 whitespace-nowrap text-right text-[11px] text-ink-soft" title={run.unit === "day" ? "Done days in a row — one miss is forgiven, two in a row end it" : "Weeks in a row that met the target"}>
        {streakLabel(run)}
      </span>
      </Trail>
    </RowFrame>
  );
}

/** One KPI day: shaded by where the value sits in the range, the number on it. */
function ValueCell({
  date,
  measure,
  value,
  note,
  beforeStart,
  isToday,
  isCursor,
  onClick,
}: {
  date: ISODate;
  measure: HabitMeasure;
  value: number | null;
  note: string;
  beforeStart: boolean;
  isToday: boolean;
  isCursor: boolean;
  onClick: () => void;
}) {
  const share = value == null ? 0 : (value - measure.min) / (measure.max - measure.min);
  const pct = Math.round(15 + Math.max(0, Math.min(1, share)) * 85);
  const label = value == null ? (beforeStart ? "before this KPI" : "not logged") : formatValue(measure, value);
  return (
    <button
      tabIndex={-1}
      onClick={(e) => {
        e.stopPropagation();
        e.currentTarget.blur();
        onClick();
      }}
      title={`${formatLong(date)} — ${label}${note === "" ? "" : `\n${note}`}`}
      aria-label={`${formatLong(date)}: ${label}${note === "" ? "" : `, note: ${note}`}`}
      style={
        value == null
          ? undefined
          : {
              backgroundColor: `color-mix(in srgb, var(--accent) ${pct}%, transparent)`,
              color: pct > 55 ? "var(--bg)" : "var(--ink)",
            }
      }
      className={[
        `mono relative grid ${DAY_BOX} shrink-0 place-items-center rounded-none text-[9px] leading-none transition-colors`,
        value != null
          ? ""
          : beforeStart
            ? "border border-dashed border-line opacity-50"
            : isToday
              ? "border border-accent"
              : "border border-line-strong",
        isCursor ? "outline outline-2 outline-offset-1 outline-ink" : "",
      ].join(" ")}
    >
      {value == null ? null : formatValue(measure, value)}
      {note !== "" && <NoteDot />}
    </button>
  );
}

function KpiRow({
  habit,
  measure,
  today,
  days,
  focused,
  cursorDay,
  editing,
  onSelect,
  onSelectDay,
  onCommit,
  onEdit,
}: {
  habit: Habit;
  measure: HabitMeasure;
  today: ISODate;
  days: ISODate[];
  focused: boolean;
  cursorDay: ISODate;
  editing: HabitField | null;
  onSelect: () => void;
  onSelectDay: (date: ISODate) => void;
  onCommit: (field: HabitField, value: string, then: HabitField | null) => void;
  onEdit: (field: HabitField) => void;
}) {
  const archived = habit.archivedAt != null;
  const start = habitStart(habit);
  const summary = kpiSummary(habit, today);
  const todayValue = valueOn(habit, today);
  const periodDone = loggedInPeriod(habit, today) != null;
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focused) rowRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [focused, habit.rank]); // ⌥↑/↓ moves the row: keep it in view

  return (
    <RowFrame rowRef={rowRef} focused={focused} archived={archived} onSelect={onSelect}>
      <Lead>
        <button
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            onSelectDay(today);
            onEdit("value");
          }}
          title={todayValue == null ? "Log today’s value" : `Today: ${formatValue(measure, todayValue)} — click to change`}
          aria-label={`Log ${habit.name || "KPI"} for today`}
          className={[
            "mono grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-sm border px-0.5 text-[10px] leading-none",
            todayValue != null ? "border-accent bg-accent text-bg" : "border-line-strong text-ink-faint hover:border-accent",
          ].join(" ")}
        >
          {todayValue == null ? "#" : formatValue(measure, todayValue)}
        </button>
      </Lead>

        <div className="min-w-0 flex-1">
          <div className="break-words text-[14px] text-ink">
            {editing === "name" ? (
              <InlineInput
                initial={kpiEditText(habit.name, measure)}
                placeholder="What to measure — a range and “weekly”/“monthly” can follow: “Dizzy spells 0-3+”"
                onCommit={(v) => onCommit("name", v, null)}
                onTab={(v) => onCommit("name", v, "cue")}
              />
            ) : (
              <span onDoubleClick={() => onEdit("name")}>
                {habit.name === "" ? <span className="text-ink-faint">Untitled KPI</span> : habit.name}
              </span>
            )}
          </div>
          <div className={`mt-0.5 min-w-0 text-[12px] text-ink-faint ${editing === "cue" || editing === "category" ? "flex items-center gap-1.5" : "break-words"}`}>
            {editing === "cue" ? (
              <span className="min-w-0 flex-1 italic">
                <InlineInput
                  initial={habit.cue}
                  placeholder="When to log it? “at dinner”"
                  onCommit={(v) => onCommit("cue", v, null)}
                />
              </span>
            ) : editing === "category" ? (
              <span className="min-w-0 flex-1">
                <InlineInput
                  initial={habit.category}
                  placeholder="Category: “Sprint”, “Health”… (empty = none)"
                  onCommit={(v) => onCommit("category", v, null)}
                />
              </span>
            ) : (
              <>
                {habit.cue !== "" && (
                  <>
                    <span className="italic" onDoubleClick={() => onEdit("cue")}>
                      {habit.cue}
                    </span>
                    {" · "}
                  </>
                )}
                <span className="mono whitespace-nowrap">{rangeLabel(measure)}</span>
                {measure.every !== "day" && <span className="whitespace-nowrap"> · {everyLabel(measure.every)}</span>}
                {archived && " · archived"}
                {!archived && measure.every !== "day" && (
                  <span className={periodDone ? "text-good" : ""}>
                    {" · "}
                    {periodDone ? `logged this ${measure.every}` : `not logged this ${measure.every} yet`}
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        <DayStrip days={days}>
          {(d) => (
            <ValueCell
              date={d}
              measure={measure}
              value={valueOn(habit, d)}
              note={noteOn(habit, d)}
              beforeStart={d < start}
              isToday={d === today}
              isCursor={focused && cursorDay === d}
              onClick={() => {
                onSelectDay(d);
                onEdit("value");
              }}
            />
          )}
        </DayStrip>

        <Trail>
        <span className="mono w-[32px] shrink-0 text-right text-[11px] text-ink-soft lg:w-[84px]" title={summary.title}>
          {summary.main}
        </span>
        <span className="mono w-[40px] shrink-0 whitespace-nowrap text-right text-[11px] text-ink-soft" title={summary.title}>
          {summary.aside}
        </span>
        </Trail>
    </RowFrame>
  );
}

/**
 * Habits: the things you keep rather than finish. A list, a two-week strip per
 * habit, and one key to check in — the whole loop is meant to take seconds,
 * because the cost of logging is the first thing that kills a habit tracker.
 */
export function HabitsView({
  habits,
  today,
  cursorId,
  dayOffset,
  editing,
  onSelect,
  onSelectDay,
  onMark,
  onCommit,
  onEdit,
  onNew,
  onNewKpi,
  onValue,
  trendRange,
  onTrendRange,
  onStripDays,
  archivedCount,
  showArchived,
  onToggleArchived,
}: {
  /** Active habits, then active KPIs, then the archive — the order the cursor walks. */
  habits: Habit[];
  today: ISODate;
  cursorId: HabitId | null;
  /** Days back from today the day cursor sits on (0 = today). */
  dayOffset: number;
  editing: HabitEditing | null;
  onSelect: (id: HabitId) => void;
  onSelectDay: (id: HabitId, date: ISODate) => void;
  onMark: (id: HabitId, date: ISODate, mark: HabitMark | null) => void;
  onCommit: (id: HabitId, field: HabitField, value: string, then: HabitField | null) => void;
  onEdit: (id: HabitId, field: HabitField) => void;
  onNew: () => void;
  onNewKpi: () => void;
  onValue: (id: HabitId, date: ISODate, value: number | null) => void;
  trendRange: TrendRange;
  onTrendRange: (r: TrendRange) => void;
  /** How many days the strip shows now that it has measured itself — what ←/→ can reach. */
  onStripDays: (n: number) => void;
  /** Archived rows are folded away by default; `habits` only carries them when unfolded. */
  archivedCount: number;
  showArchived: boolean;
  onToggleArchived: () => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const stripDays = stripDaysFor(useElementWidth(listRef));
  useEffect(() => onStripDays(stripDays), [stripDays, onStripDays]);
  const days = recentDays(today, stripDays);
  const cursorDay = days[days.length - 1 - dayOffset] ?? today;
  const focused = habits.find((h) => h.id === cursorId) ?? null;
  const active = habits.filter((h) => h.archivedAt == null && h.measure == null);
  const kpis = habits.filter((h) => h.archivedAt == null && h.measure != null);
  const kpisAllDaily = kpis.every((h) => h.measure?.every === "day");
  const archived = habits.filter((h) => h.archivedAt != null);
  const doneToday = active.filter((h) => markOn(h, today) === "done").length;
  const kpisLogged = kpis.filter((h) => loggedInPeriod(h, today) != null).length;

  // v26: a heading over each category's rows. Uncategorized rows come first
  // (the sort puts them there) and need none. Neither does a category of one:
  // a heading over a single row groups nothing and reads as a stray subtitle.
  const grouped = (list: Habit[]) =>
    list.map((h, i) => {
      const heading = h.category !== "" && list[i - 1]?.category !== h.category && list[i + 1]?.category === h.category;
      return heading ? (
        <Fragment key={`${h.id}-group`}>
          <div className={["eyebrow mb-1 px-3", i === 0 ? "mt-1" : "mt-4"].join(" ")}>{h.category}</div>
          {row(h)}
        </Fragment>
      ) : (
        row(h)
      );
    });

  const row = (h: Habit) =>
    h.measure != null ? (
      <KpiRow
        key={h.id}
        habit={h}
        measure={h.measure}
        today={today}
        days={days}
        focused={h.id === cursorId}
        cursorDay={cursorDay}
        editing={editing?.id === h.id ? editing.field : null}
        onSelect={() => onSelect(h.id)}
        onSelectDay={(d) => onSelectDay(h.id, d)}
        onCommit={(field, value, then) => onCommit(h.id, field, value, then)}
        onEdit={(field) => onEdit(h.id, field)}
      />
    ) : (
    <HabitRow
      key={h.id}
      habit={h}
      today={today}
      days={days}
      focused={h.id === cursorId}
      cursorDay={cursorDay}
      editing={editing?.id === h.id ? editing.field : null}
      onSelect={() => onSelect(h.id)}
      onSelectDay={(d) => onSelectDay(h.id, d)}
      onMark={(d, m) => onMark(h.id, d, m)}
      onCommit={(field, value, then) => onCommit(h.id, field, value, then)}
      onEdit={(field) => onEdit(h.id, field)}
    />
  );

  return (
    <div className="flex h-full w-full flex-col px-6 py-10 lg:px-10">
      <header className="mb-5 flex items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <div className="eyebrow mb-1.5 text-accent">Habits &amp; KPIs</div>
          <h1 className="font-serif text-[32px] font-medium leading-none tracking-tight text-ink">
            {active.length === 0 && kpis.length > 0
              ? kpisLogged === kpis.length
                ? "All measured."
                : `${kpisLogged} of ${kpis.length} measured.`
              : active.length === 0
              ? "Start with one."
              : doneToday === active.length
                ? "All kept today."
                : `${doneToday} of ${active.length} kept today.`}
          </h1>
          <p className="mt-2 max-w-xl text-[14px] text-ink-soft">
            {active.length === 0
              ? "Something small enough to do on your worst day — two minutes is plenty. Grow it once showing up is automatic."
              : active.length > PLENTY
                ? `${active.length} at once is a lot. Habits draw on the same attention — the ones that stick usually arrive one at a time.`
                : "Showing up beats intensity. Miss a day and nothing resets."}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button tabIndex={-1} onClick={onNew} className="shrink-0 rounded-sm border border-line px-2.5 py-1 text-[12px] text-ink-soft hover:border-line-strong hover:text-ink"
            title="New habit (n)"
          >
            New habit <span className="kbd ml-1">n</span>
          </button>
          <button tabIndex={-1} onClick={onNewKpi} className="shrink-0 rounded-sm border border-line px-2.5 py-1 text-[12px] text-ink-soft hover:border-line-strong hover:text-ink"
            title="New KPI — a number to log, not a yes/no (k)"
          >
            New KPI <span className="kbd ml-1">k</span>
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-4 lg:gap-6">
      <div ref={listRef} className="flex min-w-0 flex-1 flex-col overflow-auto">
      {active.length > 0 && (
        <ColumnHead
          days={days}
          today={today}
          label={null}
          trail={
            <>
              <span className="w-[36px] shrink-0 text-right">week</span>
              <span className="w-[32px] shrink-0 text-right lg:w-[84px]">
                <span className="hidden lg:inline">strength</span>
                <span className="lg:hidden" title="strength">str</span>
              </span>
              <span className="w-[40px] shrink-0 text-right">streak</span>
            </>
          }
        />
      )}

      <div className="flex flex-col">
        {habits.length === 0 && archivedCount === 0 ? (
          <div className="rounded-lg border border-dashed border-line px-4 py-10 text-center text-[13px] text-ink-faint">
            Press <span className="kbd">n</span> to add a habit, or <span className="kbd">k</span> for a KPI — a number to
            log each day, like a symptom or a score.
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            {grouped(active)}
            {kpis.length > 0 && (
              <>
                <ColumnHead
                  days={days}
                  today={today}
                  className={active.length > 0 ? "mt-6" : ""}
                  label={
                    <span className="eyebrow" title="Measured, not kept: one number per day (or week, or month). No streaks, no strength.">
                      KPIs
                    </span>
                  }
                  trail={
                    <>
                      <span className="w-[32px] shrink-0 whitespace-nowrap text-right lg:w-[84px]" title="Daily: the average of the last 7 days. Weekly/monthly: the latest value.">
                        {kpisAllDaily ? "7d avg" : "7d / last"}
                      </span>
                      <span className="w-[40px] shrink-0 whitespace-nowrap text-right" title="Daily: the average of the last 28 days. Weekly/monthly: the value before.">
                        {kpisAllDaily ? "28d" : "28d / prev"}
                      </span>
                    </>
                  }
                />
                {grouped(kpis)}
              </>
            )}
            {archivedCount > 0 && (
              <button
                tabIndex={-1}
                onClick={onToggleArchived}
                className="eyebrow mt-6 mb-1 self-start px-3 text-ink-faint hover:text-ink-soft"
                title={showArchived ? "Hide the archived habits and KPIs" : "Show the archived habits and KPIs"}
              >
                {showArchived ? "▾" : "▸"} Archived ({archivedCount})
              </button>
            )}
            {showArchived && archived.map(row)}
          </div>
        )}
      </div>
      {habits.length > 0 && (
        <HabitTrendPanel habit={focused} today={today} range={trendRange} onRange={onTrendRange} />
      )}
      </div>
      <HabitAside
        habit={focused}
        today={today}
        day={cursorDay}
        editing={focused != null && editing?.id === focused.id ? editing.field : null}
        onEdit={(field) => focused != null && onEdit(focused.id, field)}
        onCommit={(field, value, then) => focused != null && onCommit(focused.id, field, value, then)}
        onValue={(d, v) => focused != null && onValue(focused.id, d, v)}
      />
      </div>
    </div>
  );
}
