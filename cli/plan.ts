/**
 * What Claude asks for, turned into the app's own commands (src/core). Each
 * one runs here first on the state just read, so a task made by one item can
 * be named by the next, and a mistake anywhere stops everything before
 * anything is sent.
 */
import { deferralOf, runCommand, type Command } from "../src/core/commands";
import { todayFor } from "../src/core/commit";
import { addDays, monthKey, monthKeyOffset, weekKey, weekKeyOffset } from "../src/store/dates";
import { formatValue, rangeLabel } from "../src/store/habits";
import { findById, findParentId, isOpen, walk } from "../src/store/tasks";
import { currentNote, isRunning } from "../src/store/work";
import { DEFAULT_PROJECT_ID } from "../src/types";
import type {
  AppState, Habit, HabitId, Horizon, Project, ProjectId, Recurrence, RecurrenceId, RecurrenceRule, Task, TaskId, TaskPriority,
} from "../src/types";
import { isDate, RequestError, type Args } from "./kit";

export const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const wordsOf = (text: string) => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Every word of the query starts a word of the text: "puerta" finds "puertas", not "compuerta". */
export function matches(text: string, query: string): boolean {
  const words = wordsOf(text);
  const asked = wordsOf(query);
  return asked.length > 0 && asked.every((word) => words.some((w) => w.startsWith(word)));
}

export const WHEN = ["today", "tomorrow", "this_week", "next_week", "this_month", "next_month", "someday", "none"] as const;
type Schedule = { date: string | null; horizon: Horizon | null };
function schedule(args: Args, today: string): Schedule | undefined {
  const value = args.text("when");
  const fuzzy = (unit: Horizon["unit"], anchor: string | null): Schedule => ({ date: null, horizon: { unit, anchor } });
  switch (value) {
    case undefined: return undefined;
    case "today": return { date: today, horizon: null };
    case "tomorrow": return { date: addDays(today, 1), horizon: null };
    case "this_week": return fuzzy("week", weekKey(today));
    case "next_week": return fuzzy("week", weekKeyOffset(today, 1));
    case "this_month": return fuzzy("month", monthKey(today));
    case "next_month": return fuzzy("month", monthKeyOffset(today, 1));
    case "someday": return fuzzy("someday", null);
    case "none": return { date: null, horizon: null };
    default: return isDate(value) ? { date: value, horizon: null } : args.wrong("when", `a date that exists (YYYY-MM-DD) or ${WHEN.join(", ")}`);
  }
}

export const TASK_KEYS = [
  "task", "text", "notes", "add_notes", "when", "reason", "project", "parent", "before", "after", "done", "wont_do", "waiting", "minutes",
  "priority", "working", "currently", "subtasks",
];
export const HABIT_KEYS = ["habit", "date", "mark", "value", "note"];
export const REPEAT_KEYS = ["repeat", "text", "project", "every", "interval", "weekdays", "start", "until", "times"];
export const PROJECT_KEYS = ["project", "name"];

const MARKS = ["done", "skip", "missed", "none"] as const;
const EVERY = ["day", "week", "month", "year"] as const;

export class Plan {
  /** The state as it would be left. */
  state: AppState;
  readonly before: AppState;
  readonly today: string;
  readonly commands: Command[] = [];
  readonly tasks = new Set<TaskId>();
  readonly habits = new Map<HabitId, string>();
  readonly repeats = new Set<RecurrenceId>();
  readonly projects = new Set<ProjectId>();
  /** What the answer has to say besides how things were left. */
  readonly remarks: string[] = [];
  private readonly now: number;
  private readonly newId: () => string;
  /** The last task added at the top of each project: the next one goes after it, in the order given. */
  private readonly lastAdded = new Map<ProjectId, TaskId>();

  constructor(state: AppState, now: number, newId: () => string) {
    this.before = this.state = state;
    this.now = now;
    this.newId = newId;
    this.today = todayFor(state, now);
  }

  private run(command: Command): void {
    this.state = runCommand(this.state, command, { now: this.now, newId: this.newId });
    this.commands.push(command);
  }

  // ------------------------------------------------- what is being named

  /** One thing by its id, or by words only it has; otherwise the ones it could be. */
  private one<T extends { id: string }>(kind: string, query: string, all: T[], textOf: (item: T) => string): T {
    const byId = all.find((item) => item.id === query);
    if (byId != null) return byId;
    const exact = all.filter((item) => plain(textOf(item)) === plain(query));
    const hits = exact.length > 0 ? exact : all.filter((item) => matches(textOf(item), query));
    if (hits.length === 1) return hits[0];
    const options = hits.slice(0, 8).map((item) => `\n[${item.id}] ${textOf(item)}`).join("");
    throw new RequestError(hits.length === 0 ? `No ${kind} for "${query}".` : `"${query}" is ${hits.length} ${kind}s, say which by id:${options}`);
  }

  task(query: string): Task {
    const open: Task[] = [];
    const closed: Task[] = [];
    walk(this.state.tasks, (t) => (isOpen(t) ? open : closed).push(t));
    const byId = findById(this.state.tasks, query as TaskId);
    if (byId != null) return byId;
    if (open.some((t) => matches(t.text, query))) return this.one("open task", query, open, (t) => t.text);
    if (closed.some((t) => matches(t.text, query))) return this.one("closed task", query, closed, (t) => t.text);
    throw new RequestError(`No task has "${query}" in its text: look with execute_find, which also reads notes.`);
  }
  project(query: string): Project {
    return this.one("project", query, this.state.projects, (p) => p.name);
  }
  habit(query: string): Habit {
    const active = this.state.habits.filter((h) => h.archivedAt == null);
    return this.one("habit", query, active, (h) => h.name);
  }
  repeat(query: string): Recurrence {
    return this.one("repeating task", query, this.state.recurrences, (r) => r.template.text);
  }
  private at(id: TaskId): Task {
    const t = findById(this.state.tasks, id);
    if (t == null) throw new RequestError(`The task ${id} is not there any more.`);
    return t;
  }

  // --------------------------------------------------------------- tasks

  saveTask(args: Args): void {
    const query = args.text("task");
    if (args.has("notes") && args.has("add_notes")) args.wrong("add_notes", "alone: notes replaces them all");
    const places = ["parent", "before", "after"].filter((key) => args.raw[key] != null);
    if (places.length > 1) args.wrong(places[1], `alone, not with ${places[0]}`);
    const id = query == null ? this.create(args) : this.task(query).id;
    this.tasks.add(id);

    const text = args.text("text")?.trim();
    if (text === "") args.wrong("text", "something: a task cannot be left without text");
    if (query != null && text != null && text !== this.at(id).text) this.run({ type: "setText", id, text });
    this.notes(id, args);
    if (query != null) this.place(id, args);
    this.when(id, args);
    this.details(id, args);
    for (const step of args.texts("subtasks") ?? []) {
      const child = this.newId() as TaskId;
      this.run({ type: "addChild", id: child, parentId: id, text: step.trim(), plannedFor: null });
    }
    this.close(id, args);
  }

  private create(args: Args): TaskId {
    const id = this.newId() as TaskId;
    const text = args.needText("text");
    const parent = args.text("parent");
    if (parent != null) {
      if (args.has("project")) args.wrong("project", "left out: a subtask is in its parent's project");
      this.run({ type: "addChild", id, parentId: this.task(parent).id, text, plannedFor: null });
      return id;
    }
    const projectId = args.text("project") != null ? this.project(args.needText("project")).id : DEFAULT_PROJECT_ID;
    const last = this.lastAdded.get(projectId);
    if (last == null) this.run({ type: "addTaskAtProjectStart", id, projectId, text, plannedFor: null });
    else this.run({ type: "addTaskAfter", id, afterId: last, projectId, text, plannedFor: null });
    this.lastAdded.set(projectId, id);
    if (args.raw.before != null || args.raw.after != null) this.place(id, args);
    return id;
  }

  private notes(id: TaskId, args: Args): void {
    const old = this.at(id).notes;
    const added = args.text("add_notes")?.trim();
    const notes = added != null && added !== "" ? (old.trim() === "" ? added : `${old.trimEnd()}\n\n${added}`) : args.text("notes");
    if (notes != null && notes !== old) this.run({ type: "setNotes", id, notes });
  }

  private place(id: TaskId, args: Args): void {
    const inside = (target: Task, key: string) => {
      if (target.id === id || findById(this.at(id).children, target.id) != null) args.wrong(key, "another task, not itself or one of its subtasks");
      return target.id;
    };
    const parent = args.text("parent");
    const before = args.text("before");
    const after = args.text("after");
    if (parent != null) {
      const parentId = inside(this.task(parent), "parent");
      if (findParentId(this.state.tasks, id) !== parentId) this.run({ type: "moveAsChild", id, parentId });
    } else if (args.raw.parent === null) {
      while (findParentId(this.state.tasks, id) != null) this.run({ type: "outdent", id });
    }
    if (before != null) this.run({ type: "moveBefore", id, beforeId: inside(this.task(before), "before") });
    if (after != null) this.run({ type: "moveAfter", id, afterId: inside(this.task(after), "after") });
    const project = args.text("project");
    if (project == null) return;
    const projectId = this.project(project).id;
    if (this.at(id).projectId === projectId) return;
    if (findParentId(this.state.tasks, id) != null) {
      args.wrong("project", "for a whole task: this one is a subtask, so also send parent: null to take it out");
    }
    this.run({ type: "setProjectForMany", ids: [id], projectId });
  }

  private when(id: TaskId, args: Args): void {
    const to = schedule(args, this.today);
    if (to == null) return;
    const t = this.at(id);
    const same = t.plannedFor === to.date && t.horizon?.unit === to.horizon?.unit && t.horizon?.anchor === to.horizon?.anchor;
    if (same) return;
    const reason = args.text("reason") ?? null;
    const deferral = deferralOf(t, to.date, this.today);
    if (reason != null && deferral === "kept") this.run({ type: "carryMany", ids: [id], date: this.today, reason });
    else if (reason != null && deferral === "postponed") {
      this.run({ type: "postponeMany", ids: [id], target: { plannedFor: to.date, horizon: to.horizon }, reason });
    } else {
      if (to.date == null && to.horizon != null) this.run({ type: "setHorizonMany", ids: [id], horizon: to.horizon });
      else this.run({ type: "setPlannedForMany", ids: [id], date: to.date });
    }
  }

  private details(id: TaskId, args: Args): void {
    if (args.has("minutes")) {
      const minutes = args.number("minutes") ?? null;
      if (minutes != null && (minutes <= 0 || !Number.isInteger(minutes))) args.wrong("minutes", "a whole number above 0, or null");
      if (minutes !== this.at(id).estimatedMinutes) this.run({ type: "setEstimatedMinutesMany", ids: [id], minutes });
    }
    const priority = args.number("priority");
    if (priority != null) {
      const level = ([1, 2, 3, 4] as TaskPriority[]).find((p) => p === priority) ?? args.wrong("priority", "1, 2, 3 or 4");
      if (level !== this.at(id).priority) this.run({ type: "setPriority", id, priority: level });
    }
    if (args.raw.waiting === false || args.raw.waiting === null) {
      if (this.at(id).waitingOn != null) this.run({ type: "clearWaiting", id });
    } else if (args.has("waiting")) {
      if (!isOpen(this.at(id))) args.wrong("waiting", "for an open task");
      this.run({ type: "markWaiting", id, who: args.raw.waiting === true ? null : (args.text("waiting") ?? "").trim() || null });
    }
    const working = args.flag("working");
    if (working != null && working !== isRunning(this.at(id))) {
      if (working && (!isOpen(this.at(id)) || this.at(id).waitingOn != null)) args.wrong("working", "for an open task that waits on nobody");
      this.run({ type: working ? "startWork" : "stopWork", id });
    }
    const currently = args.text("currently")?.trim();
    if (currently != null && currently !== "" && currently !== currentNote(this.at(id))) this.run({ type: "setProgressNote", id, text: currently });
  }

  private close(id: TaskId, args: Args): void {
    const done = args.flag("done");
    const wontDo = args.flag("wont_do");
    const reason = args.text("reason") ?? null;
    if (done === true && wontDo === true) args.wrong("wont_do", "alone, not with done");
    const t = this.at(id);
    if (done != null && done !== t.completed) this.run({ type: "setCompleted", id, completed: done, reason });
    if (wontDo === true && t.wontDo == null) this.run({ type: "markWontDo", id, reason });
    if (wontDo === false && t.wontDo != null) this.run({ type: "clearWontDo", id });
    const kept = this.commands.some((c) => "reason" in c && c.reason === reason);
    if (reason != null && !kept) this.remarks.push(`The reason was not kept (Execute only keeps it when closing a task or moving an overdue one): ${t.text}`);
  }

  /** Those tasks, one after the other in this order, where the first one is. */
  order(queries: string[]): void {
    const tasks = queries.map((query) => this.task(query));
    const place = (t: Task) => `${findParentId(this.state.tasks, t.id) ?? ""}/${t.projectId}`;
    if (new Set(tasks.map(place)).size > 1) throw new RequestError("order: they must be in the same project and under the same parent.");
    if (new Set(tasks.map((t) => t.id)).size < tasks.length) throw new RequestError("order: the same task is there twice.");
    tasks.forEach((t, i) => {
      this.tasks.add(t.id);
      if (i > 0) this.run({ type: "moveAfter", id: t.id, afterId: tasks[i - 1].id });
    });
  }

  // --------------------------------------------- habits, repeats, projects

  saveHabit(args: Args): void {
    const habit = this.habit(args.needText("habit"));
    const { id, measure } = habit;
    const date = args.date("date") ?? this.today;
    if (date > this.today) args.wrong("date", "today or before");
    this.habits.set(id, date);
    const mark = args.oneOf("mark", MARKS);
    if (mark != null) {
      if (measure != null) args.wrong("mark", `left out: ${habit.name} takes a value (${rangeLabel(measure)})`);
      this.run({ type: "markHabit", id, date, mark: mark === "none" ? null : mark });
    }
    if (args.has("value")) {
      if (measure == null) return args.wrong("value", `left out: ${habit.name} takes a mark (${MARKS.join(", ")})`);
      const value = args.number("value") ?? null;
      if (value != null && (value < measure.min || (value > measure.max && !measure.openTop))) args.wrong("value", `in ${rangeLabel(measure)}`);
      if (value != null && value > measure.max) this.remarks.push(`${habit.name}: ${formatValue(measure, value)}`);
      this.run({ type: "setKpiValue", id, date, value: value == null ? null : Math.min(value, measure.max) });
    }
    const note = args.text("note");
    if (note != null) this.run({ type: "setHabitNote", id, date, note });
  }

  saveRepeat(args: Args): void {
    const query = args.text("repeat");
    const old = query == null ? null : this.repeat(query);
    const text = old == null ? args.needText("text") : args.text("text")?.trim();
    const project = args.text("project");
    const freq = args.oneOf("every", EVERY) ?? old?.rule.freq ?? args.wrong("every", `${EVERY.join(", ")}, and it is missing`);
    const until = args.date("until");
    const times = args.number("times");
    const weekdays = args.raw.weekdays ?? old?.rule.weekdays ?? [];
    if (!Array.isArray(weekdays) || !weekdays.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)) {
      return args.wrong("weekdays", "a list of 1 (Monday) to 7 (Sunday)");
    }
    const rule: RecurrenceRule = {
      freq,
      interval: args.number("interval") ?? old?.rule.interval ?? 1,
      weekdays,
      anchor: args.date("start") ?? old?.rule.anchor ?? this.today,
      ends: until != null ? { kind: "on", date: until } : times != null ? { kind: "after", count: times } : (old?.rule.ends ?? { kind: "never" }),
    };
    if (old == null) {
      const id = this.newId() as RecurrenceId;
      const projectId = project != null ? this.project(project).id : DEFAULT_PROJECT_ID;
      this.run({ type: "createRecurrence", id, taskId: this.newId() as TaskId, text: text ?? "", rule, projectId });
      this.repeats.add(id);
      return;
    }
    this.repeats.add(old.id);
    if (JSON.stringify(rule) !== JSON.stringify(old.rule)) this.run({ type: "setRecurrenceRule", id: old.id, rule });
    if (project != null) this.run({ type: "setRecurrenceProject", id: old.id, projectId: this.project(project).id });
    if (text != null && text !== "") this.run({ type: "setRecurrenceText", taskId: old.template.id, text });
  }

  saveProject(args: Args): void {
    const name = args.needText("name");
    const query = args.text("project");
    const same = this.state.projects.find((p) => plain(p.name) === plain(name));
    if (same != null) throw new RequestError(`There is already a project ${same.name}.`);
    if (query != null) {
      const { id } = this.project(query);
      if (id === DEFAULT_PROJECT_ID) throw new RequestError("The Inbox keeps its name.");
      this.run({ type: "renameProject", id, name });
      this.projects.add(id);
      return;
    }
    const id = this.newId() as ProjectId;
    this.run({ type: "createProject", id, name });
    this.projects.add(id);
  }

  // --------------------------------------------------------------- trash

  trash(tasks: string[], repeats: string[], reason: string | null): { tasks: Task[]; repeats: Recurrence[] } {
    const found = tasks.map((query) => this.task(query));
    const rules = repeats.map((query) => this.repeat(query));
    if (found.length > 0) this.run({ type: "dropManyWithLog", ids: found.map((t) => t.id), reason });
    for (const r of rules) this.run({ type: "deleteRecurrence", id: r.id });
    return { tasks: found, repeats: rules };
  }

  restore(queries: string[]): void {
    for (const query of queries) {
      const trashed = [...this.state.trash].sort((a, b) => b.deletedAt - a.deletedAt).map((entry) => entry.task);
      const { id } = this.one("task in the trash", query, trashed, (t) => t.text);
      this.run({ type: "restoreFromTrash", id });
      this.tasks.add(id);
    }
  }
}
