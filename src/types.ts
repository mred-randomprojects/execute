// ─── Core domain types ──────────────────────────────────────────────

/** Branded id so a TaskId can never be confused with a plain string. */
export type TaskId = string & { readonly __brand: "TaskId" };
export type ProjectId = string & { readonly __brand: "ProjectId" };
export type ProjectRowId = string & { readonly __brand: "ProjectRowId" };
export type RecurrenceId = string & { readonly __brand: "RecurrenceId" };
export type HabitId = string & { readonly __brand: "HabitId" };
export type OutlineId = TaskId | ProjectRowId;

/** Local-calendar date, "YYYY-MM-DD". The unit the whole app reasons in. */
export type ISODate = string;

export type TaskPriority = 1 | 2 | 3 | 4;

/**
 * A soft, fuzzy sense of "when" — distinct from a concrete `plannedFor` date.
 * Week/month horizons are anchored to a real period (`anchor` is a week key
 * "YYYY-Www" or month key "YYYY-MM"); "someday" has no anchor. Horizons never
 * go overdue — only concrete dates do.
 */
export type HorizonUnit = "week" | "month" | "someday";

export interface Horizon {
  unit: HorizonUnit;
  anchor: string | null;
}

/**
 * A deliberate "won't do" / intentionally-skipped resolution. Distinct from
 * `completed`: the task is *resolved* (never overdue, off the counts) but
 * consciously declined rather than accomplished. Mutually exclusive with
 * `completed` — setters clear one when setting the other. `reason` is optional
 * (captured inline, like the review’s reasons); `at` is when it was skipped.
 */
export interface WontDo {
  reason: string | null;
  at: number;
}

/**
 * Blocked on someone else. NOT a resolution — the task is still open and still
 * yours eventually; it just isn't yours *today*.
 *
 * Before this existed, a task waiting on a reply had nowhere honest to go. It
 * couldn't be finished, so it failed the day; it couldn't be declined, because
 * you still want it; so it got postponed, again and again, until it was a zombie
 * in the backlog with a postpone count that blamed you for someone else's
 * silence. A blocked task now never goes overdue and steps out of the day's
 * tally without being resolved, because holding you to a deadline you don't
 * control teaches you to ignore deadlines.
 *
 * The obvious failure mode is a task that sits here forever, which is exactly
 * the zombie this replaces — so `since` is shown, and the weekly review lists
 * what you're waiting on, oldest first.
 */
export interface WaitingOn {
  /** Who or what it's blocked on. Optional: sometimes you only know it isn't you. */
  who: string | null;
  since: number;
}

/** Past this many days, a "waiting" badge stops being neutral and starts nagging. */
export const WAITING_STALE_DAYS = 14;

/**
 * v23: the task you're working on — at most one at a time (see store/work).
 *
 * In progress is a state, the timer is its sessions: while the task is in
 * progress and its last session is open, time runs. The Mac sleeping, or the
 * app being closed, closes the session but leaves the task in progress
 * ("paused"), so what you were on survives the night and `s` picks it back up.
 * Completing, declining, blocking or trashing the task stops it for good.
 */
export interface InProgress {
  /** When this stretch of being in progress began (resuming keeps it). */
  since: number;
}

/** One stretch of time on a task. `end: null` = running now. */
export interface WorkSession {
  start: number;
  end: number | null;
}

/** "Currently: …" — where you are in the task, kept as a dated trail. */
export interface ProgressNote {
  at: number;
  text: string;
}

// ─── Recurrence (repeating tasks) ───────────────────────────────────
//
// A recurrence is a *definition*, not a spawned task: a task template plus a
// rule. On days the rule fires, the template surfaces in Today as a suggestion
// the user can accept (which materializes a real, dated commitment). Templates
// live in their own array, never in `tasks`, so they can never reckon or be
// counted — only accepted instances do.

export type RecurrenceFreq = "day" | "week" | "month" | "year";

/** When a recurrence stops offering itself. */
export type RecurrenceEnds =
  | { kind: "never" }
  | { kind: "on"; date: ISODate }
  | { kind: "after"; count: number };

/**
 * An RRULE-ish spec matching the familiar calendar "Repeat" UI. `anchor` is the
 * reference day the cadence is measured from (also the day-of-month for monthly
 * and the month/day for yearly). `weekdays` (ISO 1=Mon…7=Sun) only applies to
 * the weekly frequency.
 */
export interface RecurrenceRule {
  freq: RecurrenceFreq;
  interval: number; // "every N" — always >= 1
  weekdays: number[]; // ISO weekdays; meaningful only when freq === "week"
  anchor: ISODate;
  ends: RecurrenceEnds;
}

export interface Recurrence {
  id: RecurrenceId;
  /** The task subtree spawned on acceptance (children preserved verbatim). */
  template: Task;
  rule: RecurrenceRule;
  createdAt: number;
  /**
   * v18: when the rule or template last changed — the merge's clock for
   * recurrences (newest wins per recurrence). Stamped at the store's choke point.
   */
  updatedAt: number;
}

// ─── Habits ─────────────────────────────────────────────────────────
//
// A habit is not a task. A task is finished once; a habit is never finished —
// it is *kept*, a day at a time, and what matters is the pattern, not any one
// day. So habits live in their own array, outside `tasks`, for the same reason
// recurrences do: nothing in here can go overdue or touch the day's
// counts. A missed habit is information, not a debt the app makes you settle.
// The design and the lessons behind it: docs/habits.md.

/**
 * What a day says about a habit. A day with no mark is *unlogged* — scored as
 * a miss once it's over, but also what the sidebar badge and ⌘k → Log habits
 * ask about, because forgetting to log is not the same as not doing.
 *
 *   • `done` — kept.
 *   • `skip` — a deliberate rest day (sick, travelling, a planned day off). It
 *     neither counts for the habit nor against it: strength holds, the streak
 *     survives, and a weekly target shrinks in proportion.
 *   • `missed` — answered "not today". Scored exactly like an unlogged day; it
 *     only records that the question was asked and answered, so nothing asks
 *     again.
 */
export type HabitMark = "done" | "skip" | "missed";

/** How often a KPI is asked for: one number a day, a week or a month. */
export type KpiEvery = "day" | "week" | "month";

/**
 * v21: what makes a habit a KPI — a number logged per day instead of a yes/no
 * ("dizzy spells today: 0 / 1 / 2 / 3+", "worst one, 0–10", a monthly
 * questionnaire score 0–100). A KPI is measured, not kept: no strength, no
 * streak, no target — only the values, asked at the same moments a habit is.
 */
export interface HabitMeasure {
  min: number;
  max: number;
  /** The top of the range means "or more" — 3 reads "3+". */
  openTop: boolean;
  every: KpiEvery;
}

export interface Habit {
  id: HabitId;
  name: string;
  /**
   * The cue — "after I pour my coffee", "at 7am in the kitchen". Optional, but
   * an implementation intention (when + where, chained to something you already
   * do) is the best-evidenced lever there is for a new behaviour to stick.
   */
  cue: string;
  /**
   * v26: the category it's listed under — "Sprint", "Morning", "Football".
   * `""` = none. The Habits view groups by it (uncategorized first, then the
   * categories alphabetically), and ⌥↑/↓ moves a habit within its category.
   * A plain string, not a separate entity: renaming a category means moving
   * its habits, and an emptied category simply stops existing.
   */
  category: string;
  /**
   * How many days a week this is meant to happen, 1–7. 7 = daily. A weekly
   * count instead of fixed weekdays on purpose: "3× a week" survives a week
   * whose Monday went sideways, "Mon/Wed/Fri" doesn't.
   */
  perWeek: number;
  /** Marked days. A missing key = unlogged. */
  checks: Record<ISODate, HabitMark>;
  /** v21: `null` = a yes/no habit; set = a KPI, logged in {@link Habit.values}. */
  measure: HabitMeasure | null;
  /**
   * v21: a KPI's logged numbers, by day. A missing key = unlogged. Shares the
   * per-day clock with `checks` ({@link Habit.checkedAt}).
   */
  values: Record<ISODate, number>;
  /**
   * v25: a line about the day — "Steamed broccoli!", "only 10 minutes, but
   * did it" — on a habit or a KPI, by day. A missing key = no note. Part of the
   * day's entry, so it shares the per-day clock with `checks` and `values`
   * ({@link Habit.checkedAt}) and travels with them in the merge.
   */
  notes: Record<ISODate, string>;
  /**
   * v20: when each day's mark last changed, clears included (a cleared day
   * keeps its stamp and loses its `checks` entry). The merge's clock for
   * check-ins: newest per day wins, so the phone and the desktop marking the
   * same habit on different days — or the same day — never lose a mark.
   * Stamped at the store's choke point (and by the phone's intent).
   */
  checkedAt: Record<ISODate, number>;
  /** Retired from the active list (history kept). `null` = active. */
  archivedAt: number | null;
  /**
   * v22: where it sits in the list (⌥↑/↓) — smaller first, ties by createdAt
   * then id. Starts as createdAt, so a new habit goes last. An own field: the
   * newer `updatedAt` wins it in the merge.
   */
  rank: number;
  createdAt: number;
  /**
   * The merge's clock for the habit's own fields (name, cue, target,
   * archived) — newest wins per habit. Check-ins have their own, per day
   * ({@link Habit.checkedAt}). Stamped at the store's choke point.
   */
  updatedAt: number;
}

export interface Project {
  id: ProjectId;
  name: string;
  color: string;
  createdAt: number;
  /** v18: when the name or colour last changed — the merge's clock for projects. */
  updatedAt: number;
}

export interface Task {
  id: TaskId;
  projectId: ProjectId;
  text: string;
  notes: string;
  completed: boolean;
  completedAt: number | null;
  /**
   * When set, the task is "won't do" — intentionally skipped (see {@link WontDo}).
   * Mutually exclusive with `completed`; both false/null = an open task. Skipped
   * leaves never reckon and are dropped from the done/total counts.
   */
  wontDo: WontDo | null;
  /**
   * Blocked on someone else — see {@link WaitingOn}. Cleared by completing or
   * declining the task, since both settle it.
   */
  waitingOn: WaitingOn | null;
  /** v23: being worked on — see {@link InProgress}. Cleared when the task settles. */
  inProgress: InProgress | null;
  /** v23: the time spent on it, oldest first. Never counted for its children. */
  sessions: WorkSession[];
  /** v23: the "currently: …" notes, oldest first; the last one is where you are. */
  progress: ProgressNote[];
  children: Task[];
  createdAt: number;
  /**
   * Wall-clock ms of the last change to any of this task's *own* fields (not
   * its children). Stamped automatically at the store's mutation choke point.
   * A deletion is judged against it (edit after delete resurrects), and it
   * breaks ties between equal field-group clocks — see {@link Task.clocks}.
   */
  updatedAt: number;
  /**
   * v24: one clock per field group — when the task's text, notes, status,
   * work, schedule… last changed (see {@link TASK_FIELD_MERGE}). The merge
   * resolves each group on its own, newest clock first, so the phone
   * completing a task and the desktop pausing its timer, or an offline laptop
   * completing it while the phone adds a note, both survive. A group with no
   * entry (everything before v24) has clock 0; on a tie the newer `updatedAt`
   * decides, which is exactly how a whole task merged before.
   */
  clocks: TaskClocks;
  /**
   * v18: order among siblings, as a fractional rank (see store/rank). Siblings
   * are kept sorted by it; "" means not ranked yet. Assigned at the store's
   * choke point (store/placement), never by hand.
   */
  rank: string;
  /**
   * v18: when this task's parent or rank last changed — placement's own clock,
   * so the merge can resolve a move independently of a content edit.
   */
  movedAt: number;
  priority: TaskPriority;
  /**
   * The day this task is committed to. `null` = no concrete date.
   * "Today" = an incomplete *leaf* whose plannedFor === today's date.
   * A task with incomplete children is a container, never itself "today".
   * A concrete date is what makes a task overdue once the day passes.
   */
  plannedFor: ISODate | null;
  /**
   * Fuzzy "when" bucket (this/next week, this/next month, someday). Mutually
   * exclusive with `plannedFor` — at most one is set; both null = Inbox.
   */
  horizon: Horizon | null;
  labels: string[];
  estimatedMinutes: number | null;
  /**
   * How many times this task has been deliberately *re-committed unchanged* after
   * it came due — kept for today or carried to tomorrow, in the task review or by
   * moving an overdue task in the list (rather than finished, deferred, or dropped).
   * Drives the "carried N×" badge so chronic dodging stays visible. Never reset.
   */
  carriedCount: number;
  /**
   * How many times this task has been deliberately *pushed to another day* after
   * it came due — the task review's postpone, or moving an overdue task anywhere
   * but today.
   *
   * The counterpart to {@link carriedCount}, and the more important of the two:
   * keeping a task for today at least keeps the commitment, while postponing is
   * the cheap exit — one keystroke, and until this existed, invisible. A task
   * could go to the backlog fifteen times over four months and the app would
   * never once mention it. Postponing stays allowed (a mindful "not today" beats
   * a silent overrun) but it is now *counted*, so chronic deferral has to answer
   * for itself. Monotonic, never reset.
   */
  postponedCount: number;
  /**
   * If this task was materialized from a recurrence, the source recurrence id
   * (set on the instance root only) — used to suppress re-suggesting while the
   * instance is still open. `null` for ordinary tasks.
   */
  recurrenceId: RecurrenceId | null;
  /** Which occurrence (its firing day) this instance represents. `null` otherwise. */
  occurrenceDate: ISODate | null;
  /**
   * Wall-clock ms of the calendar event this task was most recently sent to (via
   * "Add to calendar"). Deliberately *decoupled* from any real event: we keep no
   * event id and never read the calendar back, so one task can spawn many events
   * and this is only a lightweight "when did I last block time for this" stamp —
   * it drives the row's calendar badge and the "scheduled today" cue. `null` =
   * never calendared. See src/store/calendar.ts.
   */
  scheduledAt: number | null;
}

/**
 * v24: the groups a task's own fields merge in. A group is fields that change
 * together and must stay consistent with each other — completing sets the
 * flag and its time and clears a won't-do in one go, so "status" is merged as
 * one — and each group carries its own clock in {@link Task.clocks}.
 */
export type TaskClockGroup =
  | "text"
  | "notes"
  | "status"
  | "work"
  | "schedule"
  | "project"
  | "priority"
  | "estimate"
  | "recurrence"
  | "calendar";

/** When each field group last changed. A missing group = clock 0. */
export type TaskClocks = Partial<Record<TaskClockGroup, number>>;

/** A task's own content: everything but identity, children, stamps and placement. */
export type TaskOwnField = Exclude<
  keyof Task,
  "id" | "children" | "createdAt" | "updatedAt" | "clocks" | "rank" | "movedAt"
>;

/**
 * How each own field merges: in its clock group, or without a clock — labels
 * as a set (union), the deferral counters as monotonic counts (max). Listing
 * every field makes a new one a compile error until it says how it merges.
 */
export const TASK_FIELD_MERGE: Record<TaskOwnField, TaskClockGroup | "union" | "max"> = {
  text: "text",
  notes: "notes",
  completed: "status",
  completedAt: "status",
  wontDo: "status",
  waitingOn: "status",
  inProgress: "work",
  sessions: "work",
  progress: "work",
  plannedFor: "schedule",
  horizon: "schedule",
  projectId: "project",
  priority: "priority",
  estimatedMinutes: "estimate",
  recurrenceId: "recurrence",
  occurrenceDate: "recurrence",
  scheduledAt: "calendar",
  labels: "union",
  carriedCount: "max",
  postponedCount: "max",
};

export type ThemeName = "slate" | "ivory" | "carbon" | "bordeaux";

/**
 * Per-command usage stats behind the command palette's frecency ranking
 * (Raycast-style: frequently *and* recently used commands float to the top).
 * Keyed by {@link import("./components/CommandPalette").Command}'s `id`.
 * `count` is how many times the command was run from the palette; `lastUsedAt`
 * is the wall-clock ms of the most recent run. A per-device preference —
 * writer wins on cloud merge, like {@link AppState.theme}.
 */
export interface CommandUsage {
  count: number;
  lastUsedAt: number;
}

/**
 * The atom of the effort estimate: a task's `estimatedMinutes` is presented and
 * edited in whole "blocks" of this many minutes (one block ≈ a short focused
 * sitting). 1 block = 20m, 3 blocks = 1h — a deliberately shallow scale.
 */
export const BLOCK_MINUTES = 20;

/** Default daily capacity, in blocks (~4h of estimated task-work). Editable. */
export const DEFAULT_CAPACITY_BLOCKS = 12;

/**
 * What one day amounted to. Sealed as the day is lived (upserted while the app is
 * open on that date), because it can't be reconstructed later: once a leftover is
 * postponed to next Tuesday, nothing in the task tree remembers it was ever
 * promised to a Thursday in March.
 *
 * `closedAt` is the whole point. A day is **closed** when every commitment it
 * carried has an outcome — finished, consciously declined, or faced
 * as an overdue task and moved on purpose. Not "you did everything": that is unreachable
 * on a bad day, and a target you can miss by having a bad day is a target that
 * teaches you to stop looking. Closing is achievable every single day, and it
 * rewards exactly what the app is for — a mindful postpone over a silent overrun.
 */
export interface DayRecord {
  date: ISODate;
  /** Commitments the day carried — today-leaves, including won't-do ones. */
  committed: number;
  done: number;
  /**
   * Estimated minutes on the work actually finished that day. The empirical
   * answer to "how much fits in a day" — the number `dailyCapacityBlocks` is
   * supposed to be, but which has only ever been *declared*.
   */
  doneMinutes: number;
  /** Consciously declined ("won't do") — a resolution, not a failure. */
  skipped: number;
  /**
   * When the day FIRST reached "nothing open, nothing overdue". Stamped once and
   * never cleared: committing to something new at 6pm is new work, and it doesn't
   * un-earn the moment you got to zero.
   */
  closedAt: number | null;
}

/** Roughly thirteen months of day records — enough for a year-long heatmap. */
export const MAX_DAY_RECORDS = 400;

/**
 * How present the app is while its window isn't.
 *
 * Overdue work, the capacity meter and the deferral ledger all assume the app
 * gets opened. Nothing in the product made that happen: closed, Execute had no
 * menu-bar item, no badge, no way to be reached — all of it was conditional on
 * remembering a thing whose job is to be remembered *for* you. Passive only:
 * the morning and shutdown notifications are gone, nothing here interrupts.
 *
 * Desktop-only and per-device (writer wins on cloud merge): a menu bar and a
 * login item belong to a machine, not to an account.
 */
export interface Presence {
  /** Menu-bar item showing what's left today (`✓` at zero). Passive — pull, not push. */
  tray: boolean;
  /** Launch Execute at login. Off by default: it adds a system-level login item. */
  openAtLogin: boolean;
}

export function defaultPresence(): Presence {
  return {
    tray: true,
    // Off by default. Everything else here lives inside the app and is undone by
    // flipping it back; a login item shows up in the OS's own settings, and
    // adding one uninvited is the kind of thing that gets an app deleted.
    openAtLogin: false,
  };
}

/** A task removed from the tree, retained in the Trash so deletes are reversible. */
export interface TrashedTask {
  task: Task;
  deletedAt: number;
}

/**
 * A bare "this id is gone" record — no payload, not user-visible.
 *
 * The merge cannot tell "the cloud has X and I've never seen it" (another
 * device's add → graft it back) from "the cloud has X and I deleted it" (→ drop
 * it) without being told. {@link TrashedTask} used to be the only thing telling
 * it, which left three ways to delete something that came straight back:
 *
 *   • undoing a *create* — the task leaves the tree without ever entering the
 *     Trash, so nothing recorded that it was gone;
 *   • emptying or purging the Trash — which deletes the very record that was
 *     holding the delete down, so the next pull read the other device's copy
 *     back and the Trash refilled itself;
 *   • deleting a recurrence — merged by a plain union of ids, with no notion
 *     of deletion at all.
 *
 * So deletion is recorded separately from the Trash: the Trash is the *undo*
 * affordance (it keeps the whole task so you can restore it), and this is the
 * *merge* record (it keeps only enough to out-vote a stale copy). Emptying the
 * Trash discards the payload and keeps this.
 *
 * `id` is a {@link TaskId}, a {@link RecurrenceId} or a {@link HabitId} — all
 * nanoids, so they never collide, and the merge asks the same question of all.
 */
export interface Tombstone {
  id: string;
  deletedAt: number;
  /**
   * True once the restorable copy was deliberately thrown away — "Delete for
   * good", or "Empty the trash".
   *
   * Recording the deletion alone is not enough to make emptying the Trash
   * stick, because the merge rebuilds the Trash from whichever side still has
   * the entry: the other device's copy would simply refill it, deleted but
   * undeleted-looking. So the two states have to be told apart — *gone, still
   * restorable* from *gone, and you said you meant it* — and only this second
   * one drops the payload everywhere.
   */
  purged: boolean;
}

/**
 * How long a tombstone is kept. Deletions have to be remembered longer than it
 * takes every device to hear about them, but not forever — an unbounded list is
 * the bug this feature would otherwise become, in a document that already has to
 * fit in one Firestore write.
 *
 * The trade-off this buys: a device that has been offline for longer than this,
 * still holding a copy of something deleted elsewhere, will graft it back on its
 * next sync. Three months is far outside the "phone in a drawer for a fortnight"
 * case this app actually has, and the failure is a task reappearing — not one
 * disappearing.
 */
export const TOMBSTONE_TTL_DAYS = 90;

/** Hard cap on tombstones, newest kept. A backstop under {@link TOMBSTONE_TTL_DAYS}. */
export const MAX_TOMBSTONES = 2000;

/**
 * One record per id (the newest), expired entries dropped, newest first, capped.
 * Shared by the read path and the merge so a document can never come back from
 * either one holding a set the other would have trimmed.
 */
export function pruneTombstones(list: Tombstone[], now: number = Date.now()): Tombstone[] {
  const horizon = now - TOMBSTONE_TTL_DAYS * 86_400_000;
  const byId = new Map<string, Tombstone>();
  for (const t of list) {
    if (t.id === "" || t.deletedAt < horizon) continue;
    const prev = byId.get(t.id);
    if (prev == null) {
      byId.set(t.id, t);
      continue;
    }
    byId.set(t.id, {
      id: t.id,
      // Newest wins: a re-delete after a restore is the record that should count.
      deletedAt: Math.max(prev.deletedAt, t.deletedAt),
      // …but `purged` is a latch, not a value to be outvoted. Throwing the copy
      // away can't be undone, and OR-ing keeps this commutative, so two devices
      // reduce the same set to the same answer whichever order they see it in.
      purged: prev.purged || t.purged,
    });
  }
  return [...byId.values()]
    .sort((a, b) => b.deletedAt - a.deletedAt)
    .slice(0, MAX_TOMBSTONES);
}

/** Accountability events. Optional reasons can later be fed to an AI for analysis. */
export type LogAction =
  | "completed"
  | "uncompleted"
  | "postponed"
  | "dropped"
  | "brokeDown"
  | "kept"
  | "skipped";

export interface LogEntry {
  id: string;
  taskId: TaskId;
  taskText: string;
  action: LogAction;
  reason: string | null;
  at: number;
  date: ISODate;
}

/**
 * What a line of the action history records: the action itself, or a later move
 * back and forth over it. Undo and redo are events in their own right — the log
 * is append-only, so it tells you what actually happened, not what survived.
 */
export type ActionLogKind = "do" | "undo" | "redo";

/**
 * One line of the append-only action history (the `⌘ y` panel). Deliberately
 * light — a sentence and a timestamp, never a state snapshot — so the whole log
 * can be persisted and synced without weighing the document down. The undoable
 * *snapshots* live in memory only (see the undo stack in src/store/store); `id`
 * is the join between the two, so the panel can tell which lines are still
 * reachable by undo in this session.
 */
export interface ActionLogEntry {
  id: string;
  /** Human sentence, written at the mutation site, e.g. `Complete “Buy milk”`. */
  label: string;
  kind: ActionLogKind;
  at: number;
}

/** How many action-history lines to keep. Trimmed oldest-first. */
export const ACTION_LOG_LIMIT = 200;

/** The single persisted document. */
export interface AppState {
  schemaVersion: number;
  projects: Project[];
  tasks: Task[];
  /** Recurrence definitions (templates + rules). Never counted or reckoned. */
  recurrences: Recurrence[];
  /** v19: habits and their check-ins. Never counted or reckoned — see {@link Habit}. */
  habits: Habit[];
  trash: TrashedTask[];
  /**
   * Ids that have been deleted, so another device's surviving copy is merged as
   * a deletion rather than grafted back as a new task. See {@link Tombstone} for
   * why this is separate from {@link AppState.trash}. Written centrally at the
   * store's mutation choke points, so no delete path can forget to.
   */
  tombstones: Tombstone[];
  log: LogEntry[];
  theme: ThemeName;
  /** Last calendar date the app was opened — drives rollover detection. */
  lastOpenedDate: ISODate | null;
  /** Dev-only: pretend "today" is this date, to exercise the rollover ritual. */
  devDateOverride: ISODate | null;
  /**
   * How many 20-minute {@link BLOCK_MINUTES} blocks the user reckons they can
   * take on in a day. Drives the over-commit strip over Today — a
   * gauge, never a hard cap. A per-user setting (writer-wins on cloud merge).
   */
  dailyCapacityBlocks: number;
  /**
   * "Wrap all": every task row renders as if peeked (`p`) — full title
   * unwrapped, notes inline below. Toggled from ⌘K. A per-device preference;
   * writer wins on cloud merge.
   */
  wrapAll: boolean;
  /**
   * Hide completed and won't-do tasks from the task views. Was component
   * state, so every launch quietly turned it back off. A per-device
   * preference; writer wins on cloud merge.
   */
  hideCompleted: boolean;
  /**
   * Command-palette usage stats keyed by command id — the memory behind its
   * frecency ranking (see {@link CommandUsage}). Empty until the first palette
   * run. A per-device preference; writer wins on cloud merge.
   */
  commandUsage: Record<string, CommandUsage>;
  /**
   * Append-only history of everything you did, newest first, capped at
   * {@link ACTION_LOG_LIMIT}. Written at the store's single mutation choke
   * point, so nothing can change without leaving a line. Never rolled back —
   * undoing an action *adds* a line rather than erasing one. Merged as a union
   * across devices, so the log reads as one trail.
   */
  actionLog: ActionLogEntry[];
  /** Menu bar / login item — see {@link Presence}. Per-device. */
  presence: Presence;
  /**
   * One record per day the app has seen, oldest first, capped at
   * {@link MAX_DAY_RECORDS}. The spine of the closing streak and the heatmap —
   * see {@link DayRecord} for why this is stored rather than derived.
   */
  days: DayRecord[];
}

export const SCHEMA_VERSION = 26;
export const DEFAULT_PROJECT_ID = "project-inbox" as ProjectId;
export const PROJECT_ROW_PREFIX = "project:";

export function projectRowId(projectId: ProjectId): ProjectRowId {
  return `${PROJECT_ROW_PREFIX}${projectId}` as ProjectRowId;
}

export function isProjectRowId(id: OutlineId | string | null): id is ProjectRowId {
  return typeof id === "string" && id.startsWith(PROJECT_ROW_PREFIX);
}

export function projectIdFromRowId(id: ProjectRowId): ProjectId {
  return id.slice(PROJECT_ROW_PREFIX.length) as ProjectId;
}

export const PROJECT_COLORS = [
  "#2f4b8f",
  "#8c4b2f",
  "#2f735f",
  "#7c3f64",
  "#7a651f",
  "#4f5f9f",
  "#6d5f86",
  "#4e7135",
] as const;

type ProjectColorKey = (typeof PROJECT_COLORS)[number];

/**
 * How each stored colour is painted. The stored values are keys: two of them
 * were near-identical blues and all were too dark on Carbon, so what is drawn
 * is a set of clearly different hues that read on every theme, and no saved
 * project had to change.
 */
const PROJECT_PAINT: Record<ProjectColorKey, string> = {
  "#2f4b8f": "#4a7de0",
  "#8c4b2f": "#cf6b3f",
  "#2f735f": "#33a37f",
  "#7c3f64": "#c2588f",
  "#7a651f": "#c49a2c",
  "#4f5f9f": "#8a6fe0",
  "#6d5f86": "#2d9fb5",
  "#4e7135": "#83a83a",
};

/** The Inbox isn't a project of its own: a neutral square, never a project's colour. */
const INBOX_PAINT = "#868b96";

function isProjectColor(color: string): color is ProjectColorKey {
  return color in PROJECT_PAINT;
}

/** The colour to draw for a project. Always go through this, never `project.color`. */
export function projectPaint(project: Project): string {
  if (project.id === DEFAULT_PROJECT_ID) return INBOX_PAINT;
  return isProjectColor(project.color) ? PROJECT_PAINT[project.color] : project.color;
}

/** The first colour no project but the Inbox uses; when all are taken, they repeat in order. */
export function freeProjectColor(projects: readonly Project[]): ProjectColorKey {
  const real = projects.filter((p) => p.id !== DEFAULT_PROJECT_ID);
  const used = new Set(real.map((p) => p.color));
  return PROJECT_COLORS.find((c) => !used.has(c)) ?? PROJECT_COLORS[real.length % PROJECT_COLORS.length];
}

/** The default project's name: where every capture without a project lands. Not renameable. */
export const INBOX_NAME = "Inbox";

export function defaultProject(): Project {
  return {
    id: DEFAULT_PROJECT_ID,
    name: INBOX_NAME,
    color: PROJECT_COLORS[0],
    createdAt: 0,
    updatedAt: 0,
  };
}

export function emptyState(): AppState {
  return {
    schemaVersion: SCHEMA_VERSION,
    projects: [defaultProject()],
    tasks: [],
    recurrences: [],
    habits: [],
    trash: [],
    tombstones: [],
    log: [],
    theme: "carbon",
    lastOpenedDate: null,
    devDateOverride: null,
    dailyCapacityBlocks: DEFAULT_CAPACITY_BLOCKS,
    wrapAll: false,
    hideCompleted: false,
    commandUsage: {},
    actionLog: [],
    presence: defaultPresence(),
    days: [],
  };
}
