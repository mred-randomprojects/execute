#!/usr/bin/env node
// Tasks by text, for Claude: every word has to be in the task, its parents or
// its notes (accents and case aside). Several searches in one call, notes in
// full, ids ready for scripts/agent.mjs. Reads the store file; writes nothing.
//
//   node scripts/agent-find.mjs "puerta pasillo" cenat [--all] [--limit 10]
//
// --all also looks at finished and dropped tasks. An id finds its task.
import { findTasks, oneLine, readState } from "./agent-store.mjs";

const args = process.argv.slice(2);
const all = args.includes("--all");
const at = args.indexOf("--limit");
const limit = at >= 0 ? Number(args[at + 1]) : 10;
const queries = args.filter((a, i) => a !== "--all" && !(at >= 0 && (i === at || i === at + 1)));
if (queries.length === 0 || !(limit > 0)) {
  console.error('Usage: agent-find.mjs "words" ["more words"…] [--all] [--limit 10]');
  process.exit(1);
}

const state = readState();
const projects = new Map(state.projects.map((p) => [p.id, p.name]));
const when = ({ t, planned }) =>
  planned ?? (t.horizon ? [t.horizon.unit, t.horizon.anchor].filter(Boolean).join(" ") : "no date");
for (const query of queries) {
  const rows = findTasks(state, query, { all });
  console.log(`== ${query} (${rows.length}) ==`);
  for (const row of rows.slice(0, limit)) {
    const { t, trail, live } = row;
    const status = live ? "" : t.completed ? " DONE" : t.wontDo ? " DROPPED" : " (parent closed)";
    const waiting = t.waitingOn ? ` | waiting: ${t.waitingOn.who ?? "?"}` : "";
    const notes = oneLine(t.notes);
    console.log(
      `[${t.id}]${status} ${when(row)} ${[projects.get(t.projectId) ?? "?", ...trail.map((x) => x.slice(0, 50))].join(" › ")} :: ${t.text}${waiting}${notes ? ` | notes: ${notes}` : ""}`,
    );
  }
  if (rows.length > limit) console.log(`… ${rows.length - limit} more (--limit)`);
}
