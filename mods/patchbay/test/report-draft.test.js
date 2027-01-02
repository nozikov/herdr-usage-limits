import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diskWatch, turns } from "./disk-at-rest.mjs";
import { H, resetHost } from "./stubs/ui.mjs";
import { emptyQueue } from "../lib/start-queue.js";
import { parseConfig } from "../lib/config.js";
import { boardCards } from "../lib/parked.js";
import { answerAsk, openAsks, parseAsks, putAsk } from "../lib/owner-asks.js";
import { REPORT_KEEP_MS, REPORT_SEND_WAIT_MS } from "../lib/coordinator-report.js";
import { HC_SEND_ENDS_MS, KEPT_MAX_MS } from "../lib/reports-kept.js";
const { REPORTS_WAITING, ROWS, SESSIONS_BOARD } = await import("../roles/shared.js");
const { default: Patchbay } = await import("../main.js");

const CFG = parseConfig(JSON.stringify({ version: 1, language: "ru", worlds: [
  { id: "fw", name: "Eastley", projects: [{ id: "backend", name: "backend", folder: "/w/backend" }] }] }), "/h");
const ID = "0a1b2c3d-5555-4222-8333-444455556666", LOG = `/h/.claude/projects/-w/${ID}.jsonl`;
const COORD = { id: ID, name: "Coordinator", worldId: "fw", coordinates: "fw", address: "t3", tab: "tab3", lastAt: 10, state: "idle", program: { key: "claude" } };
const API = { id: "s1", name: "API", worldId: "fw", projectId: "backend", address: "t12", dir: "/w/backend" };
const OK = { code: 0, stdout: "{}", stderr: "" }, RULE = "─".repeat(60), MINUTE = 60000, NOW = Date.UTC(2027, 0, 1, 9);
const app = mkdtempSync(join(tmpdir(), "pb-draft-"));
const file = join(app, "data/patchbay/reports-waiting.json");
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => { mock.timers.reset(); rmSync(app, { recursive: true, force: true }); });

const disk = diskWatch(), settled = () => disk.atRest();
const cx = { spawn(f) { Promise.resolve().then(() => f(cx)); }, sleep: (ms) => (isPatient && ms >= REPORT_SEND_WAIT_MS ? new Promise(() => {}) : disk.atRest(40)) };
const sent = () => H.hcs.filter((args) => args[0] === "send").map((args) => args[4]);
const looks = (verb) => H.hcs.filter((args) => args[0] === verb).length;
const report = (text) => v.agentAnswer({ kind: "report", terminal: "t12", cwd: "/w/backend", args: { text } }, cx);
const screen = (words) => `${RULE}\n❯ ${words}\n${RULE}\n  ? for shortcuts`;
let v, box, suggests, hasStyles, log, onSend, isPatient;

async function until(isSo) { while (!isSo()) await turns(10); }
function onABusyComputer() {
  isPatient = true;
  H.hcResult = async (args) => { await turns(200); return host(args); };
}

function host([verb, , key, , text]) {
  if (verb === "read") return { ...OK, stdout: screen(box) };
  if (verb === "exec") return hasStyles ? { ...OK, stdout: screen(`\u001b[${suggests ? 2 : 39}m${box}\u001b[0m`).replaceAll("\n", "\r\n") } : { ...OK, code: 1, stdout: "" };
  if (verb === "keys") { if (key === "space" && suggests) box = ""; return OK; }
  return verb === "send" ? onSend(text) : OK;
}

function exec(command, args) {
  if (["chmod", "mv"].includes(command)) { execFileSync(command, args); return OK; }
  if (command === "find") return { ...OK, stdout: `${LOG}\n` };
  if (command === "stat") return { ...OK, stdout: "100\n" };
  return { ...OK, stdout: args[0] === "-c" ? log.join("\n") : "" };
}

const board = (...sessions) => { H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards: boardCards({ records: {} }, sessions, CFG) }; };
async function startMods() {
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now(), publishOwnerAsks() {} });
  v.editOwnerAsks = async (edit) => { v.ownerAsks = edit(v.ownerAsks); return v.ownerAsks; };
  v.initAgentAsks({ spawn() {}, timer: { every() {} } });
  v.queue = emptyQueue();
  await disk.add(v).takeReportsFromDisk();
}
async function startHerdr(...sessions) {
  resetHost({ home: "/h", appHome: app, hcResult: host, exec, terminals: ["t12", "t3"].map((address) => ({ address, state: "live" })), agents: [{ address: "t3", status: "idle" }] });
  board(...sessions);
  await startMods();
}
async function tick(ms = 5000) { mock.timers.tick(ms); v.reportsTick(cx); await settled(); }

beforeEach(async () => {
  await settled();
  disk.forget();
  mock.timers.setTime(NOW);
  rmSync(join(app, "data"), { recursive: true, force: true });
  [box, suggests, hasStyles, log, onSend, isPatient] = ["", false, true, [], () => OK, false];
  await startHerdr(COORD, API);
});

test("a report waits for hours while the owner's unfinished text stands in the box, and goes once it is gone", async () => {
  box = "my unfinished words";
  assert.match((await report("Done.")).text, /The owner has unfinished text in the input box of the coordinator of "Eastley"/);
  for (let n = 0; n < 200; n++) await tick(MINUTE);
  assert.deepEqual([sent(), v.reportsWaiting.length], [[], 1]);
  assert.equal(looks("keys"), 0, "no key is pressed beside the owner's words");
  box = "";
  await tick();
  assert.deepEqual([sent(), v.reportsWaiting], [["[backend / API] Done."], []]);
});

test("the owner is told once after ten minutes, with what to do", async () => {
  box = "my unfinished words";
  await report("Done.");
  await settled();
  for (let gone = 0; gone < REPORT_KEEP_MS - 10000; gone += 5000) await tick();
  assert.deepEqual(H.notified, []);
  for (let n = 0; n < 300; n++) await tick();
  assert.deepEqual(H.notified.map((n) => [n.level, n.title, n.body]), [["error", "Координатор «Eastley»: ждут отчёты", "Допишите свой текст в терминале"]]);
});

test("a standing draft is known by its words: its colours are read again once a minute, not at every look", async () => {
  box = "my unfinished words";
  await report("Done.");
  await settled();
  for (let n = 0; n < 24; n++) await tick();
  assert.ok(looks("exec") <= 3, `${looks("exec")} reads in two minutes`);
  box = "my unfinished words and more";
  await tick();
  assert.deepEqual(sent(), []);
});

test("Claude's own suggestion keeps nothing waiting", async () => {
  [box, suggests] = ["run the tests", true];
  onABusyComputer();
  assert.match((await report("Done.")).text, /^Delivered/);
  assert.equal(looks("keys"), 0);
});

test("a second report behind a draft says why it waits, and both go as one message", async () => {
  box = "my unfinished words";
  onABusyComputer();
  await report("One.");
  assert.match((await report("Two.")).text, /The owner has unfinished text/);
  box = "";
  await tick();
  await until(() => sent().length);
  assert.deepEqual(sent(), ["[backend / API] One.\n\n[backend / API] Two."]);
});

test("without styles a hidden tab is asked with a key, a shown one only waits", async () => {
  [box, suggests, hasStyles] = ["run the tests", true, false];
  const rows = (shown) => { H.shared[ROWS] = { boot: Date.now(), at: Date.now(), rows: [{ id: ID, address: "t3", tab: "tab3", state: "idle", shown }] }; };
  rows(true);
  await report("Done.");
  await tick();
  assert.deepEqual([looks("keys"), sent()], [0, []]);
  rows(false);
  await tick(MINUTE);
  assert.deepEqual([looks("keys"), sent()], [2, ["[backend / API] Done."]]);
});

test("the owner's answer from the list waits too, and its card says what for", async () => {
  box = "my unfinished words";
  v.ownerAsks = answerAsk(putAsk(parseAsks(null), "fw", { text: "Merge?", session: null }, 1).doc, "fw", "q1", "Yes", Date.now());
  await tick();
  const card = () => v.asksWithRoom({ fw: openAsks(v.ownerAsks, "fw") }).fw[0]?.answer;
  for (let n = 0; n < 30; n++) await tick(MINUTE);
  assert.deepEqual([card().draft, card().failed, sent()], [true, undefined, []]);
  box = "";
  await tick();
  assert.deepEqual([sent(), card()], [["[Owner's answer to q1] Merge?\nYes"], undefined]);
});

test("a waiting report outlives a restart of Herdr: it is on disk for the owner only, and goes once", async () => {
  box = "my unfinished words";
  await report("Done.");
  await settled();
  assert.equal(statSync(file).mode & 0o777, 0o600);
  box = "";
  await startHerdr(COORD, API);
  await tick();
  assert.deepEqual(sent(), ["[backend / API] Done."]);
  await startHerdr(COORD, API);
  await tick();
  assert.deepEqual([sent(), JSON.parse(readFileSync(file, "utf8")).reports], [[], []]);
});

test("a report Herdr was typing when it ended is looked for first: one that went in is not typed again, one that did not goes now", async () => {
  onSend = () => new Promise(() => {});
  await report("Done.");
  await settled();
  const [{ out }] = JSON.parse(readFileSync(file, "utf8")).reports;
  assert.equal(out.typed, "[backend / API] Done.");
  const onDisk = readFileSync(file, "utf8");
  log = [JSON.stringify({ type: "user", message: { role: "user", content: out.typed }, timestamp: new Date().toISOString() })];
  onSend = () => OK;
  await startHerdr(COORD, API);
  await tick();
  assert.equal(v.reportsWaiting.length, 1, "the send of the old window may still be typing");
  await tick(HC_SEND_ENDS_MS);
  assert.deepEqual([sent(), v.reportsWaiting], [[], []]);
  log = [];
  writeFileSync(file, onDisk);
  await startHerdr(COORD, API);
  for (let n = 0; n < 8; n++) await tick();
  assert.deepEqual(sent(), ["[backend / API] Done."]);
});

test("after a restart a report waits for its coordinator to be opened, a week at most", async () => {
  box = "my unfinished words";
  await report("Done.");
  await settled();
  const onDisk = readFileSync(file, "utf8");
  box = "";
  await startHerdr(API);
  for (let n = 0; n < 60; n++) await tick(MINUTE);
  assert.equal(v.reportsWaiting.length, 1);
  board(COORD, API);
  await tick();
  assert.deepEqual(sent(), ["[backend / API] Done."]);
  writeFileSync(file, onDisk);
  mock.timers.tick(KEPT_MAX_MS);
  await startHerdr(COORD, API);
  await tick();
  assert.deepEqual(sent(), []);
});

test("Herdr's memory may come back older than the disk: what only the disk knows is added, and nothing twice", async () => {
  box = "my unfinished words";
  await report("One.");
  await settled();
  const older = H.shared[REPORTS_WAITING];
  await report("Two.");
  await settled();
  await startHerdr(COORD, API);
  H.shared[REPORTS_WAITING] = older;
  await startMods();
  box = "";
  await tick();
  assert.equal(sent().length, 1);
  assert.deepEqual(sent()[0].split("\n\n").sort(), ["[backend / API] One.", "[backend / API] Two."]);
});

test("a reload of the mods alone takes the queue from memory, not a second time from disk", async () => {
  box = "my unfinished words";
  await report("Done.");
  await settled();
  const shared = H.shared[REPORTS_WAITING];
  await startMods();
  assert.deepEqual([shared.length, v.reportsWaiting.length], [1, 1]);
});

test("a broken file of waiting reports is set aside and stops nothing", async () => {
  writeFileSync(file, "{ broken");
  await startHerdr(COORD, API);
  onABusyComputer();
  assert.match((await report("Done.")).text, /^Delivered/);
  assert.equal(readFileSync(`${file}.bad`, "utf8"), "{ broken");
});
