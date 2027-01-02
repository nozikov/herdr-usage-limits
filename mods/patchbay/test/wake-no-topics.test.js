import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import { emptyQueue } from "../lib/start-queue.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { diskAtRest } from "./disk-at-rest.mjs";
import { parseConfig } from "../lib/config.js";
import { fallAsleep } from "../lib/asleep-store.js";
import { parseAsks } from "../lib/owner-asks.js";
const { default: Patchbay } = await import("../main.js");
const { TALKS } = await import("../roles/shared.js");
const { postAct } = await import("../roles/session-acts.js");

const CONV = "0a1b2c3d-2222-4222-8333-444455556667", FOLDER = "/w/product";
const CFG = parseConfig(JSON.stringify({ version: 1, language: "en", defaultAgent: "claude", worlds: [{ id: "fw", name: "Eastley", projects: [{ id: "product", folder: FOLDER }] }] }), "/h");
const COORD = { id: "c1", name: "Coordinator", worldId: "fw", coordinates: "fw", projectId: null, address: "t3", state: "idle", agent: "claude", lastAt: 10, children: [], cwd: "/h" };
const FLAGS = ["--permission-mode", "plan"];
const HELD_FOR_EVER_MS = 200, QUIET_TURNS = 50;
async function settled() {
  for (let seen = -1; seen !== jobs.length;) {
    seen = jobs.length;
    await Promise.race([Promise.all(jobs), new Promise((resolve) => { setTimeout(resolve, HELD_FOR_EVER_MS); })]);
    await diskAtRest(QUIET_TURNS);
  }
}
const jobs = [];
const cx = { notify() {}, spawn(f) { jobs.push(Promise.resolve().then(() => f(cx))); }, sleep: () => new Promise(() => {}), timer: { every() {} } };
let clock, panel, keys;
const pass = (c, ms) => c.mock.timers.setTime(clock += ms);

beforeEach((c) => {
  clock = 1_800_000_000_000;
  c.mock.timers.enable({ apis: ["Date"], now: clock });
  const appHome = mkdtempSync(join(tmpdir(), "pb-wake-"));
  c.after(() => rmSync(appHome, { recursive: true, force: true }));
  resetHost({ appHome, home: "/h", terminals: [{ address: "t3", state: "live" }], programs: [{ key: "claude", name: "Claude", run: ["claude"], installed: true }] });
  H.exec = () => ({ code: 0, stdout: "", stderr: "" });
  const store = fallAsleep({ version: 1, records: { [CONV]: { name: "Public repo", projectId: "product", startedBy: "fw", startedFrom: "c1" } } },
    { id: CONV, agent: "claude", projectId: "product", lastAt: clock }, { cwd: FOLDER, flags: FLAGS }, clock);
  panel = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CFG, boot: clock, store, live: [], logs: new Map(), published: {}, knownKeys: new Set(), sessions: () => [COORD], flush() {} });
  keys = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: clock - 1000, historyStartAt: 0, snapshot: () => [], publishOwnerAsks() {} });
  keys.initAgentAsks({ spawn() {}, timer: { every() {} } }); keys.queue = emptyQueue();
  keys.ownerAsks = parseAsks(null);
});

async function quietMinutes(c) {
  for (let i = 0; i < 30; i += 1) { panel.publish([], cx); pass(c, 5000); }
  assert.equal(H.shared[TALKS], undefined, "the world has no topics");
}

test("in a world that has had no topics for minutes, patchbay-wake goes all the way from the command to an open tab", async (c) => {
  await quietMinutes(c);
  keys.wakeAnswer({ terminal: "t3", cwd: "/h", args: { session: "Public repo", text: "Go on" } }, cx, `${clock}-1-00000001`);
  await settled();
  pass(c, 1000);
  panel.publish([], cx);
  await settled();
  keys.historyStartTick(cx);
  await settled();
  assert.deepEqual(H.runs.map(([, a]) => [a.focus, a.argv.slice(-6)]), [[false, ["claude", ...FLAGS, "--resume", CONV].slice(-6)]]);
});

test("a delivered answer lifts the block there too, and a topic's outcome is noted", async (c) => {
  await quietMinutes(c);
  panel.store.records.s1 = { parkedAt: clock - 1000 };
  panel.store.records.s2 = { talk: true };
  postAct("unpark", "s1", { upTo: clock });
  postAct("talkDone", "s2");
  panel.publish([], cx);
  assert.equal(panel.store.records.s1.parkedAt, 0);
  assert.ok(panel.store.records.s2.talkDoneAt > 0);
});
