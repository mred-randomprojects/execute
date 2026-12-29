/**
 * Execute's connector for Claude: everything Max does with tasks, habits,
 * repeating tasks and projects, several things in one call. This file checks
 * arguments; what they mean is cli/plan.ts, on the app's own commands.
 * Protocol and backups: cli/kit.ts, shared by every program's connector.
 *
 *   scripts/mcp.sh call execute_find '{"queries":["plumber"]}'   one call from a terminal
 */
import { todayFor } from "../src/core/commit";
import { change, planOnly, readState } from "./app";
import { Args, RequestError, start, type Tool } from "./kit";
import { HABIT_KEYS, PROJECT_KEYS, REPEAT_KEYS, TASK_KEYS, WHEN, type Plan } from "./plan";
import { LISTS, renderChange, renderFind, taskLine } from "./view";

const INSTRUCTIONS = `Max's tasks and habits (the Execute app). One call to ask, one call to write.
- execute_find: several searches and lists in one call, notes whole. execute_save: everything Max asked for in one call (create, edit, move, postpone, complete, reorder, check habits in). No need to search first: name a task by words only it has in its text; if several match, nothing is written and the answer lists them with ids.
- All of it lands or none: after an error, fix it and send everything again. Each change can be undone in the app with ⌘Z.
- Task texts in English, like the rest; the context of the chat goes in notes. add_notes adds, notes replaces them all.
- You may plan and change everything here without asking (day, priority, estimate, wording, closing, won't do): say what you changed. Always give the reason when closing or postponing. A real deadline comes from Max or a source, never invented; done only if Max did it.
- Done is not the same as won't do (decided not to) or deleted. execute_trash deletes: only what Max confirmed by name in this chat. First call it without confirmed to see exactly what would go, ask Max, and only then send confirmed: true.`;

const text = (description: string) => ({ type: "string", description });
const REF = "words only it has in its text, or id";
const list = (properties: object, required: string[], description: string) => ({
  type: "array", description, items: { type: "object", properties, required, additionalProperties: false },
});

const TASKS = list({
  task: text(`The task to change: ${REF}. Leave out to create one (then text is needed).`),
  text: { type: "string" },
  notes: text("Replaces the notes."),
  add_notes: text("Added below the notes there are."),
  when: text(`YYYY-MM-DD, ${WHEN.join(", ")} (none: no date).`),
  reason: text("Why it was closed or postponed."),
  project: text("Project's name (new tasks: Inbox by default)."),
  parent: { type: ["string", "null"], description: `Makes it a subtask of that task (${REF}); null takes it out to the top level.` },
  before: text("Puts it just before that task."),
  after: text("Puts it just after that task."),
  done: { type: "boolean", description: "false reopens it." },
  wont_do: { type: "boolean", description: "Decided not to do it; false takes it back." },
  waiting: { type: ["string", "boolean"], description: "Who it waits on; true if nobody in particular, false when the wait is over." },
  minutes: { type: ["integer", "null"], description: "Estimate." },
  priority: { type: "integer", minimum: 1, maximum: 4 },
  working: { type: "boolean", description: "Starts or stops its timer." },
  currently: text("Progress note: where Max is with it."),
  subtasks: { type: "array", items: { type: "string" }, description: "Texts of subtasks to add." },
}, [], "In order; a later one can name a task created by an earlier one.");

const TOOLS: Tool[] = [
  {
    name: "execute_find",
    description: "Max's tasks, habits and repeating tasks: searches by words (text, parents and notes) and lists, several in one call, each task with its id, date, project, notes and state. Without arguments: today and overdue.",
    inputSchema: {
      type: "object",
      properties: {
        queries: { type: "array", items: { type: "string" }, description: "One search each; all its words must be there. Also an id." },
        lists: { type: "array", items: { type: "string", enum: LISTS } },
        closed: { type: "boolean", description: "Searches also look at finished and won't-do tasks." },
        limit: { type: "integer", description: "Lines per search or list (default 20)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    run: async (raw) => {
      const args = new Args(raw, ["queries", "lists", "closed", "limit"]);
      const queries = args.texts("queries") ?? [];
      const lists = (args.texts("lists") ?? (queries.length === 0 ? ["today", "overdue"] : [])).map(
        (name) => LISTS.find((item) => item === name) ?? args.wrong("lists", `from ${LISTS.join(", ")}`),
      );
      const { state } = readState();
      return renderFind(state, todayFor(state, Date.now()), { queries, lists, closed: args.flag("closed") ?? false, limit: Math.max(1, args.number("limit") ?? 20) });
    },
  },
  {
    name: "execute_save",
    description: "Creates and changes tasks, in one go: text, notes, date, project, order, subtasks, done, won't do, waiting, estimate, priority, timer. Also checks habits in, and creates or changes repeating tasks and projects. Answers with how each was left.",
    inputSchema: {
      type: "object",
      properties: {
        tasks: TASKS,
        order: { type: "array", items: { type: "string" }, description: `Tasks of one project to leave one after the other, in this order, where the first is (${REF}).` },
        habits: list({
          habit: text("Name or id."),
          date: text("YYYY-MM-DD, default today."),
          mark: { type: "string", enum: ["done", "skip", "missed", "none"], description: "skip: a deliberate rest day; none clears it." },
          value: { type: ["number", "null"], description: "For the ones that take a number." },
          note: text("Note on that day."),
        }, ["habit"], "The day's entry of habits."),
        repeats: list({
          repeat: text("The repeating task to change, name or id. Leave out to create one."),
          text: { type: "string" },
          project: text("Project's name."),
          every: { type: "string", enum: ["day", "week", "month", "year"] },
          interval: { type: "integer", description: "Every how many (default 1)." },
          weekdays: { type: "array", items: { type: "integer" }, description: "1 Monday … 7 Sunday, with every: week." },
          start: text("YYYY-MM-DD, default today; gives the day of the month or year."),
          until: text("Last date, YYYY-MM-DD."),
          times: { type: "integer", description: "Ends after that many." },
        }, [], "Repeating tasks."),
        projects: list({ project: text("The one to rename. Leave out to create one."), name: { type: "string" } }, ["name"], "Projects."),
      },
      additionalProperties: false,
    },
    run: async (raw) => {
      const args = new Args(raw, ["tasks", "order", "habits", "repeats", "projects"]);
      const [projects, tasks, habits, repeats] = [
        args.items("projects", PROJECT_KEYS) ?? [], args.items("tasks", TASK_KEYS) ?? [], args.items("habits", HABIT_KEYS) ?? [], args.items("repeats", REPEAT_KEYS) ?? [],
      ];
      const order = args.texts("order") ?? [];
      if (projects.length + tasks.length + habits.length + repeats.length + order.length === 0) throw new RequestError("There is nothing to save.");
      const { plan, left, backup } = await change((p) => {
        projects.forEach((item) => p.saveProject(item));
        tasks.forEach((item) => p.saveTask(item));
        p.order(order);
        repeats.forEach((item) => p.saveRepeat(item));
        habits.forEach((item) => p.saveHabit(item));
      });
      return renderChange(plan, left, backup);
    },
  },
  {
    name: "execute_trash",
    description: "Deletes tasks (to Execute's trash, with their subtasks) or repeating tasks, or brings tasks back. Deleting needs Max's confirmation: without confirmed it only says what would go.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["delete", "restore"] },
        tasks: { type: "array", items: { type: "string" }, description: REF },
        repeats: { type: "array", items: { type: "string" }, description: "Repeating tasks to delete (these don't go to the trash)." },
        reason: { type: "string" },
        confirmed: { type: "boolean", description: "Max said yes to deleting exactly these." },
      },
      required: ["action"],
      additionalProperties: false,
    },
    run: async (raw) => {
      const args = new Args(raw, ["action", "tasks", "repeats", "reason", "confirmed"]);
      const action = args.oneOf("action", ["delete", "restore"]) ?? args.wrong("action", "delete or restore");
      const tasks = args.texts("tasks") ?? [];
      const repeats = args.texts("repeats") ?? [];
      if (tasks.length + repeats.length === 0) return args.wrong("tasks", "the tasks, and they are missing");
      if (action === "restore") {
        if (repeats.length > 0) args.wrong("repeats", "left out: a deleted repeating task comes back only with ⌘Z in the app");
        const { plan, left, backup } = await change((p) => p.restore(tasks));
        return renderChange(plan, left, backup);
      }
      let gone: ReturnType<Plan["trash"]> = { tasks: [], repeats: [] };
      const build = (p: Plan) => {
        gone = p.trash(tasks, repeats, args.text("reason") ?? null);
      };
      const lines = (p: Plan) => [...gone.tasks.map((t) => taskLine(p.before, t, p.today)), ...gone.repeats.map((r) => `repeating task: ${r.template.text}`)];
      if (args.flag("confirmed") !== true) {
        const p = planOnly(build);
        return `Nothing deleted yet. This would go; ask Max, and with a yes send it again with confirmed: true.\n${lines(p).join("\n")}`;
      }
      const { plan } = await change(build);
      return `Deleted.\n${lines(plan).join("\n")}`;
    },
  },
];

start({ name: "execute", version: "1.0.0", instructions: INSTRUCTIONS, tools: TOOLS });
