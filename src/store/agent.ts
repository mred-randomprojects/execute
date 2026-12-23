import { nanoid } from "nanoid";
import type { Command } from "../core/commands";
import { versionsOf } from "../core/versions";
import { dispatch, getLoaded, getState, saveNow } from "./store";

// ─── Commands from the agent socket ──────────────────────────────────
//
// A local script (Claude, going through a task review with the owner) sends a
// list of commands through electron/agent.cjs. They run through the same
// `dispatch` as the keyboard — so each one shows on screen, is one ⌘Z step,
// and syncs like any edit — but only what the owner does with tasks, repeating
// tasks, projects and habits is allowed. Nothing that can't be brought back or
// that Claude has no business in: purging or emptying the trash, archiving or
// deleting habits, settings. What Claude may delete (to the trash) it asks
// about first: that is the connector's job (cli/mcp.ts).

const ALLOWED = new Set<Command["type"]>([
  "setText",
  "setNotes",
  "addChild",
  "addTaskAfter",
  "addTaskAtProjectStart",
  "setCompleted",
  "setCompletedMany",
  "markWontDo",
  "markWontDoMany",
  "clearWontDo",
  "setWontDoReason",
  "markWaiting",
  "clearWaiting",
  "setPriority",
  "setEstimatedMinutesMany",
  "setPlannedFor",
  "setPlannedForMany",
  "setHorizonMany",
  "postponeMany",
  "carryMany",
  "dropManyWithLog",
  "setProjectForMany",
  "moveAsChild",
  "logBreakdown",
  "moveBefore",
  "moveAfter",
  "outdent",
  "startWork",
  "stopWork",
  "setProgressNote",
  "restoreFromTrash",
  "createProject",
  "renameProject",
  "createRecurrence",
  "setRecurrenceRule",
  "setRecurrenceProject",
  "setRecurrenceText",
  "deleteRecurrence",
  // Habits: the day's entry and setting them up (not archiving or deleting them).
  "markHabit",
  "setKpiValue",
  "setHabitNote",
  "createHabit",
  "renameHabit",
  "setHabitCue",
  "setHabitCategory",
  "setHabitPerWeek",
]);

/** Commands that create something, and the id fields the app fills when the caller leaves them out. */
const CREATES: Record<string, readonly string[]> = {
  addChild: ["id"],
  addTaskAfter: ["id"],
  addTaskAtProjectStart: ["id"],
  createRecurrence: ["id", "taskId"],
  createHabit: ["id"],
};

/** The request item with a fresh id in every missing id field of a creating command. */
export function withFreshIds(item: unknown): unknown {
  if (typeof item !== "object" || item == null || !("type" in item)) return item;
  const fields = CREATES[String(item.type)] ?? [];
  const missing = fields.filter((field) => !(field in item));
  if (missing.length === 0) return item;
  return { ...item, ...Object.fromEntries(missing.map((field) => [field, nanoid()])) };
}

function isAllowedCommand(x: unknown): x is Command {
  if (typeof x !== "object" || x == null || !("type" in x)) return false;
  const type = x.type;
  return typeof type === "string" && ALLOWED.has(type as Command["type"]);
}

export interface AgentStep {
  type: string;
  /** False when the command changed nothing (an unknown id, already true). */
  changed: boolean;
  /** The new task's id, or the new recurrence's, for commands that create one. */
  id?: string;
  /** A new recurrence's template task id. */
  taskId?: string;
}

export type AgentResult =
  | { ok: true; steps: AgentStep[]; saved: boolean }
  /** `stale`: something the request names changed since it was read; read again and start over. */
  | { ok: false; error: string; stale?: true };

/** The first id of `expect` (id → version, as read from disk) that is gone or changed since, or null. */
function changedSince(request: unknown): string | null {
  if (typeof request !== "object" || request == null || !("expect" in request)) return null;
  const versions = versionsOf(getState());
  const stale = Object.entries(request.expect ?? {}).find(([id, version]) => versions.get(id) !== version);
  return stale == null ? null : stale[0];
}

/** Run a request's `commands` in order. All are checked before any runs. */
export async function runAgentRequest(request: unknown): Promise<AgentResult> {
  if (!getLoaded()) return { ok: false, error: "The store hasn't loaded." };
  const raw =
    typeof request === "object" && request != null && "commands" in request
      ? request.commands
      : null;
  if (!Array.isArray(raw)) return { ok: false, error: "Expected { commands: [...] }." };
  const commands: Command[] = [];
  for (const item of raw) {
    const withId = withFreshIds(item);
    if (!isAllowedCommand(withId)) {
      const type = typeof item === "object" && item != null && "type" in item ? String(item.type) : "?";
      return { ok: false, error: `Command not allowed: ${type}. Nothing ran.` };
    }
    commands.push(withId);
  }
  const stale = changedSince(request);
  if (stale != null) return { ok: false, stale: true, error: `${stale} changed in the meantime. Nothing ran.` };
  const steps: AgentStep[] = commands.map((command) => {
    const before = getState();
    dispatch(command);
    const step: AgentStep = { type: command.type, changed: getState() !== before };
    if (command.type in CREATES && "id" in command) step.id = command.id;
    if (command.type === "createRecurrence") step.taskId = command.taskId;
    return step;
  });
  return { ok: true, steps, saved: await saveNow() };
}
