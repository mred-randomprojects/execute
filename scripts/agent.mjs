#!/usr/bin/env node
// Send commands to the running desktop app through its agent socket
// (electron/agent.cjs → src/store/agent.ts) and print the reply, one step per
// line. Nothing is sent if an id doesn't exist or a date is wrong.
//
//   node scripts/agent.mjs '[{"type":"setText","id":"…","text":"…"}]'
//   echo '[…]' | node scripts/agent.mjs
//
// Besides the app's commands it takes newTask, a whole task in one go:
//   {"type":"newTask","text":"…","notes":"…","plannedFor":"2026-12-28","project":"Life","minutes":30}
// (project by name, Inbox by default; or parentId for a subtask).
import crypto from "node:crypto";
import net from "node:net";
import { backUp, prepare, readState, SOCKET } from "./agent-store.mjs";

function fail(message, code) {
  console.error(message);
  process.exit(code);
}

async function readInput() {
  if (process.argv[2] != null) return process.argv[2];
  let s = "";
  for await (const chunk of process.stdin) s += chunk;
  return s;
}

const freshId = () => crypto.randomBytes(15).toString("base64url");
let commands;
try {
  const request = JSON.parse(await readInput());
  let ready = prepare(readState(), request, freshId);
  if (ready.missing.length > 0) {
    // Something typed in the app a moment ago may not be on disk yet.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    ready = prepare(readState(), request, freshId);
  }
  if (ready.missing.length > 0) throw new Error(`Not found: ${ready.missing.join("; ")}.`);
  commands = ready.commands;
} catch (error) {
  fail(`Nothing was sent. ${error.message}`, 1);
}

const conn = net.connect(SOCKET);
let out = "";
conn.setEncoding("utf8");
conn.on("error", (e) => fail(`Can't reach Execute (${e.code}): is the app running?`, 2));
conn.on("connect", () => {
  backUp();
  conn.write(`${JSON.stringify({ commands })}\n`);
});
conn.on("data", (d) => {
  out += d;
  if (!out.includes("\n")) return;
  conn.end();
  const reply = JSON.parse(out.trim());
  if (!reply.ok) fail(`Nothing ran. ${reply.error}`, 1);
  for (const step of reply.steps) console.log(JSON.stringify(step).replace(/":/g, '": ').replace(/,"/g, ', "'));
  console.log(reply.saved ? "Saved." : "NOT saved to disk: look at the app.");
  process.exit(reply.saved ? 0 : 1);
});
