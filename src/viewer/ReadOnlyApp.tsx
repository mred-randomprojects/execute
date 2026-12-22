import { projectPaint } from "../types";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AppState, HabitId, HabitMark, ISODate, ProjectId, TaskId } from "../types";
import { PhoneHabits } from "./PhoneHabits";
import { findById } from "../store/tasks";
import { workingOn } from "../store/work";
import { TaskSheet, type TaskPatch } from "./TaskSheet";
import { addDays, sinceLabel, todayISO } from "../store/dates";
import { CaptureBar } from "../components/CaptureBar";
import {
  groupTasksByProject,
  todayProgress,
  viewTasks,
  type Period,
  type ViewKind,
} from "../selectors";
import { EditorProvider, type Editor } from "../ui/editor";
import { TaskRow } from "../components/TaskRow";

// The three windows the viewer exposes. (Projects / Recurring / Trash are
// desktop-only management surfaces; the read-only mirror stays task-focused.)
const TABS: { key: ViewKind; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "backlog", label: "Later" },
  { key: "all", label: "All" },
];

/** Project header — the OutlineView divider, stripped of every edit affordance. */
function ReadOnlyDivider({
  name,
  color,
  count,
  collapsed,
  onToggle,
}: {
  name: string;
  color: string;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="group relative mb-1.5 mt-7 flex select-none items-center gap-2 px-1 first:mt-1">
      <button
        type="button"
        onClick={onToggle}
        className={`flex h-4 w-4 shrink-0 items-center justify-center text-ink-faint hover:text-ink ${count > 0 ? "visible" : "invisible"}`}
        aria-label={collapsed ? "Expand project" : "Collapse project"}
      >
        <svg
          viewBox="0 0 16 16"
          width="11"
          height="11"
          aria-hidden="true"
          className={`transition-transform ${collapsed ? "" : "rotate-90"}`}
        >
          <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <span
        className="h-[7px] w-[7px] shrink-0 rounded-full ring-1 ring-inset ring-black/10"
        style={{ backgroundColor: color }}
      />
      <span className="mono ml-0.5 max-w-[55%] shrink-0 truncate text-left text-[11px] font-medium uppercase tracking-[0.14em] text-ink-soft">
        {name}
      </span>
      <span className="h-px flex-1" style={{ backgroundColor: color, opacity: 0.3 }} />
      <span className="mono shrink-0 text-[11px] text-ink-faint">{count}</span>
    </div>
  );
}

/** A one-line strip under the header for things the user must know about. */
export interface ViewerNotice {
  text: string;
  action: string;
  onAction: () => void;
}

/** Re-render every 30s so "updated 5m ago" keeps telling the truth. */
function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** Past this, the cloud copy is old enough that the header says so in colour. */
const STALE_CLOUD_MS = 24 * 3_600_000;

export function ReadOnlyApp({
  state,
  cloudUpdatedAt,
  notice,
  email,
  onSignOut,
  onToggle,
  onAdd,
  onUpdate,
  onWontDo = () => {},
  onHabit = () => {},
  onHabits,
  onHabitNote = () => {},
}: {
  state: AppState;
  /** When any client last wrote the cloud document — how fresh this view is. */
  cloudUpdatedAt: number | null;
  notice: ViewerNotice | null;
  email: string | null;
  onSignOut: () => void;
  onToggle: (id: TaskId) => void;
  onAdd: (text: string, today: boolean) => void;
  onUpdate: (id: TaskId, patch: TaskPatch) => void;
  /** Drop a task (true) or take the drop back (false). */
  onWontDo?: (id: TaskId, wontDo: boolean) => void;
  onHabit?: (id: HabitId, date: ISODate, mark: HabitMark | null) => void;
  /** Several marks in one write. */
  onHabits?: (marks: { id: HabitId; date: ISODate; mark: HabitMark }[]) => void;
  onHabitNote?: (id: HabitId, date: ISODate, note: string) => void;
}) {
  const captureRef = useRef<HTMLInputElement>(null);
  const today = todayISO(state.devDateOverride);
  const [view, setView] = useState<ViewKind>("today");
  const period: Period = "today";

  // Local-only UI state — navigation, not mutation. Persisting none of it.
  const [cursorId, setCursorId] = useState<TaskId | null>(null);
  const [peekId, setPeekId] = useState<TaskId | null>(null);
  // The task whose details sheet is open. Tapping a row opens it — on a phone
  // that's the whole of "select", and the only way to reach a task's fields.
  const [sheetId, setSheetId] = useState<TaskId | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  // The task a left swipe asked about: a small panel of decisions.
  const [decideId, setDecideId] = useState<TaskId | null>(null);
  // The last swipe's undo, shown for a few seconds above the capture bar.
  const [undo, setUndo] = useState<{ text: string; run: () => void } | null>(null);
  useEffect(() => {
    if (undo == null) return;
    const t = setTimeout(() => setUndo(null), 5_000);
    return () => clearTimeout(t);
  }, [undo]);
  const [collapsed, setCollapsed] = useState<Set<TaskId>>(new Set());
  const [collapsedProjects, setCollapsedProjects] = useState<Set<ProjectId>>(new Set());

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", state.theme);
    // The phone's status and URL bar take the theme's own background: the
    // `theme-color` in index.html is Carbon's, the default; another theme repaints the bar.
    const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
    if (bg !== "") document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
  }, [state.theme]);

  const filtered = useMemo(
    () => viewTasks(state.tasks, view, today, period),
    [state.tasks, view, today],
  );
  const groups = useMemo(
    () => groupTasksByProject(filtered, state.projects),
    [filtered, state.projects],
  );
  const progress = useMemo(() => todayProgress(state.tasks, today), [state.tasks, today]);
  const now = useNow();
  const cloudStale = cloudUpdatedAt != null && now - cloudUpdatedAt > STALE_CLOUD_MS;

  const noop = () => {};
  const editor: Editor = {
    view,
    today,
    bucketed: false,
    cursorId,
    // In progress on the desktop shows here too — it's synced (store/work).
    currentId: workingOn(state.tasks)?.id ?? null,
    selectedIds: [],
    editingId: null,
    reasonEditId: null,
    peekId,
    wrapAll: false, // desktop-only preference
    collapsed,
    scrollTick: 0, // no keyboard reorder in the viewer
    filterQuery: "", // no view filter in the viewer
    // Tapping a task expands it in place (peek): the full title unwraps and any
    // notes render below. On mobile, truncated titles were otherwise unreadable
    // and there was no way to see a task's details.
    select: (id) => {
      setCursorId(id);
      setSheetId(id);
    },
    toggleSelect: setCursorId, // no multi-select in the viewer — just focus
    rangeSelect: setCursorId,
    canDrag: false, // no drag-to-move in the read-only viewer
    // Right: done (or reopen), with an undo. Left: what to do with it.
    swipe: (id, dir) => {
      const t = findById(state.tasks, id);
      if (t == null) return;
      if (dir === "left") {
        setDecideId(id);
        return;
      }
      onToggle(id);
      setUndo({ text: t.completed ? "Reopened" : "Done", run: () => onToggle(id) });
    },
    touch: true, // phone layout: full-width wrapping titles, badges below, bigger targets
    dragId: null,
    beginDrag: noop,
    endDrag: noop,
    dropAllowed: () => false,
    dropOn: noop,
    toggleCollapse: (id) =>
      setCollapsed((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    togglePeek: (id) => {
      setCursorId(id);
      setPeekId((p) => (p === id ? null : id));
    },
    // Completion is the one write the viewer allows — check tasks off anywhere.
    toggle: onToggle,
    reopen: noop,
    startEdit: noop,
    startReason: noop,
    waitingEditId: null,
    startWaiting: noop,
    commitWaiting: noop,
    clearWaiting: noop,
    openDetail: noop,
    zoomInto: noop,
    commit: noop,
    indentEditing: noop,
    outdentEditing: noop,
    exitUp: noop,
    exitDown: noop,
    toggleFromEdit: noop,
    exitEdit: noop,
    removeAndExit: noop,
    commitReason: noop,
  };

  const sheetTask = sheetId != null ? (findById(state.tasks, sheetId) ?? null) : null;

  const toggleProject = (id: ProjectId) =>
    setCollapsedProjects((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-ink">
      {/* One slim bar that stays put: name, freshness, account. Padded by the
          safe area: with viewport-fit=cover the home-screen app draws under the
          status bar, and the bar sat over the view switch, which then showed
          only while pulling past the top. */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-bg/95 px-4 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] backdrop-blur sm:px-6">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <span className="font-serif text-lg font-medium">execute</span>
          {cloudUpdatedAt != null && (
            <span className={`truncate text-[11px] ${cloudStale ? "text-mid" : "text-ink-faint"}`}>
              updated {sinceLabel(cloudUpdatedAt, now)}
            </span>
          )}
        </div>
        <div className="relative">
          <button
            type="button"
            onClick={() => setAccountOpen((o) => !o)}
            aria-label="Account"
            aria-expanded={accountOpen}
            className="grid h-8 w-8 place-items-center rounded-full border border-line bg-surface text-[13px] font-medium text-ink-soft"
          >
            {(email ?? "?").slice(0, 1).toUpperCase()}
          </button>
          {accountOpen && (
            <>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setAccountOpen(false)}
                className="fixed inset-0 z-30 cursor-default"
              />
              <div className="absolute right-0 top-10 z-40 w-56 rounded-md border border-line bg-surface p-1 shadow-lg">
                {email != null && (
                  <p className="truncate px-3 py-2 text-[12px] text-ink-faint">{email}</p>
                )}
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full rounded-sm px-3 py-2 text-left text-[14px] text-ink hover:bg-surface-2"
                >
                  Sign out
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      {notice != null && (
        <div className="flex items-center justify-between gap-3 border-b border-line bg-surface-2 px-4 py-2 text-[13px] text-ink sm:px-6">
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={notice.onAction}
            className="shrink-0 rounded border border-line bg-surface px-3 py-1 text-[12px] font-medium hover:bg-surface-3"
          >
            {notice.action}
          </button>
        </div>
      )}

      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-32 pt-4 sm:px-10 sm:pt-8">
        {/* The view switch is the heading: no separate title above it. */}
        <div className="mb-3 flex items-center justify-between gap-3">
          <nav aria-label="View" className="flex rounded-md bg-surface-2 p-0.5">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setView(t.key)}
                aria-current={t.key === view ? "page" : undefined}
                className={[
                  "rounded-none px-3.5 py-1.5 text-[14px] font-medium transition-colors",
                  t.key === view ? "bg-surface text-ink shadow-sm" : "text-ink-faint",
                ].join(" ")}
              >
                {t.label}
              </button>
            ))}
          </nav>
          {view === "today" && (
            <p className="shrink-0 text-[13px] text-ink-soft">
              {progress.total > 0 && progress.remaining === 0 ? (
                <span className="text-good">All done</span>
              ) : (
                <span>
                  {progress.remaining} to go
                  {progress.total > 0 ? ` · ${progress.done}/${progress.total}` : ""}
                </span>
              )}
            </p>
          )}
        </div>

        {view === "today" && <PhoneHabits habits={state.habits} today={today} onMark={onHabit} onMarkMany={onHabits} onNote={onHabitNote} />}

        <EditorProvider value={editor}>
          <div className="-mx-2 flex-1">
            {groups.length === 0 ? (
              <div className="px-2 py-10 text-center text-[14px] text-ink-faint">
                Nothing here.
              </div>
            ) : (
              groups.map((group) => {
                const isCollapsed = collapsedProjects.has(group.project.id);
                return (
                  <section key={group.project.id} className="px-2">
                    <ReadOnlyDivider
                      name={group.project.name}
                      color={projectPaint(group.project)}
                      count={group.tasks.length}
                      collapsed={isCollapsed}
                      onToggle={() => toggleProject(group.project.id)}
                    />
                    {isCollapsed
                      ? null
                      : group.tasks.map((t) => <TaskRow key={t.id} task={t} depth={0} />)}
                  </section>
                );
              })
            )}
          </div>
        </EditorProvider>
      </div>
      {undo != null && (
        <div className="fixed inset-x-0 bottom-[84px] z-20 flex justify-center px-3">
          <div className="flex items-center gap-4 border border-line-strong bg-surface-2 px-4 py-2 text-[14px] text-ink shadow-lg">
            <span>{undo.text}</span>
            <button
              type="button"
              onClick={() => {
                undo.run();
                setUndo(null);
              }}
              className="font-medium text-accent"
            >
              Undo
            </button>
          </div>
        </div>
      )}
      {decideId != null &&
        (() => {
          const t = findById(state.tasks, decideId);
          if (t == null) return null;
          const close = () => setDecideId(null);
          const plan = (label: string, value: ISODate | null) => (
            <button
              type="button"
              key={label}
              onClick={() => {
                onUpdate(t.id, { plannedFor: value });
                close();
              }}
              className="border border-line bg-surface px-3 py-3 text-left text-[15px] text-ink active:bg-surface-2"
            >
              {label}
            </button>
          );
          return (
            <div className="fixed inset-0 z-40 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label="Decide">
              <button type="button" aria-label="Close" onClick={close} className="absolute inset-0 bg-black/40" />
              <div className="relative border-t border-line bg-bg px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
                <p className="mb-3 line-clamp-2 text-[15px] text-ink">{t.text || "Untitled"}</p>
                <div className="grid grid-cols-2 gap-2">
                  {plan("Today", today)}
                  {plan("Tomorrow", addDays(today, 1))}
                  {plan("Next week", addDays(today, 7))}
                  {plan("Later (no date)", null)}
                  <button
                    type="button"
                    onClick={() => {
                      onWontDo(t.id, true);
                      setUndo({ text: "Dropped", run: () => onWontDo(t.id, false) });
                      close();
                    }}
                    className="border border-bad/50 bg-bad-soft px-3 py-3 text-left text-[15px] font-medium text-bad"
                  >
                    Drop (won’t do)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      setSheetId(t.id);
                    }}
                    className="border border-line bg-surface px-3 py-3 text-left text-[15px] text-ink-soft"
                  >
                    Details…
                  </button>
                  {t.children.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        editor.toggleCollapse(t.id);
                        close();
                      }}
                      className="col-span-2 border border-line bg-surface px-3 py-3 text-left text-[15px] text-ink-soft"
                    >
                      {collapsed.has(t.id) ? `Show subtasks (${t.children.length})` : `Hide subtasks (${t.children.length})`}
                    </button>
                  )}
                </div>
                <button type="button" onClick={close} className="mt-3 w-full py-2.5 text-[14px] text-ink-faint">
                  Cancel
                </button>
              </div>
            </div>
          );
        })()}
      {/* Capture stays at the bottom, under the thumb, however far you scroll. */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg/95 backdrop-blur">
        <div className="mx-auto w-full max-w-3xl px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-10">
          <CaptureBar
            large
            inputRef={captureRef}
            placeholder={view === "today" ? "Add a task for today…" : "Capture a task…"}
            onAdd={(raw) => onAdd(raw, view === "today")}
            onArrowDown={() => {}}
          />
        </div>
      </div>
      {sheetTask != null && (
        <TaskSheet
          task={sheetTask}
          projects={state.projects}
          canChangeProject={state.tasks.some((t) => t.id === sheetTask.id)}
          today={today}
          onUpdate={(patch) => onUpdate(sheetTask.id, patch)}
          onToggle={() => onToggle(sheetTask.id)}
          onClose={() => setSheetId(null)}
        />
      )}
    </div>
  );
}
