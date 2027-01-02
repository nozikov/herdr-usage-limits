import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import { emptyQueue } from "../lib/start-queue.js";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { diskAtRest } from "./disk-at-rest.mjs";
import { pressVerdict } from "./press-verdict.mjs";
import { parseConfig } from "../lib/config.js";
import { boardCards } from "../lib/parked.js";
const { SESSIONS_BOARD, OWNER_ASKS } = await import("../roles/shared.js");
const { default: Patchbay } = await import("../main.js");

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", projects: [{ id: "backend", name: "backend", folder: "/w/backend" }] },
  { id: "sh", name: "Ashdown", projects: [] },
] }), "/h");
const COORD = { id: "c1", name: "Coordinator", worldId: "fw", coordinates: "fw", address: "t3", lastAt: 10 };
const API = { id: "s1", name: "API", worldId: "fw", projectId: "backend", address: "t12", dir: "/w/backend", state: "idle" };
const board = (sessions) => { H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards: boardCards({ records: {} }, sessions, CFG) }; };
const cx = { spawn: (f) => f(cx), sleep: () => new Promise(() => {}), timer: { every() {} } };
let v, file;

async function start() {
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now() });
  v.initAgentAsks({ ...cx, spawn() {} }); v.queue = emptyQueue();
  await v.loadOwnerAsks();
}
const send = (kind, args, terminal = "t3") => v.agentAnswer({ kind, terminal, cwd: "/x", args }, cx);
const put = (over, terminal) => send("question", { action: "put", text: "Publish the video?", why: "Ready.", options: ["Yes", "No"], session: "t12", ...over }, terminal);
const settled = () => diskAtRest(50);
const listed = (world = "fw") => H.shared[OWNER_ASKS]?.worlds?.[world] ?? [];

beforeEach(async () => {
  const appHome = mkdtempSync(join(tmpdir(), "pb-asks-"));
  mkdirSync(join(appHome, "data", "patchbay"), { recursive: true });
  file = join(appHome, "data", "patchbay", "owner-asks.json");
  resetHost({ appHome, terminals: [{ address: "t12", state: "live" }, { address: "t3", state: "live" }] });
  H.exec = async (cmd, args) => { if (cmd === "chmod") return { code: 0, stdout: "", stderr: "" }; if (cmd !== "mv") return { code: 1, stdout: "", stderr: "" }; renameSync(args[0], args[1]); return { code: 0, stdout: "", stderr: "" }; };
  board([COORD, API]);
  await start();
});

test("with no questions nothing is published, so a quiet panel carries no extra key", () => {
  assert.equal(H.shared[OWNER_ASKS], undefined);
});

test("the coordinator's question is written to the disk and published with the session it is about", async () => {
  const r = await put();
  assert.deepEqual(r, { ok: true, text: "q1 is on the owner's list (1 open). The owner's answer comes to you." });
  assert.deepEqual(listed().map((a) => [a.id, a.text, a.why, a.options, a.session]), [["q1", "Publish the video?", "Ready.", ["Yes", "No"], { id: "s1", name: "API", address: "t12" }]]);
  assert.match(readFileSync(file, "utf8"), /Publish the video/);
});

test("a reload of the mod reads the same questions back", async () => {
  await put();
  H.shared[OWNER_ASKS] = null;
  await start();
  assert.deepEqual(listed().map((a) => a.id), ["q1"]);
});

test("the same question again adds nothing and says so", async () => {
  await put();
  const r = await put();
  assert.equal(r.ok, true);
  assert.match(r.text, /already as q1/);
  assert.equal(listed().length, 1);
});

test("an ordinary session keeps no list", async () => {
  const r = await put({}, "t12");
  assert.equal(r.ok, false);
  assert.match(r.error, /Only a world's coordinator/);
});

test("a question is about a session of the coordinator's own world only", async () => {
  board([COORD, { ...API, worldId: "sh", projectId: null }]);
  assert.match((await put()).error, /No session "t12" in your world/);
});

test("the coordinator is told when the session asks the owner itself, so one thing is not counted twice", async () => {
  board([COORD, { ...API, state: "waiting", question: "Merge?" }]);
  assert.match((await put()).text, /in its own tab too/);
});

test("a question is changed and taken off by its number", async () => {
  await put();
  assert.equal((await send("question", { action: "change", id: "q1", text: "Publish today?" })).ok, true);
  assert.deepEqual(listed().map((a) => [a.id, a.text, a.why]), [["q1", "Publish today?", "Ready."]]);
  assert.deepEqual(await send("question", { action: "done", id: "q1" }), { ok: true, text: "q1 is off the owner's list (0 open)." });
  assert.deepEqual(H.shared[OWNER_ASKS].worlds, {});
  assert.equal((await send("question", { action: "done", id: "q1" })).ok, false);
});

test("a question that could not be written is not shown as put", async () => {
  H.exec = async () => ({ code: 1, stdout: "", stderr: "" });
  const r = await put();
  assert.equal(r.ok, false);
  assert.deepEqual(listed(), []);
});

test("a dismissed question leaves the list and patchbay-state tells the coordinator, without a turn of its own", async () => {
  await put();
  pressVerdict(v, cx, { action: "dismiss", id: "q1" }); await settled();
  assert.deepEqual(listed(), []);
  assert.deepEqual(H.hcs, []);
  const state = await send("state", {});
  assert.match(state.text, /Dismissed by the owner without an answer[^\n]*\n- q1 "Publish the video\?"/);
  assert.match((await put()).text, /dismissed this question/);
});

test("patchbay-state shows the open questions to the coordinator and not to an ordinary session", async () => {
  await put();
  assert.match((await send("state", {})).text, /Questions waiting for the owner 1/);
  assert.doesNotMatch((await send("state", {}, "t12")).text, /Questions waiting/);
});

test("two changes at once are both kept on the disk", async () => {
  await put();
  await Promise.all([put({ text: "Merge?" }), send("question", { action: "change", id: "q1", why: "Later." })]);
  const saved = JSON.parse(readFileSync(file, "utf8")).worlds.fw.open;
  assert.deepEqual(saved.map((a) => [a.id, a.why]), [["q1", "Later."], ["q2", "Ready."]]);
});

test("a list file that is not JSON is put aside, not written over in silence", async () => {
  writeFileSync(file, "{broken");
  await start();
  await put();
  assert.equal(listed().length, 1);
  assert.equal(readFileSync(`${file}.bad`, "utf8"), "{broken");
});

test("a list that did not load at the start of Herdr is loaded by the queue's tick, without any command", async () => {
  await put();
  H.shared[OWNER_ASKS] = null;
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now() });
  v.initAgentAsks({ ...cx, spawn() {} }); v.queue = emptyQueue();
  const loads = [];
  v.reportsTick({ ...cx, spawn: (f) => loads.push(f(cx)) });
  await Promise.all(loads);
  assert.deepEqual(listed().map((a) => a.id), ["q1"]);
});

test("a command loads the list itself when nothing has yet", async () => {
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now() });
  v.initAgentAsks({ ...cx, spawn() {} }); v.queue = emptyQueue();
  assert.equal((await put()).ok, true);
});

test("a list that is on the disk but cannot be read now is never taken for an empty one and written over", { skip: process.getuid?.() === 0 }, async () => {
  await put();
  const kept = readFileSync(file, "utf8");
  chmodSync(file, 0o000);
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now() });
  v.initAgentAsks({ ...cx, spawn() {} }); v.queue = emptyQueue();
  assert.equal((await put({ text: "Another?" })).ok, false);
  chmodSync(file, 0o600);
  assert.equal(readFileSync(file, "utf8"), kept);
  assert.equal((await put({ text: "Another?" })).ok, true);
  assert.equal(listed().length, 2);
});

test("a read of the list that never comes back holds neither patchbay-state nor a question: both answer in time and say so", async () => {
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now() });
  v.initAgentAsks({ ...cx, spawn() {} }); v.queue = emptyQueue();
  v.loadOwnerAsks = () => new Promise(() => {});
  const waits = [], soon = { ...cx, sleep: async (ms) => { waits.push(ms); } };
  const state = await v.agentAnswer({ kind: "state", terminal: "t3", cwd: "/x", args: {} }, soon);
  assert.equal(state.ok, true);
  assert.match(state.text, /the list is not read yet/);
  const refused = await v.agentAnswer({ kind: "question", terminal: "t3", cwd: "/x", args: { action: "put", text: "Publish?" } }, soon);
  assert.equal(refused.ok, false);
  assert.ok(waits.every((ms) => ms < 5000));
});
