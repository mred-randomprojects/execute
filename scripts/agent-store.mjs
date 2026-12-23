// What the agent scripts share: reading the desktop's store file and checking
// commands before they are sent.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** EXECUTE_DATA points the scripts at a copy (tests); by default, the app's folder. */
export const DATA_DIR =
  process.env.EXECUTE_DATA ?? path.join(os.homedir(), "Library", "Application Support", "execute");
export const STORE = path.join(DATA_DIR, "execute-store.json");
export const SOCKET = path.join(DATA_DIR, "agent.sock");

export function readState() {
  const raw = JSON.parse(fs.readFileSync(STORE, "utf8"));
  return raw.state ?? raw;
}

export const isLive = (t) => !t.completed && !t.wontDo;
export const oneLine = (text) => (text ?? "").replace(/\s+/g, " ").trim();

/** Every task, with its parents' texts and the date it takes from them. */
export function* walk(tasks, trail = [], inherited = null, parentsLive = true) {
  for (const t of tasks) {
    // A subtask with its own horizon (Someday, a week, a month) doesn't take the parent's date.
    const planned = t.plannedFor ?? (t.horizon ? null : inherited);
    yield { t, trail, planned, live: parentsLive && isLive(t) };
    yield* walk(t.children ?? [], [...trail, t.text ?? ""], planned, parentsLive && isLive(t));
  }
}

// ─── Requests ────────────────────────────────────────────────────────

const DATE = /^\d{4}-\d{2}-\d{2}$/;
function checkDate(value, where) {
  if (value == null) return;
  const ok = typeof value === "string" && DATE.test(value) && new Date(`${value}T12:00:00Z`).toJSON()?.slice(0, 10) === value;
  if (!ok) throw new Error(`${where}: ${JSON.stringify(value)} is not a date (YYYY-MM-DD).`);
}

/**
 * The commands to send, or an error before anything is sent. The app skips a
 * command whose id it doesn't know and runs the rest, which leaves half a
 * request done: so every id is looked up here first, and one that is missing
 * stops them all.
 */
export function prepare(state, request) {
  const commands = Array.isArray(request) ? request : [request];
  const known = new Set([
    ...[...walk(state.tasks)].map(({ t }) => t.id),
    ...state.projects.map((p) => p.id),
    ...(state.habits ?? []).map((h) => h.id),
    ...(state.recurrences ?? []).map((r) => r.id),
  ]);
  const missing = [];
  for (const c of commands) {
    if (typeof c !== "object" || c == null || typeof c.type !== "string") throw new Error("Each command needs a type.");
    const creates = /^(add|create)/.test(c.type);
    if (creates && c.id != null && known.has(c.id)) throw new Error(`${c.type}: the id ${c.id} is already taken.`);
    const used = [...(creates ? [] : [c.id]), ...(Array.isArray(c.ids) ? c.ids : []), c.parentId, c.afterId, c.projectId];
    for (const id of used) if (id != null && !known.has(id)) missing.push(`${c.type} ${id}`);
    for (const [key, value] of [["plannedFor", c.plannedFor], ["date", c.date], ["target.plannedFor", c.target?.plannedFor]]) {
      checkDate(value, `${c.type}, ${key}`);
    }
    if (creates && c.id != null) known.add(c.id);
  }
  return { commands, missing };
}

/** A copy of the store before writing, the newest 30 kept. Returns its path. */
export function backUp(now = new Date()) {
  const dir = path.join(DATA_DIR, "agent-backups");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `execute-store.${now.toISOString().replace(/[:.]/g, "-")}.json`);
  fs.copyFileSync(STORE, file, fs.constants.COPYFILE_FICLONE);
  const mine = fs.readdirSync(dir).filter((name) => /^execute-store\.[\dT-]+Z\.json$/.test(name)).sort();
  for (const name of mine.slice(0, -30)) fs.unlinkSync(path.join(dir, name));
  return file;
}
