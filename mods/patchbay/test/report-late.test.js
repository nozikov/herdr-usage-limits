import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import { emptyQueue } from "../lib/start-queue.js";
import assert from "node:assert/strict";
import { HC_SEND_ENDS_MS } from "../lib/reports-kept.js";
import { H, resetHost } from "./stubs/ui.mjs";
import { diskAtRest } from "./disk-at-rest.mjs";
import { parseConfig } from "../lib/config.js";
import { boardCards } from "../lib/parked.js";
import { putAsk, answerAsk, openAsks, parseAsks } from "../lib/owner-asks.js";
const { REPORTS_WAITING, SESSIONS_BOARD } = await import("../roles/shared.js");
const { default: Patchbay } = await import("../main.js");

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", projects: [{ id: "backend", name: "backend", folder: "/w/backend" }] }] }), "/h");
const ID = "0a1b2c3d-5555-4222-8333-444455556666", LOG = `/h/.claude/projects/-w/${ID}.jsonl`;
const COORD = { id: ID, name: "Coordinator", worldId: "fw", coordinates: "fw", address: "t3", lastAt: 10, program: { key: "claude" } };
const API = { id: "s1", name: "API", worldId: "fw", projectId: "backend", address: "t12", dir: "/w/backend" };
const SENT = { code: 0, stdout: "{}", stderr: "" };
const DONE = "[backend / API] Done.";
const RULE = "─".repeat(40);
const cutShort = () => { throw new Error("`herdr.hc`: hc took longer than 30 s and was stopped"); };
const settled = () => diskAtRest(200);
const cx = { spawn(f) { Promise.resolve().then(() => f(cx)); }, sleep: () => diskAtRest(10) };
const report = (text) => v.agentAnswer({ kind: "report", terminal: "t12", cwd: "/w/backend", args: { text } }, cx);
const sent = () => H.hcs.filter((args) => args[0] === "send").map((args) => args[4]);
const start = () => { v.initAgentAsks({ spawn() {}, timer: { every() {} } }); v.queue = emptyQueue(); };
async function tick() { v.reportsTick(cx); await settled(); }
let v, log, box, onSend, logOpens, logDenied;

const take = (text) => { log.push(JSON.stringify({ type: "user", message: { role: "user", content: text }, timestamp: new Date().toISOString() })); };

function hcOfTheCoordinator(args) {
  if (args[0] === "send") return onSend(args[4]);
  if (args[0] === "keys") { take(box); box = ""; return SENT; }
  return { code: 0, stdout: `${RULE}\n❯ ${box}\n${RULE}\n  ? for shortcuts\n`, stderr: "" };
}

function files(command, args) {
  if (command === "find") return { code: 0, stdout: logOpens ? `${LOG}\n` : "", stderr: "" };
  if (command === "stat") return { code: 0, stdout: "100\n", stderr: "" };
  if (logDenied) return { code: command === "tail" ? 1 : 0, stdout: "", stderr: "tail: Permission denied" };
  return { code: 0, stdout: args[0] === "-c" ? log.join("\n") : "", stderr: "" };
}

beforeEach(() => {
  log = []; box = ""; logOpens = true; logDenied = false; onSend = () => SENT;
  resetHost({ terminals: ["t12", "t3"].map((address) => ({ address, state: "live" })), hcResult: hcOfTheCoordinator, exec: files });
  H.agents = [{ address: "t3", status: "idle" }];
  H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards: boardCards({ records: {} }, [COORD, API], CFG) };
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now() });
  v.publishOwnerAsks = () => {};
  v.editOwnerAsks = async (edit) => { v.ownerAsks = edit(v.ownerAsks); return v.ownerAsks; };
  start();
});

test("a report cut short after it went in reaches the coordinator once", async () => {
  onSend = (text) => { take(text); return cutShort(); };
  await report("Done."); await settled(); await tick();
  assert.deepEqual(sent(), [DONE]);
  assert.deepEqual(v.reportsWaiting, []);
});

test("a report cut short that surely did not arrive is sent again at the next look", async () => {
  onSend = cutShort;
  await report("Done."); await settled();
  assert.equal(v.reportsWaiting.length, 1);
  onSend = (text) => { take(text); return SENT; };
  await tick();
  assert.deepEqual(sent(), [DONE, DONE]);
  assert.deepEqual(v.reportsWaiting, []);
});

test("a report left in the coordinator's box gets its Enter, not a second copy", async () => {
  onSend = (text) => { box = text; return cutShort(); };
  await report("Done."); await settled(); await tick();
  assert.deepEqual(sent(), [DONE]);
  assert.deepEqual(H.hcs.filter((a) => a[0] === "keys"), [["keys", "t3", "enter"]]);
});

const AGAIN = "[backend / API] (Sent again: this may have reached you already.) Done.";
const state = async () => (await v.stateAnswer({ terminal: "t3", cwd: "/w" }, cx)).text;

test("a report whose end is not known goes once more, saying it may have come already", async () => {
  logOpens = false;
  onSend = cutShort;
  await report("Done."); await settled();
  onSend = () => SENT;
  await tick(); await tick();
  assert.deepEqual(sent(), [DONE, AGAIN]);
  assert.deepEqual(v.reportsWaiting, []);
  assert.doesNotMatch(await state(), /may not have reached you/);
});

test("a log that is there but cannot be read is not an empty log: the second copy says it may have come already", async () => {
  logDenied = true;
  onSend = (text) => { take(text); return cutShort(); };
  await report("Done."); await settled();
  onSend = () => SENT;
  await tick();
  assert.deepEqual(sent(), [DONE, AGAIN]);
});

test("before the second copy the first is looked for: found, nothing goes again", async () => {
  logOpens = false;
  onSend = (text) => { take(text); return cutShort(); };
  await report("Done."); await settled();
  logOpens = true;
  await tick();
  assert.deepEqual(sent(), [DONE]);
  assert.deepEqual(v.reportsWaiting, []);
});

test("while the first copy may still lie in the coordinator's box, the second waits", async () => {
  logOpens = false;
  onSend = (text) => { box = text; return cutShort(); };
  await report("Done."); await settled(); await tick();
  assert.deepEqual(sent(), [DONE]);
  box = ""; onSend = () => SENT;
  await tick();
  assert.deepEqual(sent(), [DONE, AGAIN]);
});

test("a report never vanishes: not known twice, or out of time, it stands in patchbay-state", async (t) => {
  t.mock.method(console, "log", () => {});
  logOpens = false;
  onSend = cutShort;
  await report("Done."); await settled(); await tick(); await tick();
  assert.equal(sent().length, 2);
  assert.deepEqual(v.reportsWaiting, []);
  H.agents = [{ address: "t3", status: "idle" }];
  v.reportsWaiting.push({ worldId: "fw", cardId: "s1", text: "[backend / API] Late.", until: 0 });
  await tick();
  const text = await state();
  assert.match(text, /may not have reached you[^]*\] \(Sent again[^]*Done\.\n {2}\[backend \/ API\] Late\./);
});

test("the notice of a block whose end is not known goes once more too", async () => {
  logOpens = false;
  onSend = cutShort;
  v.reportsWaiting.push({ worldId: "fw", cardId: "s1", blockOf: "s1", lifted: false, reason: "r", text: "[Patchbay] Blocked.", until: Date.now() + 60000 });
  await tick();
  onSend = () => SENT;
  await tick();
  assert.deepEqual(sent(), ["[Patchbay] Blocked.", "[Patchbay] (Sent again: this may have reached you already.) Blocked."]);
});

test("a reload of the mod while a report is on its way: it is looked for first, not sent again", async (t) => {
  onSend = (text) => { take(text); return new Promise(() => {}); };
  await report("Done.");
  start();
  await tick();
  assert.deepEqual([sent(), H.shared[REPORTS_WAITING].length], [[DONE], 1], "the send of the old copy may still be typing");
  const over = Date.now() + HC_SEND_ENDS_MS;
  t.mock.method(Date, "now", () => over);
  await tick(); await tick();
  assert.deepEqual(sent(), [DONE]);
  assert.deepEqual(v.reportsWaiting, []);
});

test("the owner's answer whose end is not known goes back to the list with that reason", async () => {
  logOpens = false;
  onSend = cutShort;
  v.ownerAsks = answerAsk(putAsk(parseAsks(null), "fw", { text: "Question 1?", session: null }, 0).doc, "fw", "q1", "Yes", Date.now());
  await tick();
  assert.equal(sent().length, 1);
  assert.equal(openAsks(v.ownerAsks, "fw")[0].answer.failed, "the computer was busy, and it is not known whether the answer arrived");
});

test("a send whose run Herdr broke off frees the coordinator's queue after a while: looked for first, then the next report goes", async (t) => {
  onSend = (text) => { take(text); return new Promise(() => {}); };
  await report("Done.");
  await tick();
  assert.equal(sent().length, 1);
  onSend = (text) => { take(text); return SENT; };
  const later = Date.now() + 301000;
  t.mock.method(Date, "now", () => later);
  H.shared[SESSIONS_BOARD].boot = later;
  await report("Next.");
  await tick(); await tick();
  assert.deepEqual(sent(), [DONE, "[backend / API] Next."]);
  assert.deepEqual(v.reportsWaiting, []);
});
