// @vitest-environment jsdom
// The scripts against the real store code, on a made-up store in a temporary
// folder: agent.mjs → the socket of electron/agent.cjs → runAgentRequest.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import agent from "../electron/agent.cjs";
import { runAgentRequest } from "../src/store/agent";
import { dispatch, getState, initStore } from "../src/store/store";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ex-"));
const file = path.join(dir, "execute-store.json");
const run = promisify(execFile);
const script = async (name, ...args) => {
  try {
    const { stdout } = await run(process.execPath, [path.join(process.cwd(), "scripts", name), ...args], {
      env: { ...process.env, EXECUTE_DATA: dir },
    });
    return { code: 0, out: stdout };
  } catch (error) {
    return { code: error.code, out: error.stdout + error.stderr };
  }
};
const send = (commands) => script("agent.mjs", JSON.stringify(commands));
const long = `Llamar a la mañana.\n${"detalle ".repeat(40)}fin de la nota`;

let server;
beforeAll(async () => {
  window.execute = {
    isElectron: true,
    loadStore: () => Promise.resolve({}),
    saveStore: (data) => {
      fs.writeFileSync(file, JSON.stringify(data));
      return Promise.resolve(true);
    },
  };
  await initStore();
  dispatch({ type: "createProject", id: "life", name: "Life" });
  dispatch({ type: "addTaskAtProjectStart", id: "door", projectId: "life", text: "Fix the hallway door", plannedFor: "2026-12-23" });
  fs.writeFileSync(file, JSON.stringify(getState()));
  server = agent.createAgentSocket({ socketPath: path.join(dir, "agent.sock"), handle: runAgentRequest });
  await server.ready;
});
afterAll(() => {
  server.close();
  delete window.execute;
  fs.rmSync(dir, { recursive: true });
});

describe("agent scripts", () => {
  it("creates a task with notes, date and estimate in one command", async () => {
    const reply = await send({ type: "newTask", text: "Call the plumber", notes: long, plannedFor: "2026-12-23", project: "life", minutes: 15 });
    expect(reply).toMatchObject({ code: 0 });
    expect(reply.out).toContain('"changed": true');
    expect(getState().tasks.find((t) => t.text === "Call the plumber")).toMatchObject({
      projectId: "life", notes: long, plannedFor: "2026-12-23", estimatedMinutes: 15,
    });
    expect(fs.readdirSync(path.join(dir, "agent-backups"))).toHaveLength(1);
  });

  it("adds a subtask to a task made in the same request", async () => {
    await send([{ type: "newTask", id: "trip", text: "Trip" }, { type: "newTask", text: "Buy tickets", parentId: "trip" }]);
    expect(getState().tasks.find((t) => t.id === "trip")).toMatchObject({ projectId: "project-inbox", children: [{ text: "Buy tickets" }] });
  });

  it("finds by words of the text, the notes or an id, whatever the accents, with the whole note", async () => {
    const { out } = await script("agent-find.mjs", "DOOR hallway", "manana llamar", "door");
    expect(out).toContain("== DOOR hallway (1) ==\n[door] 2026-12-23 Life :: Fix the hallway door");
    expect(out).toContain("== manana llamar (1) ==");
    expect(out).toContain("fin de la nota");
    expect((await script("agent-queue.mjs", "--today", "2026-12-23")).out).toContain("fin de la nota");
  });

  it("sends nothing when one id, project or date is wrong", async () => {
    const before = getState();
    const good = { type: "setText", id: "door", text: "Changed" };
    for (const bad of [
      { type: "setNotes", id: "nope", notes: "x" },
      { type: "newTask", text: "x", project: "Laif" },
      { type: "newTask", text: "x", plannedFor: "2026-02-30" },
      { type: "newTask", text: "x", due: "2026-12-24" },
      { type: "addTaskAtProjectStart", id: "door", projectId: "life", text: "x", plannedFor: null },
      { type: "emptyTrash" },
    ]) {
      const reply = await send([good, bad]);
      expect(reply.code).toBe(1);
      expect(reply.out).toMatch(/^Nothing /);
    }
    expect(getState()).toBe(before);
  });
});
