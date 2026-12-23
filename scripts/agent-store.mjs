// What the agent scripts share: reading the desktop's store file, finding
// tasks by text, and turning a request into the app's own commands.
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
export const plain = (text) => (text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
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

/** Tasks holding every word of the query (text first, then parents and notes), accents and case aside. */
export function findTasks(state, query, { all = false } = {}) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return [...walk(state.tasks)]
    .filter((row) => all || row.live)
    .flatMap((row) => {
      if (row.t.id === query.trim()) return [{ ...row, score: 3 }];
      const text = plain(row.t.text);
      const rest = `${text} ${plain(row.trail.join(" "))} ${plain(row.t.notes)}`;
      if (words.every((w) => text.includes(w))) return [{ ...row, score: 2 }];
      return words.every((w) => rest.includes(w)) ? [{ ...row, score: 1 }] : [];
    })
    .sort((a, b) => Number(b.live) - Number(a.live) || b.score - a.score || (b.t.updatedAt ?? 0) - (a.t.updatedAt ?? 0));
}

// ─── Requests ────────────────────────────────────────────────────────

const DATE = /^\d{4}-\d{2}-\d{2}$/;
function checkDate(value, where) {
  if (value == null) return;
  const ok = typeof value === "string" && DATE.test(value) && new Date(`${value}T12:00:00Z`).toJSON()?.slice(0, 10) === value;
  if (!ok) throw new Error(`${where}: ${JSON.stringify(value)} is not a date (YYYY-MM-DD).`);
}

function projectId(state, name) {
  const wanted = plain(name ?? "Inbox");
  const hits = state.projects.filter((p) => p.id === name || plain(p.name) === wanted);
  if (hits.length === 1) return hits[0].id;
  throw new Error(`Project "${name}"? There are: ${state.projects.map((p) => p.name).join(", ")}.`);
}

const NEW_TASK = ["type", "id", "text", "notes", "plannedFor", "project", "parentId", "minutes"];

/** {"type":"newTask","text","notes","plannedFor","project":"Life","parentId","minutes"} as the app's commands. */
function newTask(state, item, freshId) {
  const unknown = Object.keys(item).filter((key) => !NEW_TASK.includes(key));
  if (unknown.length > 0) throw new Error(`newTask doesn't know ${unknown.join(", ")}. It takes: ${NEW_TASK.slice(1).join(", ")}.`);
  if (typeof item.text !== "string" || item.text.trim() === "") throw new Error("newTask needs a text.");
  if (item.parentId != null && item.project != null) throw new Error("newTask takes parentId or project, not both.");
  const id = item.id ?? freshId();
  const common = { id, text: item.text.trim(), plannedFor: item.plannedFor ?? null };
  return [
    item.parentId != null
      ? { type: "addChild", parentId: item.parentId, ...common }
      : { type: "addTaskAtProjectStart", projectId: projectId(state, item.project), ...common },
    ...(item.notes ? [{ type: "setNotes", id, notes: item.notes }] : []),
    ...(item.minutes != null ? [{ type: "setEstimatedMinutesMany", ids: [id], minutes: item.minutes }] : []),
  ];
}

/**
 * The commands to send, or an error before anything is sent. The app skips a
 * command whose id it doesn't know and runs the rest, which leaves half a
 * request done: so every id is looked up here first, and one that is missing
 * stops them all.
 */
export function prepare(state, request, freshId) {
  const items = Array.isArray(request) ? request : [request];
  const commands = items.flatMap((item) => (item?.type === "newTask" ? newTask(state, item, freshId) : [item]));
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
