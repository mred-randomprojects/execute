import { useEffect, useRef, useState } from "react";
import type { Task, TaskId } from "../types";
import { WAITING_STALE_DAYS } from "../types";
import { countAll, isOpen } from "../store/tasks";
import { copyText } from "../ui/clipboard";
import { relativeLabel } from "../store/dates";
import { clockLabelFromMs, isOnDay } from "../store/calendar";
import { horizonLabel } from "../selectors";
import { BlockPips } from "./BlockPips";
import { DeferralBadges } from "./DeferralBadges";
import { useEditor, type DropPos } from "../ui/editor";
import { renderBlock, renderInline } from "../ui/markdown";
import { subsequenceMatch } from "../store/search";
import { NO_SPELLCHECK } from "../ui/noSpellcheck";
import { WorkChip } from "./WorkClock";

function FocusIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <circle cx="8" cy="8" r="5.4" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="8" cy="8" r="1.7" fill="currentColor" />
    </svg>
  );
}

// Priority is shown as a soft row tint (was a small dot) so it reads at a glance.
/** Row chips that are nice to have, but not at the cost of the title. */
const NARROW_HIDDEN = "[@container_(max-width:600px)]:hidden";

// Same colour language as before: 1 = red (most urgent), 2 = amber, 3 = blue.
const PRIORITY_BG: Record<number, string> = {
  1: "bg-bad-soft",
  2: "bg-mid-soft",
  3: "bg-accent-soft",
};

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
      <path
        d="M13 4.5 6.5 11 3 7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function XIcon() {
  return (
    <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
      <path
        d="M4 4l8 8M12 4l-8 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CalIcon() {
  return (
    <svg viewBox="0 0 16 16" width="9" height="9" aria-hidden="true">
      <rect x="2.5" y="3" width="11" height="10.5" rx="1.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M2.5 6h11M5.5 2v2.4M10.5 2v2.4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

/** How far a row must travel sideways before a swipe counts. */
const SWIPE_PX = 72;

function Caret({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="12"
      height="12"
      aria-hidden="true"
      className={`transition-transform ${open ? "rotate-90" : ""}`}
    >
      <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function RowInput({ task }: { task: Task }) {
  const ed = useEditor();
  const [value, setValue] = useState(task.text);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (el == null) return;
    el.focus();
    // Caret at the end, nothing selected: editing usually means adding to the
    // title, and a stray keystroke shouldn't wipe it.
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  return (
    <input
      {...NO_SPELLCHECK}
      ref={ref}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => ed.commit(task.id, value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          e.stopPropagation();
          ed.toggleFromEdit(task.id, value);
        } else if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          ed.exitEdit(task.id, value); // Enter just commits + leaves edit mode
        } else if (e.key === "Tab" && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          ed.indentEditing(task.id, value);
        } else if (e.key === "Tab" && e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          ed.outdentEditing(task.id, value);
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          e.stopPropagation();
          ed.exitUp(task.id, value);
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          e.stopPropagation();
          ed.exitDown(task.id, value);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          ed.exitEdit(task.id, value);
        } else if (e.key === "Backspace" && value === "") {
          e.preventDefault();
          e.stopPropagation();
          ed.removeAndExit(task.id);
        }
      }}
      placeholder="Task…"
      className="w-full bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-faint"
    />
  );
}

/** Inline "waiting on whom?" field, shown just after `b`. Blank is allowed —
 *  sometimes all you know is that it isn't yours. */
export function WaitingInput({ task }: { task: Task }) {
  const ed = useEditor();
  const [value, setValue] = useState(task.waitingOn?.who ?? "");
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (el == null) return;
    el.focus();
    el.select();
  }, []);

  return (
    <input
      {...NO_SPELLCHECK}
      ref={ref}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => ed.commitWaiting(task.id, value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          ed.commitWaiting(task.id, value);
        }
      }}
      placeholder="waiting on whom? (optional — enter to save)"
      className="min-w-0 flex-1 bg-transparent text-[12px] italic text-ink-soft outline-none placeholder:not-italic placeholder:text-ink-faint"
      aria-label="Waiting on"
    />
  );
}

/** Inline "why won't you do this?" field, shown just after a fresh skip. */
export function ReasonInput({ task }: { task: Task }) {
  const ed = useEditor();
  const [value, setValue] = useState(task.wontDo?.reason ?? "");
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (el == null) return;
    el.focus();
    el.select();
  }, []);

  return (
    <input
      {...NO_SPELLCHECK}
      ref={ref}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => ed.commitReason(task.id, value)}
      onKeyDown={(e) => {
        // Enter and Escape both save-and-exit (matching the title editor), so an
        // unmount-time blur can only ever re-commit the same value — never a
        // value the user meant to discard.
        if (e.key === "Enter" || e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          ed.commitReason(task.id, value);
        }
      }}
      placeholder="why? (optional — enter to save)"
      className="min-w-0 flex-1 bg-transparent text-[12px] italic text-ink-soft outline-none placeholder:not-italic placeholder:text-ink-faint"
    />
  );
}

export function TaskRow({ task, depth }: { task: Task; depth: number }) {
  const ed = useEditor();
  const isFocused = ed.cursorId === task.id;
  const wontDo = task.wontDo != null;
  const reasonText = task.wontDo?.reason ?? "";
  const hasReason = reasonText !== "";
  const isCurrent = ed.currentId === task.id && isOpen(task);
  const inSelection = ed.selectedIds.includes(task.id);
  const editing = ed.editingId === task.id;
  const reasonEditing = ed.reasonEditId === task.id;
  const waitingEditing = ed.waitingEditId === task.id;
  const waiting = task.waitingOn;
  const waitingDays =
    waiting == null ? 0 : Math.floor((Date.now() - waiting.since) / 86_400_000);
  const peeking = (ed.wrapAll || ed.peekId === task.id) && !editing;
  // What the view filter matched: the title's letters, or else (the filter's
  // other way in) its notes, flagged on the ¶ and marked inside the peek.
  const titleHits =
    ed.filterQuery === "" ? [] : (subsequenceMatch(ed.filterQuery, task.text)?.indices ?? []);
  const notesHit =
    ed.filterQuery !== "" &&
    titleHits.length === 0 &&
    task.notes.toLowerCase().includes(ed.filterQuery.toLowerCase());
  const hasChildren = task.children.length > 0;
  const isCollapsed = ed.collapsed.has(task.id);
  const isDragging = ed.dragId === task.id;
  const [dropPos, setDropPos] = useState<DropPos | null>(null);
  const plannedToday = task.plannedFor === ed.today;
  const progress = hasChildren ? countAll(task) : null;
  // In Today, a task that isn't itself planned for today only shows because a
  // descendant is — dim it so the "for today" items stand out.
  const dimNotToday = ed.view === "today" && !plannedToday && isOpen(task);
  // Only open tasks carry a priority tint — a done/won't-do task shouldn't glow.
  const priorityBg = isOpen(task) ? (PRIORITY_BG[task.priority] ?? "") : "";

  const rowRef = useRef<HTMLDivElement>(null);

  // Swipe (touch viewer only). The row follows the finger sideways; past
  // SWIPE_PX on release it reports the direction. Touch goes through native
  // listeners with `passive: false`, so a sideways move can cancel the page's
  // own scroll and gestures (iOS Safari ignored the earlier pointer-event
  // version: it kept the touch for itself). The mouse (desktop browser) uses
  // pointer events.
  const swipeOn = ed.swipe != null && !editing;
  const [dx, setDx] = useState(0);
  const gesture = useRef<{ x: number; y: number; dx: number; sideways: boolean | null } | null>(null);
  // A swipe ends with a click on the row; that click must not open the sheet.
  const swallowClick = useRef(false);
  const swipeRef = useRef(ed.swipe);
  swipeRef.current = ed.swipe;
  const swipe = useRef({
    begin(x: number, y: number) {
      gesture.current = { x, y, dx: 0, sideways: null };
    },
    /** True when the move is ours (sideways): the caller cancels the browser's. */
    move(x: number, y: number): boolean {
      const g = gesture.current;
      if (g == null) return false;
      const mx = x - g.x;
      const my = y - g.y;
      if (g.sideways == null) {
        if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my)) g.sideways = true;
        else if (Math.abs(my) > 8) g.sideways = false;
      }
      if (g.sideways !== true) return false;
      g.dx = Math.max(-160, Math.min(160, mx));
      setDx(g.dx);
      return true;
    },
    end(id: TaskId) {
      const g = gesture.current;
      gesture.current = null;
      if (g?.sideways !== true) return;
      swallowClick.current = true;
      // Some browsers send no click after a cancelled touch: don't swallow the next real tap.
      setTimeout(() => (swallowClick.current = false), 400);
      setDx(0);
      if (g.dx >= SWIPE_PX) swipeRef.current?.(id, "right");
      else if (g.dx <= -SWIPE_PX) swipeRef.current?.(id, "left");
    },
    cancel() {
      gesture.current = null;
      setDx(0);
    },
  }).current;
  useEffect(() => {
    const el = rowRef.current;
    if (!swipeOn || el == null) return;
    const start = (e: TouchEvent) => {
      const t = e.touches[0];
      if (e.touches.length === 1 && t != null) swipe.begin(t.clientX, t.clientY);
    };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t != null && swipe.move(t.clientX, t.clientY) && e.cancelable) e.preventDefault();
    };
    const end = () => swipe.end(task.id);
    const cancel = () => swipe.cancel();
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", cancel);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", cancel);
    };
  }, [swipeOn, swipe, task.id]);
  const swipeHandlers = swipeOn
    ? {
        onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
          if (e.pointerType === "mouse") swipe.begin(e.clientX, e.clientY);
        },
        onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
          if (e.pointerType === "mouse") swipe.move(e.clientX, e.clientY);
        },
        onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => {
          if (e.pointerType === "mouse") swipe.end(task.id);
        },
      }
    : {};
  useEffect(() => {
    // Re-runs on reorder too (ed.scrollTick), so the focused row follows itself
    // back into view even though its id — and thus isFocused — didn't change.
    if (isFocused) rowRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [isFocused, ed.scrollTick]);

  const caret = (
    <button
      tabIndex={-1}
      onClick={(e) => {
        e.stopPropagation();
        e.currentTarget.blur();
        if (hasChildren) ed.toggleCollapse(task.id);
      }}
      className={[
        "flex shrink-0 items-center justify-center text-ink-faint",
        ed.touch ? "-my-2 -mr-2 h-[38px] w-10" : "h-4 w-4",
        hasChildren ? "visible" : ed.touch ? "hidden" : "invisible",
      ].join(" ")}
      aria-label={isCollapsed ? "Expand" : "Collapse"}
    >
      <Caret open={!isCollapsed} />
    </button>
  );

  const title = (
    editing ? (
      <RowInput task={task} />
    ) : (
      <span
        onClick={(e) => {
          // A modified click is a selection gesture (handled by the row) —
          // don't drop into title editing.
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          if (isFocused) ed.startEdit(task.id);
        }}
        className={[
          ed.touch ? "min-w-0 flex-1 text-[15px] leading-[22px]" : "flex-1 text-[14px]",
          peeking
            ? "whitespace-pre-wrap [overflow-wrap:anywhere]"
            : // One line, on the phone too: a task is a row; the sheet has the rest.
              "truncate",
          peeking && !ed.touch ? "leading-relaxed" : "",
          task.completed || wontDo
            ? "text-ink-faint line-through"
            : waiting != null || dimNotToday
              ? "text-ink-soft"
              : "text-ink",
          task.text === "" ? "text-ink-faint" : "",
        ].join(" ")}
      >
        {task.text === "" ? "Untitled" : renderInline(task.text, titleHits)}
      </span>
    )
  );

  // Everything after the title: reason, waiting, Now, notes, progress, deferral,
  // estimate, calendar, desktop tools, date/horizon. Inline on the desktop; on
  // its own wrapping line under the title in touch layout.
  const meta = (
    <>
      {/* Won't-do reason: an inline field right after a fresh skip; otherwise
          the recorded reason (or a "why?" prompt when none yet). The focused
          row shows a `w` keycap so the edit shortcut is discoverable. */}
      {!editing && reasonEditing ? (
        <ReasonInput task={task} />
      ) : !editing && wontDo && (hasReason || isFocused) ? (
        <span
          onClick={() => isFocused && ed.startReason(task.id)}
          className="flex min-w-0 max-w-[50%] shrink items-center gap-1.5"
        >
          {hasReason ? (
            <span className="min-w-0 truncate text-[12px] italic text-ink-faint" title={reasonText}>
              — {reasonText}
            </span>
          ) : (
            <span className="text-[12px] text-ink-faint">why?</span>
          )}
          {isFocused && <span className="kbd shrink-0">w</span>}
        </span>
      ) : null}

      {/* Blocked on someone else: dimmed like a resolved row, because it isn't
          work you can do — but never struck through, because it isn't done. */}
      {!editing && waitingEditing ? (
        <WaitingInput task={task} />
      ) : !editing && waiting != null ? (
        <button
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            ed.clearWaiting(task.id);
          }}
          title={`Waiting since ${new Date(waiting.since).toLocaleDateString()} — click to unblock`}
          className={[
            "mono flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-[1px] text-[10px] font-medium",
            waitingDays >= WAITING_STALE_DAYS
              ? "bg-bad-soft text-bad"
              : "bg-surface-2 text-ink-soft",
          ].join(" ")}
        >
          waiting{waiting.who != null && waiting.who.trim() !== "" ? `: ${waiting.who}` : ""}
          {waitingDays >= 1 && <span className="opacity-70">· {waitingDays}d</span>}
        </button>
      ) : null}

      {isCurrent && !editing && <WorkChip task={task} />}

      {!editing && task.notes.trim() !== "" && (
        <button
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            ed.togglePeek(task.id);
          }}
          className={[
            "flex shrink-0 items-center gap-1 transition hover:text-ink",
            notesHit ? "rounded-none bg-accent-soft px-1 text-accent" : "text-ink-faint",
          ].join(" ")}
          title={notesHit ? "The filter matched these notes — peek in place (p)" : "Has details — peek in place (p)"}
          aria-label="Peek details"
        >
          <span aria-hidden="true">¶</span>
          {isFocused && !peeking && <span className={`kbd ${NARROW_HIDDEN}`}>p</span>}
        </button>
      )}

      {progress != null && progress.total > 0 && (
        <span className="mono shrink-0 text-[11px] text-ink-faint">
          {progress.done}/{progress.total}
        </span>
      )}

      {/* The deferral ledger, in the ordinary list — not just inside the review.
          Only while the task is still open: once it's resolved the history is
          a curiosity, and the row has enough on it already. */}
      {isOpen(task) && !editing && <DeferralBadges task={task} loudOnly />}

      {task.estimatedMinutes != null && isOpen(task) && !editing && (
        <BlockPips minutes={task.estimatedMinutes} className="opacity-80" />
      )}

      {/* Calendar cue: this task has been blocked out on the calendar. Accented
          when the event is today — the "what did I schedule for today" glance. */}
      {task.scheduledAt != null && isOpen(task) && !editing && (
        <span
          className={[
            "mono flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-[1px] text-[10px] font-medium",
            isOnDay(task.scheduledAt, ed.today)
              ? "bg-accent-soft text-accent"
              : "bg-surface-2 text-ink-faint",
          ].join(" ")}
          title={`On your calendar · ${new Date(task.scheduledAt).toLocaleString()}`}
        >
          <CalIcon />
          {clockLabelFromMs(task.scheduledAt)}
        </span>
      )}

      {/* The id chip and the zoom button live on the focused row only. They
          used to sit invisible on every row until hovered, which held ~68px
          of each title back on every row of the list. (⌘k has both too.) On a
          narrow row the id gives way to the title. */}
      {!editing && !ed.touch && isFocused && (
        <button
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            void copyText(task.id);
          }}
          className={`mono shrink-0 rounded-sm bg-surface-2 px-1 py-[1px] text-[10px] text-ink-faint transition hover:text-ink ${NARROW_HIDDEN}`}
          aria-label={`Task id ${task.id} — click to copy`}
          title={`${task.id} · click to copy`}
        >
          {task.id.slice(0, 4)}
        </button>
      )}

      {!ed.touch && isFocused && (
        <button
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            ed.zoomInto(task.id);
          }}
          className="grid h-5 w-5 shrink-0 place-items-center rounded-sm text-ink-faint transition hover:text-ink"
          aria-label="Zoom into task"
          title="Zoom in (⌥↵)"
        >
          <FocusIcon />
        </button>
      )}

      {task.plannedFor != null && isOpen(task) && (ed.view !== "today" || task.plannedFor < ed.today) && (
        <span
          className={[
            "mono shrink-0 rounded-sm px-1.5 py-[1px] text-[10px] font-medium",
            // Overdue reads in plain red text, no box: on a Today with a
            // pile of leftovers the boxes made a red column (21 dic), and
            // the banner above already says how many are late.
            task.plannedFor < ed.today
              ? "text-bad/80"
              : plannedToday
                ? "bg-accent-soft text-accent"
                : "bg-surface-2 text-ink-faint",
          ].join(" ")}
        >
          {relativeLabel(task.plannedFor, ed.today)}
        </span>
      )}

      {task.horizon != null && !ed.bucketed && isOpen(task) && ed.view !== "today" && (
        <span className="mono shrink-0 rounded-sm bg-surface-2 px-1.5 py-[1px] text-[10px] font-medium text-ink-soft">
          {horizonLabel(task, ed.today)}
        </span>
      )}
    </>
  );

  const row = (
      <div
        ref={rowRef}
        draggable={ed.canDrag && !editing}
        {...swipeHandlers}
        onClick={(e) => {
          if (swallowClick.current) {
            swallowClick.current = false;
            return;
          }
          if (e.metaKey || e.ctrlKey) ed.toggleSelect(task.id); // ⌘-click: discontiguous
          else if (e.shiftKey) ed.rangeSelect(task.id); // ⇧-click: range
          else ed.select(task.id);
        }}
        onDoubleClick={() => ed.openDetail(task.id)}
        onDragStart={(e) => {
          if (!ed.canDrag) return;
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", task.id);
          ed.beginDrag(task.id);
        }}
        onDragEnd={() => {
          ed.endDrag();
          setDropPos(null);
        }}
        onDragOver={(e) => {
          // Only a legal target opts into the drop (preventDefault); otherwise the
          // browser shows a "no-drop" cursor — so you can't drop into own subtree.
          if (!ed.dropAllowed(task.id)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          const rect = rowRef.current?.getBoundingClientRect();
          if (rect == null) return;
          const frac = (e.clientY - rect.top) / rect.height;
          const pos: DropPos = frac < 0.28 ? "before" : frac > 0.72 ? "after" : "child";
          setDropPos((p) => (p === pos ? p : pos));
        }}
        onDragLeave={(e) => {
          if (!rowRef.current?.contains(e.relatedTarget as Node | null)) setDropPos(null);
        }}
        onDrop={(e) => {
          if (ed.dropAllowed(task.id) && dropPos != null) {
            e.preventDefault();
            ed.dropOn(task.id, dropPos);
          }
          setDropPos(null);
        }}
        className={[
          // A size container, so a chip can step aside when the row is narrow
          // (a small window, the details panel open, a deep subtask).
          "group relative flex gap-2 rounded-sm pr-2 cursor-default select-none [container-type:inline-size]",
          ed.touch ? "border-b border-line/70 py-2.5" : "py-[5px]",
          peeking || ed.touch ? "items-start" : "items-center",
          // The priority tint wins over the current and selected backgrounds,
          // which mark themselves with a ring instead: priority is set on the
          // focused row, and the focused row is always selected, so a grey that
          // replaced the red hid it until focus moved elsewhere.
          isCurrent
            ? `${priorityBg || "bg-accent-soft/40"} ring-1 ring-inset ring-accent/40`
            : inSelection && !editing
              ? priorityBg
                ? `${priorityBg} ring-1 ring-inset ring-line-strong`
                : "bg-surface-2"
              : priorityBg
                ? `${priorityBg} hover:bg-surface-2/60`
                : "hover:bg-surface-2/60",
          isDragging ? "opacity-40" : "",
          dropPos === "child" ? "ring-1 ring-inset ring-accent/70 bg-accent-soft/40" : "",
        ].join(" ")}
        style={{
          paddingLeft: `${depth * 22 + 6}px`,
          ...(dx !== 0 ? { transform: `translateX(${dx}px)`, background: "var(--bg)" } : {}),
        }}
      >
        {isFocused && (
          <span className="absolute left-0 top-[6px] bottom-[6px] w-[2px] bg-accent" />
        )}
        {dropPos === "before" && (
          <span className="pointer-events-none absolute -top-[1px] left-0 right-0 h-[2px] bg-accent" />
        )}
        {dropPos === "after" && (
          <span className="pointer-events-none absolute -bottom-[1px] left-0 right-0 h-[2px] bg-accent" />
        )}

        {/* On touch the caret moves to the far right, away from the checkbox. */}
        {!ed.touch && caret}

        <button
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            // The ✕ box reopens a skip; otherwise it's the ordinary done toggle.
            if (wontDo) ed.reopen(task.id);
            else ed.toggle(task.id);
          }}
          aria-label={
            task.completed
              ? "Mark incomplete"
              : wontDo
                ? "Won’t do — click to reopen"
                : "Mark complete"
          }
          className={[
            "flex shrink-0 items-center justify-center rounded-sm border transition-colors",
            // Touch: a bigger box, and an invisible halo that widens the tap
            // target without pushing the title away.
            ed.touch
              ? "relative h-[22px] w-[22px] after:absolute after:-inset-2.5 after:content-['']"
              : "h-[17px] w-[17px]",
            task.completed
              ? "border-good bg-good text-white"
              : wontDo
                ? "border-bad bg-bad text-white"
                : "border-line-strong text-transparent hover:border-ink-soft",
          ].join(" ")}
        >
          {wontDo ? <XIcon /> : <CheckIcon />}
        </button>

        {ed.touch ? (
          <>
            {title}
            {/* Beside the title, not under it: one task, one row. */}
            <div className="flex max-w-[34%] shrink-0 items-center justify-end gap-1 overflow-hidden pt-[3px] empty:hidden">
              {meta}
            </div>
            {/* No caret on touch: a target that small sat next to the checkbox.
                Subtasks show and hide from the left-swipe panel. */}
          </>
        ) : (
          <>
            {title}
            {meta}
          </>
        )}
      </div>
  );

  return (
    <>
      {swipeOn ? (
        <div className="relative overflow-hidden">
          {dx !== 0 && (
            <div
              aria-hidden="true"
              className={[
                "absolute inset-0 flex items-center px-4 text-[13px] font-medium",
                dx > 0 ? "justify-start" : "justify-end",
                dx > 0
                  ? Math.abs(dx) >= SWIPE_PX ? "bg-good text-white" : "bg-good-soft text-good"
                  : Math.abs(dx) >= SWIPE_PX ? "bg-accent text-bg" : "bg-accent-soft text-accent",
              ].join(" ")}
            >
              {dx > 0 ? (task.completed ? "↺ Reopen" : "✓ Done") : "Decide…"}
            </div>
          )}
          {row}
        </div>
      ) : (
        row
      )}

      {/* The peek body (`p`): the task's notes, rendered in place under the
          unwrapped title. Aligned with the title text, not the checkbox. */}
      {peeking && task.notes.trim() !== "" && (
        <div
          className="mb-1.5 mr-2 rounded-sm border-l-2 border-accent/40 bg-surface-2/60 px-3 py-2 text-[13px] leading-relaxed text-ink-soft"
          style={{ marginLeft: `${depth * 22 + 55}px` }}
        >
          {renderBlock(task.notes, ed.filterQuery)}
        </div>
      )}

      {hasChildren &&
        !isCollapsed &&
        task.children.map((child) => (
          <TaskRow key={child.id} task={child} depth={depth + 1} />
        ))}
    </>
  );
}
