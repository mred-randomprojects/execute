// @vitest-environment jsdom
// Claude's connector and scripts against the real store code, on a made-up
// store in a temporary folder: they write to the socket of electron/agent.cjs,
// which runs runAgentRequest.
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
/** One call to the connector, as from a terminal. */
const call = async (tool, args = {}) => {
  try {
    const { stdout } = await run(path.join(process.cwd(), "scripts", "mcp.sh"), ["call", `execute_${tool}`, JSON.stringify(args)], {
      env: { ...process.env, EXECUTE_DATA: dir, HOME: dir },
    });
    return stdout;
  } catch (error) {
    return `ERROR ${error.stderr}`;
  }
};
const find = (text) => allTasks(getState().tasks).find((t) => t.text === text);
const allTasks = (tasks) => tasks.flatMap((t) => [t, ...allTasks(t.children)]);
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

describe("connector", () => {
  it("creates tasks in order, with everything they carry, and lets one name another", async () => {
    const out = await call("save", {
      projects: [{ name: "House" }],
      tasks: [
        { text: "Call the plumber", notes: long, when: "2026-12-28", project: "life", minutes: 15, priority: 2, waiting: "Ana" },
        { text: "Paint the wall", project: "life", subtasks: ["Buy paint", "Sand it"] },
        { text: "Measure it", parent: "paint wall" },
        { text: "Move the sofa", project: "house", when: "someday" },
      ],
    });
    expect(out).toContain("Saved in Execute.");
    expect(out).toContain("fin de la nota");
    const life = getState().tasks.filter((t) => t.projectId === "life").map((t) => t.text);
    expect(life).toEqual(["Call the plumber", "Paint the wall", "Fix the hallway door"]);
    expect(find("Call the plumber")).toMatchObject({ notes: long, plannedFor: "2026-12-28", estimatedMinutes: 15, priority: 2, waitingOn: { who: "Ana" } });
    expect(find("Paint the wall").children.map((t) => t.text).sort()).toEqual(["Buy paint", "Measure it", "Sand it"]);
    expect(find("Move the sofa")).toMatchObject({ horizon: { unit: "someday" } });
    expect(fs.readdirSync(path.join(dir, ".execute/backups"))).toHaveLength(1);
  });

  it("changes, moves, reorders and closes several in one call", async () => {
    const out = await call("save", {
      tasks: [
        { task: "hallway door", when: "2026-12-30", reason: "No screws", add_notes: "Needs a hinge" },
        { task: "plumber", waiting: false, done: true, reason: "He came" },
        { task: "buy paint", parent: null, project: "house" },
        { task: "sand it", wont_do: true },
      ],
      order: ["hallway door", "paint the wall"],
    });
    expect(out).toContain("was: ");
    expect(find("Fix the hallway door")).toMatchObject({ plannedFor: "2026-12-30", notes: "Needs a hinge" });
    expect(find("Call the plumber")).toMatchObject({ completed: true, waitingOn: null });
    expect(find("Sand it").wontDo).not.toBeNull();
    expect(getState().tasks.find((t) => t.text === "Buy paint").projectId).toBe(getState().projects.find((p) => p.name === "House").id);
    const life = getState().tasks.filter((t) => t.projectId === "life" && !t.completed).map((t) => t.text);
    expect(life).toEqual(["Fix the hallway door", "Paint the wall"]);
    expect(getState().log).toContainEqual(expect.objectContaining({ action: "completed", reason: "He came" }));
    expect(await call("save", { tasks: [{ task: "plumber", done: true }] })).toContain("already so");
  });

  it("checks habits in, and creates and changes repeating tasks", async () => {
    await send([{ type: "createHabit", id: "gym", name: "Gym", perWeek: 3, measure: null }]);
    await send([{ type: "createHabit", id: "dizzy", name: "Dizzy spells", perWeek: 7, measure: { min: 0, max: 3, openTop: true, every: "day" } }]);
    await call("save", {
      habits: [{ habit: "gym", mark: "done", note: "Short" }, { habit: "dizzy", date: "2026-01-02", value: 1 }],
      repeats: [{ text: "Water the plants", every: "week", weekdays: [6], project: "life" }],
    });
    const [gym, dizzy] = getState().habits;
    expect([Object.values(gym.checks), Object.values(gym.notes), dizzy.values]).toEqual([["done"], ["Short"], { "2026-01-02": 1 }]);
    expect(await call("save", { repeats: [{ repeat: "plants", interval: 2 }] })).toContain("Every 2 weeks on Sat");
    expect(await call("save", { habits: [{ habit: "gym", value: 3 }] })).toMatch(/^ERROR .*takes a mark/);
  });

  it("writes nothing when anything in the request is wrong or could be two tasks", async () => {
    const before = getState();
    const good = { task: "hallway door", text: "Changed" };
    for (const [bad, says] of [
      [{ text: "x", project: "Laif" }, "No project"],
      [{ text: "x", when: "2026-02-30" }, "must be a date"],
      [{ text: "x", due: "2026-12-24" }, "due: unknown"],
      [{ task: "nothing like it", done: true }, "No task has"],
      [{ task: "the", done: true }, "say which by id"],
      [{ task: "paint the wall", parent: "measure it" }, "not itself or one of its subtasks"],
    ]) {
      expect(await call("save", { tasks: [good, bad] })).toMatch(new RegExp(`^ERROR .*${says}`));
    }
    expect(getState()).toBe(before);
  });

  it("deletes only when confirmed, and brings it back", async () => {
    expect(await call("trash", { action: "delete", tasks: ["sofa"] })).toContain("Nothing deleted yet");
    expect(find("Move the sofa")).toBeDefined();
    expect(await call("trash", { action: "delete", tasks: ["sofa"], confirmed: true })).toContain("Deleted.");
    expect(find("Move the sofa")).toBeUndefined();
    await call("trash", { action: "restore", tasks: ["sofa"] });
    expect(find("Move the sofa")).toBeDefined();
  });

  it("finds by words of the text, the notes or an id, whatever the accents, and lists", async () => {
    const out = await call("find", { queries: ["DOOR hall", "manana llamar", "door"], lists: ["someday", "habits"], closed: true });
    expect(out).toMatch(/== DOOR hall \(1\) ==\n\[door\] 2026-12-30.* · Life :: Fix the hallway door/);
    expect(out).toContain("== manana llamar (1) ==");
    expect(out).toContain("== someday (1) ==");
    expect(out).toContain("Gym (3× a week)");
  });

  it("plans again when the task changed on screen after it was read", async () => {
    const stale = JSON.parse(fs.readFileSync(file, "utf8"));
    dispatch({ type: "setNotes", id: "door", notes: "Typed on screen" });
    fs.writeFileSync(file, JSON.stringify(stale)); // the disk is still behind
    const saved = call("save", { tasks: [{ task: "door", add_notes: "From Claude" }] });
    setTimeout(() => fs.writeFileSync(file, JSON.stringify(getState())), 400);
    expect(await saved).toContain("Saved");
    expect(find("Fix the hallway door").notes).toBe("Typed on screen\n\nFrom Claude");
  });
});

describe("agent scripts", () => {
  it("lists the review's queue with whole notes", async () => {
    await send([{ type: "setNotes", id: "door", notes: long }, { type: "setPlannedFor", id: "door", plannedFor: "2026-12-23" }]);
    expect((await script("agent-queue.mjs", "--today", "2026-12-23")).out).toContain("fin de la nota");
  });

  it("sends nothing when one id, project or date is wrong", async () => {
    const before = getState();
    const good = { type: "setText", id: "door", text: "Changed" };
    for (const bad of [
      { type: "setNotes", id: "nope", notes: "x" },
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
