/**
 * The desktop app as Claude reaches it: its store file to read (it holds
 * everything, also what came from the phone) and its local socket to write,
 * so every change goes through the app, shows on screen and is one ⌘Z.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Command } from "../src/core/commands";
import { versionsOf } from "../src/core/versions";
import { SCHEMA_VERSION, type AppState } from "../src/types";
import { backUp, isPlain, RequestError, retryStale, StaleError } from "./kit";
import { Plan } from "./plan";

/** EXECUTE_DATA points at a copy (tests); by default, the app's folder. */
const DATA = process.env.EXECUTE_DATA ?? join(homedir(), "Library", "Application Support", "execute");

const looksLikeState = (value: unknown): value is AppState =>
  isPlain(value) && ["tasks", "projects", "habits", "recurrences", "trash"].every((key) => Array.isArray(value[key]));

export function readState(): { state: AppState; file: string } {
  const file = readFileSync(join(DATA, "execute-store.json"), "utf8");
  const state: unknown = JSON.parse(file);
  if (!looksLikeState(state)) throw new Error("Execute's store file does not have the expected shape.");
  if (state.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`Execute's data is version ${state.schemaVersion} and this code is ${SCHEMA_VERSION}: open the app, or reinstall it (./install.sh --open).`);
  }
  return { state, file };
}

const freshId = () => randomBytes(15).toString("base64url");
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function send(request: { commands: Command[]; expect: Record<string, number> }): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const socket = connect(join(DATA, "agent.sock"));
    let answer = "";
    socket.setEncoding("utf8");
    socket.setTimeout(20_000, () => socket.destroy(new Error("Execute did not answer: look with execute_find whether it was done before trying again.")));
    socket.on("error", (error: NodeJS.ErrnoException) =>
      reject(error.code === "ENOENT" || error.code === "ECONNREFUSED" ? new RequestError("Execute is closed; nothing was written. Open it with: open -g -a Execute") : error),
    );
    socket.on("connect", () => socket.write(`${JSON.stringify(request)}\n`));
    socket.on("data", (chunk) => {
      answer += chunk;
      if (!answer.includes("\n")) return;
      socket.end();
      resolve(JSON.parse(answer));
    });
    socket.on("close", () => reject(new Error("Execute closed the connection without answering.")));
  });
}

/** The same plan without sending it, to say what it would do. */
export function planOnly(build: (plan: Plan) => void): Plan {
  const plan = new Plan(readState().state, Date.now(), freshId);
  build(plan);
  return plan;
}

/** Every id a command names, whatever the field. */
const idsIn = (command: Command): string[] => Object.values(command).flat().filter((value): value is string => typeof value === "string");

/**
 * One request: planned on what is on disk, backed up, sent whole. The app runs
 * all of it or, if something it names changed since, none (and it is planned
 * again). `left` is what the app then saved.
 */
export function change(build: (plan: Plan) => void): Promise<{ plan: Plan; left: AppState; backup: string | null }> {
  return retryStale(async () => {
    const { state, file } = readState();
    const plan = new Plan(state, Date.now(), freshId);
    build(plan);
    if (plan.commands.length === 0) return { plan, left: state, backup: null };
    const versions = versionsOf(state);
    const expect: Record<string, number> = {};
    for (const id of plan.commands.flatMap(idsIn)) {
      const version = versions.get(id);
      if (version != null) expect[id] = version;
    }
    const backup = backUp("execute", file, 60);
    const reply = await send({ commands: plan.commands, expect });
    if (!isPlain(reply)) throw new Error("Unexpected answer from Execute.");
    if (reply.stale === true) {
      await pause(500); // what changed on screen reaches the disk within 200 ms
      throw new StaleError("Those tasks keep changing in the app; nothing was written. Try again.");
    }
    if (reply.ok !== true) throw new RequestError(`Nothing was written. ${String(reply.error)}`);
    if (reply.saved !== true) throw new Error("Execute made the change but could not save it to disk: look at the app.");
    return { plan, left: readState().state, backup };
  });
}
