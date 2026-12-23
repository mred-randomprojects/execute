/** The answers: one line per task, with its id, when, where, and whatever else it has. */
import { currentNote, isRunning } from "../src/store/work";
import { effectiveLeavesWhere, horizonWords, leftoverLeaves, taskBucket, todayLeaves, waitingOnOthers } from "../src/selectors";
import { formatValue, noteOn, rangeLabel, markOn, valueOn, cadenceLabel } from "../src/store/habits";
import { endsLabel, ruleLabel } from "../src/store/recurrence";
import { getAncestorPath, isLive, isOpen, isResolved, walk } from "../src/store/tasks";
import type { AppState, Habit, Recurrence, Task } from "../src/types";
import { toISO } from "../src/store/dates";
import { matches, type Plan } from "./plan";

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export const LISTS = [
  "today", "overdue", "this_week", "next_week", "this_month", "next_month", "someday", "undated", "waiting", "working", "done_today", "habits", "repeats", "projects", "trash",
] as const;
export type List = (typeof LISTS)[number];

/** The date it goes by: its own, or its closest parent's. */
function whenOf(state: AppState, t: Task, today: string): string {
  const own = [...getAncestorPath(state.tasks, t.id)].reverse().find((x) => x.plannedFor != null || x.horizon != null) ?? t;
  if (own.plannedFor != null) return `${own.plannedFor}${own.plannedFor < today && isOpen(t) ? " overdue" : ""}`;
  return own.horizon != null ? horizonWords(own.horizon, today) : "no date";
}

export function taskLine(state: AppState, t: Task, today: string): string {
  const project = state.projects.find((p) => p.id === t.projectId)?.name ?? "?";
  const parents = getAncestorPath(state.tasks, t.id).slice(0, -1).map((p) => oneLine(p.text).slice(0, 50));
  const open = t.children.filter(isOpen).length;
  const deferred = t.postponedCount + t.carriedCount;
  const status = t.completed ? "DONE" : t.wontDo != null ? `WON'T DO${t.wontDo.reason != null ? ` (${t.wontDo.reason})` : ""}` : null;
  const now = currentNote(t);
  const extras = [
    status,
    isRunning(t) ? "working on it" : t.inProgress != null ? "started, paused" : null,
    t.waitingOn != null ? `waiting: ${t.waitingOn.who ?? "someone"}` : null,
    t.estimatedMinutes != null ? `${t.estimatedMinutes} min` : null,
    t.priority !== 4 ? `P${t.priority}` : null,
    open > 0 ? `${open} open subtasks` : null,
    deferred > 0 ? `deferred ${deferred}×` : null,
    now != null ? `currently: ${oneLine(now)}` : null,
    t.notes.trim() !== "" ? `notes: ${oneLine(t.notes)}` : null,
  ].filter((x) => x != null);
  return `[${t.id}] ${whenOf(state, t, today)} · ${[project, ...parents].join(" › ")} :: ${[t.text, ...extras].join(" | ")}`;
}

const habitLine = (h: Habit, date: string): string => {
  const value = valueOn(h, date);
  const entry = h.measure == null ? (markOn(h, date) ?? "not logged") : value == null ? "not logged" : formatValue(h.measure, value);
  const kind = h.measure == null ? cadenceLabel(h.perWeek) : rangeLabel(h.measure);
  const note = noteOn(h, date);
  return `[${h.id}] ${h.name} (${kind}) ${date}: ${entry}${note !== "" ? ` | ${oneLine(note)}` : ""}`;
};
const repeatLine = (state: AppState, r: Recurrence): string =>
  `[${r.id}] ${[ruleLabel(r.rule), endsLabel(r.rule)].filter(Boolean).join(", ")} · ${state.projects.find((p) => p.id === r.template.projectId)?.name ?? "?"} :: ${r.template.text}`;

function listed(state: AppState, list: List, today: string): string[] {
  const tasks = (found: Task[]) => found.map((t) => taskLine(state, t, today));
  const bucket = (name: ReturnType<typeof taskBucket>) =>
    tasks(effectiveLeavesWhere(state.tasks, (t) => isLive(t) && t.plannedFor == null && taskBucket(t, today) === name));
  switch (list) {
    case "today": return tasks(todayLeaves(state.tasks, today).filter((t) => !isResolved(t)));
    case "overdue": return tasks(leftoverLeaves(state.tasks, today).sort((a, b) => (b.plannedFor ?? "").localeCompare(a.plannedFor ?? "")));
    case "this_week": return bucket("thisWeek");
    case "next_week": return bucket("nextWeek");
    case "this_month": return bucket("thisMonth");
    case "next_month": return bucket("nextMonth");
    case "someday": return bucket("someday");
    case "undated": return bucket("inbox");
    case "waiting": return tasks(waitingOnOthers(state.tasks, today));
    case "working": return tasks(all(state).filter((t) => t.inProgress != null));
    case "done_today": return tasks(all(state).filter((t) => t.completedAt != null && toISO(new Date(t.completedAt)) === today));
    case "habits": return state.habits.filter((h) => h.archivedAt == null).map((h) => habitLine(h, today));
    case "repeats": return state.recurrences.map((r) => repeatLine(state, r));
    case "projects": return state.projects.map((p) => `[${p.id}] ${p.name}`);
    case "trash": return [...state.trash].sort((a, b) => b.deletedAt - a.deletedAt).map(({ task, deletedAt }) => `[${task.id}] deleted ${toISO(new Date(deletedAt))} :: ${task.text}`);
  }
}

function all(state: AppState): Task[] {
  const out: Task[] = [];
  walk(state.tasks, (t) => out.push(t));
  return out;
}

/** Every word in its text first, then counting its parents and notes; the open ones first, then the newest. */
function searched(state: AppState, query: string, closed: boolean): Task[] {
  const score = (t: Task) => {
    if (t.id === query || matches(t.text, query)) return 2;
    const around = getAncestorPath(state.tasks, t.id).map((p) => p.text).join(" ");
    return matches(`${around} ${t.notes}`, query) ? 1 : 0;
  };
  return all(state)
    .filter((t) => closed || t.id === query || getAncestorPath(state.tasks, t.id).every(isOpen))
    .map((t) => ({ t, score: score(t), open: Number(isOpen(t)) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.open - a.open || b.score - a.score || b.t.updatedAt - a.t.updatedAt)
    .map((row) => row.t);
}

export function renderFind(state: AppState, today: string, ask: { queries: string[]; lists: readonly List[]; closed: boolean; limit: number }): string {
  const section = (title: string, lines: string[]) => [
    `== ${title} (${lines.length}) ==`,
    ...lines.slice(0, ask.limit),
    ...(lines.length > ask.limit ? [`… ${lines.length - ask.limit} more (limit)`] : []),
  ];
  return [
    ...ask.queries.flatMap((query) => section(query, searched(state, query, ask.closed).map((t) => taskLine(state, t, today)))),
    ...ask.lists.flatMap((list) => section(list, listed(state, list, today))),
  ].join("\n");
}

/** How everything a request named was left, read back from what the app saved. */
export function renderChange(plan: Plan, left: AppState, backup: string | null): string {
  const tasks = all(left).filter((t) => plan.tasks.has(t.id));
  const old = new Map(all(plan.before).map((t) => [t.id, taskLine(plan.before, t, plan.today)]));
  const lines = [...plan.tasks].flatMap((id) => {
    const t = tasks.find((x) => x.id === id);
    if (t == null) return [`[${id}] is not in the store after saving: check the app.`];
    const line = taskLine(left, t, plan.today);
    const before = old.get(id);
    const steps = before == null ? t.children.map((c) => `  - ${c.text}`) : [];
    return [`${before == null ? "new " : ""}${line}`, ...steps, ...(before != null && before !== line ? [`  was: ${before.replace(/^\[.*?\] /, "").slice(0, 300)}`] : [])];
  });
  return [
    backup == null ? "Nothing to change: it was already so." : "Saved in Execute.",
    ...lines,
    ...[...plan.habits].flatMap(([id, date]) => left.habits.filter((h) => h.id === id).map((h) => habitLine(h, date))),
    ...left.recurrences.filter((r) => plan.repeats.has(r.id)).map((r) => repeatLine(left, r)),
    ...left.projects.filter((p) => plan.projects.has(p.id)).map((p) => `project ${p.name}`),
    ...plan.remarks,
  ].join("\n");
}
