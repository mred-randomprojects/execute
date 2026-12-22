import { projectPaint } from "../types";
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type {
  Habit,
  HabitId,
  ISODate,
  OutlineId,
  Project,
  ProjectId,
  Task,
  TaskId,
} from "../types";
import { projectRowId } from "../types";
import type {
  CapacityLoad,
  Crumb,
  LaterGroup,
  Period,
  ProjectTaskGroup,
  TodayProgress,
  ViewKind,
  ZoomFocus,
} from "../selectors";
import { PERIOD_LABELS, PERIODS, VIEW_TITLES } from "../selectors";
import {
  addDays,
  formatLong,
  monthDayLabel,
  monthKey,
  monthKeyOffset,
  monthLabel,
  weekKey,
  weekKeyOffset,
  weekLabel,
  weekStart,
} from "../store/dates";
import { CaptureBar } from "../components/CaptureBar";
import { WorkBanner } from "../components/WorkClock";
import { TaskRow } from "../components/TaskRow";
import { InboxZero } from "../components/InboxZero";
import type { Run } from "../store/streak";
import { Donut } from "../components/Donut";
import { formatMinutes } from "../store/estimate";
import { NO_SPELLCHECK } from "../ui/noSpellcheck";
import { formatValue, markOn, valueOn } from "../store/habits";

/**
 * Habits beside the day's commitments without being any. Folded to one line
 * with the count, so Today opens on the tasks; unfolded, a vertical checklist
 * (21 dic: the sideways strip of chips was clutter, cut off past the sixth).
 * Only the ones still in play today (habitsToLog) — a weekly habit whose
 * target is met stays out of the way.
 */
function HabitStrip({
  habits,
  today,
  onToggle,
  onOpen,
}: {
  habits: Habit[];
  today: ISODate;
  onToggle: (id: HabitId) => void;
  onOpen: () => void;
}) {
  const [open, setOpen] = useState(false);
  const answered = habits.filter((h) => (h.measure != null ? valueOn(h, today) != null : markOn(h, today) != null)).length;
  return (
    <div className="mt-2.5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            setOpen((o) => !o);
          }}
          aria-expanded={open}
          className="eyebrow flex items-center gap-2 hover:text-ink"
          title={open ? "Fold the habits" : "Show today's habits"}
        >
          <span>Habits</span>
          <span className="mono">
            {answered}/{habits.length}
          </span>
          <span aria-hidden="true">{open ? "▾" : "▸"}</span>
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={onOpen}
          className="text-[11px] text-ink-faint hover:text-ink"
          title="Go to Habits & KPIs (6)"
        >
          all habits →
        </button>
      </div>
      {open && (
        <ul className="mt-1.5 flex flex-col">
          {habits.map((h) => {
            const measure = h.measure;
            const kpi = measure != null;
            const value = kpi ? valueOn(h, today) : null;
            const mark = kpi ? null : markOn(h, today);
            const done = kpi ? value != null : mark === "done";
            const symbol = measure != null ? (value == null ? "#" : formatValue(measure, value)) : done ? "✓" : mark === "skip" ? "–" : mark === "missed" ? "×" : "";
            return (
              <li key={h.id}>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-pressed={done}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onToggle(h.id);
                  }}
                  title={
                    kpi
                      ? value == null ? `Log ${h.name || "KPI"} for today` : "Logged today — click to change"
                      : done ? "Done today — click to undo" : `Check in ${h.name || "habit"} for today`
                  }
                  className="flex w-full items-center gap-2.5 py-1 text-left text-[13px] hover:text-ink"
                >
                  <span
                    aria-hidden="true"
                    className={[
                      "mono grid h-4 min-w-4 shrink-0 place-items-center border px-0.5 text-[10px]",
                      done ? "border-accent bg-accent-soft text-accent" : "border-line-strong text-ink-faint",
                    ].join(" ")}
                  >
                    {symbol}
                  </span>
                  <span className={["truncate", done || mark != null ? "text-ink-faint" : "text-ink-soft"].join(" ")}>
                    {h.name || (kpi ? "Untitled KPI" : "Untitled habit")}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const TITLES = VIEW_TITLES;

const PLACEHOLDERS: Record<ViewKind, string> = {
  today: "Add a task for today…",
  backlog: "Capture something for later…",
  all: "Capture a task…",
  projects: "Capture into a project…",
  recurring: "New recurring task…",
  habits: "",
  trash: "",
};

const PERIOD_PLACEHOLDERS: Record<Period, string> = {
  today: "Add a task for today…",
  tomorrow: "Add a task for tomorrow…",
  thisWeek: "Capture for this week…",
  nextWeek: "Capture for next week…",
  thisMonth: "Capture for this month…",
  nextMonth: "Capture for next month…",
  someday: "Capture a someday intention…",
};

/** The concrete window under the period title: a date, a week range, a month. */
function periodEyebrow(period: Period, today: ISODate): string {
  switch (period) {
    case "today":
      return formatLong(today);
    case "tomorrow":
      return formatLong(addDays(today, 1));
    case "thisWeek": {
      const start = weekStart(weekKey(today));
      return `${weekLabel(weekKey(today))} · ${monthDayLabel(start)} – ${monthDayLabel(addDays(start, 6))}`;
    }
    case "nextWeek": {
      const key = weekKeyOffset(today, 1);
      const start = weekStart(key);
      return `${weekLabel(key)} · ${monthDayLabel(start)} – ${monthDayLabel(addDays(start, 6))}`;
    }
    case "thisMonth":
      return monthLabel(monthKey(today));
    case "nextMonth":
      return monthLabel(monthKeyOffset(today, 1));
    case "someday":
      return "No date yet";
  }
}

function Subtitle({
  view,
  period,
  progress,
}: {
  view: ViewKind;
  period: Period;
  progress: TodayProgress;
}) {
  if (view === "today") {
    if (period === "today") {
      if (progress.total > 0 && progress.remaining === 0) {
        return <span className="text-good">Inbox zero — every task done.</span>;
      }
      return (
        <span>
          {progress.remaining} to go
          {progress.total > 0 ? ` · ${progress.done}/${progress.total} done` : ""}
        </span>
      );
    }
    if (period === "tomorrow") {
      return <span>Tomorrow's list — capture above lands here. [ and ] switch periods.</span>;
    }
    if (period === "someday") {
      return <span>Unscheduled intentions. ⌘k → “schedule” commits one to a real window.</span>;
    }
    return <span>Committed days first, then "anytime". Capture above joins this window.</span>;
  }
  if (view === "backlog") {
    return <span>Things for later — by week, month, someday. ⌘k → “schedule” moves one.</span>;
  }
  if (view === "projects") {
    return <span>Every project — your stable home. Empty ones stay put.</span>;
  }
  return <span>Your whole outline. ⌘k → “today” plans a task for today.</span>;
}

function EmptyState({ view, period }: { view: ViewKind; period: Period }) {
  const periodMsg: Record<Period, string> = {
    today: "Nothing planned for today. Add one above, or plan from the backlog.",
    tomorrow: "Nothing planned for tomorrow yet — add one above, or ⌘k → “tomorrow” on a task.",
    thisWeek: "Nothing scheduled this week yet — capture above, or ⌘k → “this week” on a task.",
    nextWeek: "Nothing scheduled for next week yet.",
    thisMonth: "Nothing scheduled this month yet.",
    nextMonth: "Nothing scheduled for next month yet.",
    someday: "No someday intentions — capture one above.",
  };
  const msg: Record<ViewKind, string> = {
    today: periodMsg[period],
    backlog: "Backlog is clear.",
    all: "No tasks yet — capture your first above.",
    projects: "No projects yet — create one above.",
    recurring: "No recurring tasks yet — capture one above.",
    habits: "",
    trash: "",
  };
  return (
    <div className="px-2 py-10 text-center text-[14px] text-ink-faint">
      {msg[view]}
    </div>
  );
}

/** The home view's time-window tabs: Today · Tomorrow · This week · … */
function PeriodTabs({
  period,
  onPeriod,
}: {
  period: Period;
  onPeriod: (p: Period) => void;
}) {
  return (
    <nav aria-label="Time period" className="mt-3 flex flex-wrap items-center gap-0.5">
      {PERIODS.map((p) => (
        <button
          key={p}
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            onPeriod(p);
          }}
          className={[
            "mono rounded-sm px-2 py-[4px] text-[10px] font-medium uppercase tracking-[0.1em] transition-colors",
            p === period
              ? "bg-surface-3 text-ink"
              : "text-ink-faint hover:bg-surface-2 hover:text-ink",
          ].join(" ")}
        >
          {PERIOD_LABELS[p]}
        </button>
      ))}
    </nav>
  );
}

/** Second-order separator: a day inside a project (period tabs only). */
function DayDivider({ label }: { label: string }) {
  return (
    <div className="mb-0.5 mt-3 flex items-center gap-2 pl-6 pr-1">
      <span className="mono text-[10px] font-medium uppercase tracking-[0.12em] text-ink-faint">
        {label}
      </span>
      <span className="h-px flex-1 bg-line opacity-60" />
    </div>
  );
}

function CaretIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="11"
      height="11"
      aria-hidden="true"
      className={`transition-transform ${open ? "rotate-90" : ""}`}
    >
      <path
        d="M6 4l4 4-4 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** A "focus / zoom in" target glyph. */
function FocusIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <circle cx="8" cy="8" r="5.4" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="8" cy="8" r="1.7" fill="currentColor" />
    </svg>
  );
}

function ProjectDivider({
  group,
  focused,
  selected,
  editing,
  collapsed,
  onAddTask,
  onSelect,
  onToggleCollapse,
  onZoom,
  onStartRename,
  onCommitName,
  onExitRename,
  onArrowName,
  onCycleColor,
}: {
  group: ProjectTaskGroup;
  focused: boolean;
  selected: boolean;
  editing: boolean;
  collapsed: boolean;
  onAddTask: (projectId: ProjectId, afterId: TaskId | null) => void;
  onSelect: (id: OutlineId) => void;
  onToggleCollapse: (projectId: ProjectId) => void;
  onZoom: (projectId: ProjectId) => void;
  onStartRename: (projectId: ProjectId) => void;
  onCommitName: (projectId: ProjectId, name: string) => void;
  onExitRename: () => void;
  onArrowName: (projectId: ProjectId, name: string, dir: "up" | "down") => void;
  onCycleColor: (projectId: ProjectId) => void;
}) {
  const lastTask = group.tasks[group.tasks.length - 1] ?? null;
  const rowId = projectRowId(group.project.id);
  const active = focused || selected;
  const hasTasks = group.tasks.length > 0;

  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focused) rowRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [focused]);

  return (
    <div
      ref={rowRef}
      onClick={() => onSelect(rowId)}
      onDoubleClick={() => onStartRename(group.project.id)}
      className="group relative mb-1.5 mt-7 flex cursor-default select-none items-center gap-2 px-1 first:mt-1"
    >
      {focused && (
        <span className="absolute left-0 top-1/2 h-3.5 w-[2px] -translate-y-1/2 bg-accent" />
      )}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          if (hasTasks) onToggleCollapse(group.project.id);
        }}
        className={`flex h-4 w-4 shrink-0 items-center justify-center text-ink-faint hover:text-ink ${
          hasTasks ? "visible" : "invisible"
        }`}
        aria-label={collapsed ? "Expand project" : "Collapse project"}
      >
        <CaretIcon open={!collapsed} />
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          onCycleColor(group.project.id);
        }}
        className="h-[7px] w-[7px] shrink-0 rounded-full ring-1 ring-inset ring-black/10 transition-transform hover:scale-125"
        style={{ backgroundColor: projectPaint(group.project) }}
        aria-label={`Cycle color for ${group.project.name}`}
      />
      {editing ? (
        <ProjectNameInput
          project={group.project}
          onCommit={onCommitName}
          onExit={onExitRename}
          onArrow={onArrowName}
        />
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (focused) onStartRename(group.project.id);
            else onSelect(rowId);
          }}
          className={[
            "mono ml-0.5 max-w-[55%] shrink-0 truncate bg-transparent text-left text-[11px] font-medium uppercase tracking-[0.14em] transition-colors",
            active ? "text-ink" : "text-ink-soft group-hover:text-ink",
          ].join(" ")}
        >
          {group.project.name}
        </button>
      )}
      <span
        className="h-px flex-1"
        style={{ backgroundColor: projectPaint(group.project), opacity: 0.3 }}
      />
      <span className="mono shrink-0 text-[11px] text-ink-faint">
        {group.tasks.length}
      </span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          onZoom(group.project.id);
        }}
        className="grid h-5 w-5 shrink-0 place-items-center rounded-sm text-ink-faint opacity-0 transition hover:text-ink focus:opacity-100 group-hover:opacity-100"
        aria-label={`Zoom into ${group.project.name}`}
        title="Zoom in (⌥↵)"
      >
        <FocusIcon />
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          onAddTask(group.project.id, lastTask?.id ?? null);
        }}
        className="grid h-5 w-5 shrink-0 place-items-center rounded-sm text-[15px] leading-none text-ink-faint opacity-0 transition hover:text-ink focus:opacity-100 group-hover:opacity-100"
        aria-label={`Add task to ${group.project.name}`}
      >
        +
      </button>
    </div>
  );
}

export function ProjectNameInput({
  project,
  onCommit,
  onExit,
  onArrow,
}: {
  project: Project;
  onCommit: (projectId: ProjectId, name: string) => void;
  onExit: () => void;
  onArrow: (projectId: ProjectId, name: string, dir: "up" | "down") => void;
}) {
  const [value, setValue] = useState(project.name);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const commit = () => {
    onCommit(project.id, value);
  };

  return (
    <input
      {...NO_SPELLCHECK}
      ref={ref}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          commit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          commit();
          onExit();
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          e.stopPropagation();
          onArrow(project.id, value, "up");
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          e.stopPropagation();
          onArrow(project.id, value, "down");
        }
      }}
      className="mono min-w-0 max-w-[55%] flex-1 bg-transparent text-[12px] font-medium tracking-wide text-ink outline-none"
    />
  );
}

function Breadcrumb({
  crumbs,
  onCrumb,
}: {
  crumbs: Crumb[];
  onCrumb: (id: OutlineId | null) => void;
}) {
  return (
    <nav className="mb-2 flex flex-wrap items-center gap-1.5 text-[12px] text-ink-faint">
      {crumbs.map((c, i) => (
        <span key={`${c.kind}-${c.id ?? "home"}-${i}`} className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onCrumb(c.id)}
            className="max-w-[18ch] truncate transition-colors hover:text-ink"
          >
            {c.label}
          </button>
          <span aria-hidden className="select-none opacity-50">
            ›
          </span>
        </span>
      ))}
    </nav>
  );
}

function CompletedHiddenPill({ onShow }: { onShow: () => void }) {
  return (
    <button
      type="button"
      onClick={onShow}
      className="mono shrink-0 rounded-sm bg-surface-2 px-1.5 py-[3px] text-[10px] font-medium uppercase tracking-[0.1em] text-ink-faint transition-colors hover:text-ink"
      title="Show completed & won't-do (h)"
    >
      ✓ resolved hidden
    </button>
  );
}

function LayoutToggle({
  layout,
  onToggle,
}: {
  layout: "date" | "project";
  onToggle: () => void;
}) {
  const seg = (target: "date" | "project", label: string) => (
    <button
      type="button"
      onClick={() => {
        if (layout !== target) onToggle();
      }}
      className={[
        "mono rounded-none px-2 py-[3px] text-[10px] uppercase tracking-[0.1em] transition-colors",
        layout === target ? "bg-surface-3 text-ink" : "text-ink-faint hover:text-ink",
      ].join(" ")}
    >
      {label}
    </button>
  );
  return (
    <div className="flex shrink-0 items-center gap-0.5 rounded-sm border border-line p-0.5">
      {seg("date", "By date")}
      {seg("project", "By project")}
    </div>
  );
}

function BucketSection({ group }: { group: LaterGroup }) {
  const { meta, tasks, done, total } = group;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <section className="mt-6 px-2 first:mt-1">
      <div className="mb-1.5 flex items-center gap-2.5 px-1">
        {meta.elapsed != null && (
          <Donut fraction={meta.elapsed} label={`${Math.round(meta.elapsed * 100)}% elapsed`} />
        )}
        <span className="mono text-[11px] font-medium uppercase tracking-[0.14em] text-ink-soft">
          {meta.label}
        </span>
        {meta.sublabel != null && (
          <span className="mono text-[11px] text-ink-faint">{meta.sublabel}</span>
        )}
        <span className="h-px flex-1 bg-line" />
        {total > 0 && (
          <span className="mono shrink-0 text-[11px] text-ink-faint">{pct}% done</span>
        )}
      </div>
      {tasks.map((t) => (
        <TaskRow key={t.id} task={t} depth={0} />
      ))}
    </section>
  );
}

export function OutlineView({
  view,
  today,
  period,
  onPeriod,
  groups,
  waiting,
  current,
  onFocusCurrent,
  onToggleCurrent,
  onStopCurrent,
  onCurrentNote,
  currentNoteSignal,
  buckets,
  laterLayout,
  onToggleLaterLayout,
  zoom,
  collapsedProjectIds,
  hideCompleted,
  onToggleHideCompleted,
  focusedId,
  selectedIds,
  editingProjectId,
  progress,
  run,
  capacity,
  overdue = null,
  habitStrip = null,
  captureRef,
  onAdd,
  onCaptureArrowDown,
  onCaptureFocus,
  onAddProject,
  onAddToProject,
  onSelectRow,
  onCrumb,
  onToggleProjectCollapsed,
  onZoomProject,
  onStartRenameProject,
  onCommitProjectName,
  onExitProjectName,
  onArrowProjectName,
  onCycleProjectColor,
}: {
  view: ViewKind;
  today: ISODate;
  period: Period;
  onPeriod: (p: Period) => void;
  groups: ProjectTaskGroup[];
  /** Blocked tasks that are due or undated — shown, never counted. */
  waiting: Task[];
  /** The task in progress (store/work), bannered at the top. */
  current: Task | null;
  onFocusCurrent: () => void;
  /** Running → stop; paused → resume. */
  onToggleCurrent: () => void;
  /** Out of "in progress" (the paused banner's ×). */
  onStopCurrent: () => void;
  onCurrentNote: (text: string) => void;
  currentNoteSignal: number;
  buckets: LaterGroup[];
  laterLayout: "date" | "project";
  onToggleLaterLayout: () => void;
  zoom: ZoomFocus | null;
  collapsedProjectIds: Set<ProjectId>;
  hideCompleted: boolean;
  onToggleHideCompleted: () => void;
  focusedId: OutlineId | null;
  selectedIds: OutlineId[];
  editingProjectId: ProjectId | null;
  progress: TodayProgress;
  /** The closing streak, so reaching zero can name the run it just extended. */
  run: Run;
  /** Today's committed load against the daily budget — drives the over-commit strip. */
  capacity: CapacityLoad;
  /** Work left on an earlier day, still in Today — the banner offers the review. Null = none. */
  overdue?: { count: number; onReview: () => void } | null;
  /** Today's habits as one-click check-ins under the header (Today tab only). */
  habitStrip?: { habits: Habit[]; today: ISODate; onToggle: (id: HabitId) => void; onOpen: () => void } | null;
  captureRef: RefObject<HTMLInputElement>;
  onAdd: (raw: string) => void;
  onCaptureArrowDown: () => void;
  onCaptureFocus: () => void;
  onAddProject: () => void;
  onAddToProject: (projectId: ProjectId, afterId: TaskId | null) => void;
  onSelectRow: (id: OutlineId) => void;
  onCrumb: (id: OutlineId | null) => void;
  onToggleProjectCollapsed: (projectId: ProjectId) => void;
  onZoomProject: (projectId: ProjectId) => void;
  onStartRenameProject: (projectId: ProjectId) => void;
  onCommitProjectName: (projectId: ProjectId, name: string) => void;
  onExitProjectName: () => void;
  onArrowProjectName: (projectId: ProjectId, name: string, dir: "up" | "down") => void;
  onCycleProjectColor: (projectId: ProjectId) => void;
}) {
  const usingBuckets = zoom == null && view === "backlog" && laterLayout === "date";
  const todayTab = view === "today" && period === "today";
  return (
    <div className="mx-auto flex h-full w-full page-width flex-col px-10 py-8">
      {zoom != null ? (
        <header className="mb-5 border-b border-line pb-4">
          <Breadcrumb crumbs={zoom.crumbs} onCrumb={onCrumb} />
          <div className="flex items-center gap-2.5">
            {zoom.color != null && (
              <span
                className="h-3 w-3 shrink-0 rounded-full ring-1 ring-inset ring-black/10"
                style={{ backgroundColor: zoom.color }}
              />
            )}
            <h1 className="min-w-0 flex-1 truncate font-serif text-[28px] font-medium leading-none tracking-tight text-ink">
              {zoom.title}
            </h1>
            {hideCompleted && <CompletedHiddenPill onShow={onToggleHideCompleted} />}
          </div>
          <p className="mt-2 text-[13px] text-ink-soft">
            {zoom.kind === "project"
              ? "Focused on this project — everything in it, due soon or later. Esc backs out."
              : "Focused on this task — its subtree only. Esc backs out."}
          </p>
        </header>
      ) : (
        <header className="mb-4 border-b border-line pb-3">
          {view === "today" && (
            <div className="eyebrow mb-1.5">{periodEyebrow(period, today)}</div>
          )}
          <div className="flex items-center justify-between gap-3">
            <h1 className="font-serif text-[32px] font-medium leading-none tracking-tight text-ink">
              {view === "today" ? PERIOD_LABELS[period] : TITLES[view]}
            </h1>
            <div className="flex min-w-0 items-center gap-3">
              {/* Today's count is short enough to sit beside the title, which
                  gives its line back to the list. The other views' subtitles
                  are sentences and keep a line of their own. */}
              {todayTab && (
                <p className="truncate text-[13px] text-ink-soft">
                  <Subtitle view={view} period={period} progress={progress} />
                </p>
              )}
              {view === "backlog" && (
                <LayoutToggle layout={laterLayout} onToggle={onToggleLaterLayout} />
              )}
              {hideCompleted && <CompletedHiddenPill onShow={onToggleHideCompleted} />}
            </div>
          </div>
          {view === "today" && <PeriodTabs period={period} onPeriod={onPeriod} />}
          {!todayTab && (
            <p className="mt-2 text-[14px] text-ink-soft">
              <Subtitle view={view} period={period} progress={progress} />
            </p>
          )}
          {todayTab && habitStrip != null && habitStrip.habits.length > 0 && (
            <HabitStrip {...habitStrip} />
          )}
        </header>
      )}

      {current != null && (
        <WorkBanner
          task={current}
          onFocus={onFocusCurrent}
          onToggle={onToggleCurrent}
          onStop={onStopCurrent}
          onNote={onCurrentNote}
          noteSignal={currentNoteSignal}
        />
      )}

      <div className="mb-4">
        <CaptureBar
          inputRef={captureRef}
          placeholder={
            zoom != null
              ? `Add to ${zoom.title}…`
              : view === "today"
                ? PERIOD_PLACEHOLDERS[period]
                : PLACEHOLDERS[view]
          }
          onAdd={onAdd}
          onArrowDown={onCaptureArrowDown}
          onFocus={onCaptureFocus}
        />
      </div>

      {zoom == null && view === "all" && (
        <div className="mb-2 flex justify-end">
          <button
            type="button"
            onClick={onAddProject}
            className="rounded-sm border border-line px-2.5 py-1 text-[12px] text-ink-soft hover:border-line-strong hover:text-ink"
          >
            + Project
          </button>
        </div>
      )}

      {zoom == null && view === "today" && period === "today" && progress.total > 0 && progress.remaining === 0 && (
        <div className="mb-4">
          <InboxZero total={progress.total} run={run} />
        </div>
      )}

      {/* Over-commitment, said at the moment it happens rather than discovered
          as an overdue pile tomorrow morning. The pile is the symptom; planning
          more than a day holds is the cause, and this is where the cause is. */}
      {zoom == null && view === "today" && period === "today" && capacity.overBlocks > 0 && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded border border-bad/40 bg-bad-soft px-4 py-2.5">
          <span className="text-[13px] text-ink">
            <span className="font-medium">
              {capacity.usedBlocks} of {capacity.capacityBlocks} blocks committed.
            </span>{" "}
            <span className="text-ink-soft">
              That's about {formatMinutes(capacity.usedMinutes)} of work — something
              here isn't going to happen.
            </span>
          </span>
          <span className="mono shrink-0 text-[11px] text-bad">
            over by {capacity.overBlocks}
          </span>
        </div>
      )}

      {zoom == null && view === "today" && period === "today" && overdue != null && (
        // Never a gate: the overdue tasks are right here in the list, marked
        // with how late they are. The review is just the faster way through.
        <button
          onClick={overdue.onReview}
          className="mb-4 flex w-full items-center justify-between rounded border border-bad/30 bg-bad-soft px-4 py-2 text-left transition-colors hover:border-bad/60"
        >
          <span className="text-[13px] text-ink">
            <span className="font-medium">{overdue.count} overdue.</span>{" "}
            <span className="text-ink-soft">Decide what stays, here or in the task review.</span>
          </span>
          <span className="kbd shrink-0">review</span>
        </button>
      )}

      <div className="-mx-2 flex-1 overflow-auto">
        {zoom != null ? (
          <section className="px-2">
            {zoom.subtree.length === 0 ? (
              <button
                type="button"
                onClick={() => captureRef.current?.focus()}
                className="block w-full px-1 py-2 text-left text-[13px] text-ink-faint hover:text-ink-soft"
              >
                Nothing here yet — capture above to add the first task.
              </button>
            ) : (
              zoom.subtree.map((t) => <TaskRow key={t.id} task={t} depth={0} />)
            )}
          </section>
        ) : usingBuckets ? (
          buckets.length === 0 ? (
            <EmptyState view={view} period={period} />
          ) : (
            buckets.map((group) => <BucketSection key={group.meta.id} group={group} />)
          )
        ) : groups.length === 0 ? (
          <EmptyState view={view} period={period} />
        ) : (
          groups.map((group) => {
            const collapsed = collapsedProjectIds.has(group.project.id);
            return (
              <section key={group.project.id} className="px-2">
                <ProjectDivider
                  group={group}
                  focused={focusedId === projectRowId(group.project.id)}
                  selected={selectedIds.includes(projectRowId(group.project.id))}
                  editing={editingProjectId === group.project.id}
                  collapsed={collapsed}
                  onAddTask={onAddToProject}
                  onSelect={onSelectRow}
                  onToggleCollapse={onToggleProjectCollapsed}
                  onZoom={onZoomProject}
                  onStartRename={onStartRenameProject}
                  onCommitName={onCommitProjectName}
                  onExitRename={onExitProjectName}
                  onArrowName={onArrowProjectName}
                  onCycleColor={onCycleProjectColor}
                />
                {collapsed ? null : group.tasks.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => onAddToProject(group.project.id, null)}
                    className="block w-full px-1 pb-2 pt-1 text-left text-[12px] text-ink-faint hover:text-ink-soft"
                  >
                    Empty — click to add the first task.
                  </button>
                ) : group.sections != null ? (
                  // Multi-day period tabs: second-order day separators.
                  group.sections.map((sec) => (
                    <div key={sec.day ?? "anytime"}>
                      <DayDivider label={sec.label} />
                      {sec.tasks.map((t) => (
                        <TaskRow key={t.id} task={t} depth={0} />
                      ))}
                    </div>
                  ))
                ) : (
                  group.tasks.map((t) => <TaskRow key={t.id} task={t} depth={0} />)
                )}
              </section>
            );
          })
        )}

        {/* Blocked work, kept in front of you. A task waiting on someone else
            never goes overdue and steps out of the day's maths — but if it also
            stepped off the screen it would be the very zombie this replaces, so
            it trails Today like the other passive groups, oldest wait first. */}
        {zoom == null && view === "today" && waiting.length > 0 && (
          <section className="mt-6 px-2">
            <div className="mb-1 flex items-center justify-between border-t border-line pt-3">
              <span className="eyebrow">Waiting on others</span>
              <span className="text-[11px] text-ink-faint">
                <span className="kbd">⌘k</span> unblock
              </span>
            </div>
            <p className="mb-1.5 text-[12px] text-ink-faint">
              Not yours to move today — and not counted against the day. Still
              here so it can't quietly rot.
            </p>
            {waiting.map((t) => (
              <TaskRow key={t.id} task={t} depth={0} />
            ))}
          </section>
        )}

      </div>
    </div>
  );
}
