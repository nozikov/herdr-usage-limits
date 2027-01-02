import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { diskWatch, turns } from "./disk-at-rest.mjs";
import { pressInChat, pressVerdict } from "./press-verdict.mjs";
import { parseConfig } from "../lib/config.js";
import { boardCards } from "../lib/parked.js";
import { openAsks } from "../lib/owner-asks.js";
import { isHeld } from "../lib/hold.js";
import { emptyQueue } from "../lib/start-queue.js";

const { OWNER_VERDICTS, REPORTS_MISSED, REPORTS_WAITING, ROWS, SESSIONS_BOARD } = await import("../roles/shared.js");
const { isAllOnDisk } = await import("../roles/reports-kept.js");
const { LEASE_MS } = await import("../roles/queue-lease.js");
const { default: Patchbay } = await import("../main.js");

const CFG = parseConfig(JSON.stringify({ version: 1, language: "ru", worlds: [
  { id: "fw", name: "Eastley", projects: [{ id: "backend", name: "backend", folder: "/w/backend" }] }] }), "/h");
const ID = "0a1b2c3d-5555-4222-8333-444455556666", PARENT_ID = "1a1b2c3d-5555-4222-8333-444455556666";
const COORD = { id: ID, name: "Coordinator", worldId: "fw", coordinates: "fw", address: "t3", tab: "tab3", lastAt: 10, state: "idle", program: { key: "claude" } };
const PARENT = { id: PARENT_ID, name: "Parent", worldId: "fw", projectId: "backend", address: "t20", tab: "tab9", lastAt: 9, state: "idle", program: { key: "claude" } };
const API = { id: "s1", name: "API", worldId: "fw", projectId: "backend", address: "t12", dir: "/w/backend" };
const OK = { code: 0, stdout: "{}", stderr: "" }, RULE = "─".repeat(60), MINUTE = 60000, NOW = Date.UTC(2027, 0, 1, 9);
const DRAFT = "my unfinished words", DONE = "[backend / API] Done.";
const app = mkdtempSync(join(tmpdir(), "pb-windows-"));
const file = join(app, "data/patchbay/reports-waiting.json");
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => { mock.timers.reset(); rmSync(app, { recursive: true, force: true }); });

const disk = diskWatch(), settled = () => disk.atRest();
const UNTIL_MS = 20000;
const until = async (isSo) => {
  const started = performance.now();
  while (!isSo()) { assert.ok(performance.now() - started < UNTIL_MS, `never came true: ${isSo}`); await turns(10); }
};
async function tickUntil(view, isSo) {
  while (!isSo()) await tick([view]);
}
const cx = { spawn(f) { Promise.resolve().then(() => f(cx)); }, sleep: () => disk.atRest(40) };
const screen = (words) => `${RULE}\n❯ ${words}\n${RULE}\n  ? for shortcuts`;
const codex = (words) => ["  Local", RULE, `› ${words}`, RULE, "  GPT-6 · Context 100% left", "  ← for agents · ? for shortcuts"].join("\n");
const sends = () => H.hcs.filter((args) => args[0] === "send").map((args) => [args[1], args[4]]);
const looks = (verb) => H.hcs.filter((args) => args[0] === verb).length;
const onDisk = () => JSON.parse(readFileSync(file, "utf8")).reports.map((entry) => entry.text);
const report = (view, text) => view.agentAnswer({ kind: "report", terminal: "t12", cwd: "/w/backend", args: { text } }, cx);
const worldOf = async (view) => { const a = await view.agentAnswer({ kind: "state", terminal: "t3", cwd: "/w", args: {} }, cx); return a.text ?? a.error; };
let isNoteRefused = false;
let box, painted, moves, paper;

function host([verb]) {
  if (verb === "read") return { ...OK, stdout: paper(box) };
  if (verb === "exec") return painted ? { ...OK, stdout: screen(`\u001b[39m${box}\u001b[0m`).replaceAll("\n", "\r\n") } : { ...OK, code: 1, stdout: "" };
  return OK;
}

function exec(command, args) {
  if (command === "mv" && isNoteRefused && args[1] === file) return { ...OK, code: 1 };
  if (command === "mv" && moves.length) return moves.shift()();
  if (["chmod", "mv"].includes(command)) { execFileSync(command, args); return OK; }
  return { ...OK, stdout: "" };
}

const opens = (address) => { H.terminals.push({ address, state: "live" }); H.agents.push({ address, status: "idle" }); };
const board = (...sessions) => { H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards: boardCards({ records: {} }, sessions, CFG) }; };

async function openWindow() {
  const view = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now(), publishOwnerAsks() {} });
  view.editOwnerAsks = async (edit) => { view.ownerAsks = edit(view.ownerAsks); return view.ownerAsks; };
  view.initAgentAsks({ spawn() {}, timer: { every() {} } });
  view.queue = emptyQueue();
  await disk.add(view).takeReportsFromDisk();
  return view;
}

function startHerdr(...sessions) {
  const addresses = ["t12", ...sessions.map((s) => s.address).filter((address) => address !== "t12")];
  resetHost({ home: "/h", appHome: app, hcResult: host, exec, terminals: addresses.map((address) => ({ address, state: "live" })),
    agents: addresses.slice(1).map((address) => ({ address, status: "idle" })) });
  board(...sessions);
  return openWindow();
}

async function tick(views, ms = 5000, times = 1) {
  for (let n = 0; n < times; n++) { mock.timers.tick(ms); for (const view of views) view.reportsTick(cx); await settled(); }
}

beforeEach(async () => {
  await settled();
  disk.forget();
  mock.timers.setTime(NOW);
  rmSync(join(app, "data"), { recursive: true, force: true });
  isNoteRefused = false;
  [box, painted, moves, paper] = [DRAFT, true, [], screen];
});

test("two windows: reports taken by either are all on disk, and each goes once", async () => {
  const one = await startHerdr(COORD, API), two = await openWindow();
  await report(one, "One."); await settled();
  await report(two, "Two."); await settled();
  await tick([one, two], 5000, 4);
  assert.deepEqual(onDisk().sort(), ["[backend / API] One.", "[backend / API] Two."]);
  box = "";
  await tick([one, two], 5000, 4);
  assert.equal(sends().length, 1);
  assert.deepEqual(sends()[0][1].split("\n\n").sort(), ["[backend / API] One.", "[backend / API] Two."]);
  assert.deepEqual(onDisk(), []);
});

test("a window that closes takes no report with it, whether it was the one that sends or not", async () => {
  for (const closes of [0, 1]) {
    const windows = [await startHerdr(COORD, API), await openWindow()];
    box = DRAFT;
    await report(windows[0], "One."); await settled();
    await report(windows[1], "Two."); await settled();
    const [left] = windows.filter((_, i) => i !== closes);
    await tick([left], LEASE_MS / 3, 5);
    box = "";
    await tick([left], 5000, 3);
    assert.deepEqual(sends().flatMap(([, text]) => text.split("\n\n")).sort(), ["[backend / API] One.", "[backend / API] Two."], `window ${closes}`);
  }
});

const isSaved = (view) => isAllOnDisk(view) && !isHeld(view, "write reports");

test("a write that failed or never ended is made again at a later tick", async () => {
  for (const broken of [async () => ({ ...OK, code: 1 }), disk.neverEnds]) {
    const view = await startHerdr(COORD, API);
    moves = [() => broken(view)];
    await report(view, "Done."); await settled();
    await tick([view], 5000, 4);
    await until(() => isSaved(view));
    assert.deepEqual(onDisk(), [DONE]);
    rmSync(file);
  }
});

test("a write given up as lost that lands after a newer one is written over: a delivered report does not come back after a restart", async () => {
  const view = await startHerdr(COORD, API);
  let land = null, landed = null;
  const work = H.exec;
  H.exec = (command, args) => {
    if (command !== "mv" || land || !readFileSync(args[0], "utf8").includes(DONE)) return work(command, args);
    disk.neverEnds(view);
    return new Promise((resolve) => { land = async () => { const moved = await work(command, args); landed = onDisk(); resolve(moved); }; });
  };
  await report(view, "Done."); await settled();
  box = "";
  await tick([view], 5000, 4);
  await until(() => sends().length === 1 && isSaved(view));
  await land();
  assert.deepEqual(landed, [DONE]);
  await settled();
  await until(() => isSaved(view));
  assert.deepEqual(onDisk(), []);
});

test("a file that could not be read at the start is read again, and its reports are kept", async () => {
  const before = await startHerdr(COORD, API);
  await report(before, "Done.");
  await until(() => before.reportsWaiting[0].draft && isSaved(before));
  const text = readFileSync(file, "utf8");
  rmSync(file);
  mkdirSync(file);
  const view = await startHerdr(COORD, API);
  assert.equal(view.areReportsRead, false);
  rmSync(file, { recursive: true });
  writeFileSync(file, text);
  box = "";
  await tickUntil(view, () => sends().length);
  assert.deepEqual(sends(), [["t3", DONE]]);
});

test("after a restart a report goes to the session that waits for it, not to the coordinator that is listed first", async () => {
  const child = { ...API, startedFrom: PARENT_ID };
  const before = await startHerdr(COORD, PARENT, child);
  await report(before, "Done."); await settled();
  box = "";
  const view = await startHerdr(COORD, { ...API });
  await tick([view]);
  assert.deepEqual(sends(), []);
  board(COORD, PARENT, { ...API });
  opens("t20");
  await tick([view]);
  assert.deepEqual(sends(), [["t20", DONE]]);
});

test("a kept report that finds nobody is shown as not delivered after ten minutes, and no more once it is", async () => {
  const before = await startHerdr(COORD, API);
  await report(before, "Done."); await settled();
  box = "";
  const view = await startHerdr(API);
  await tick([view], MINUTE, 12);
  assert.equal(H.shared[REPORTS_WAITING][0].undelivered, true);
  board(COORD, API);
  opens("t3");
  assert.match(await worldOf(view), /found nobody[^]*\[backend \/ API\] Done\./);
  await tick([view]);
  assert.deepEqual(sends(), [["t3", DONE]]);
  assert.doesNotMatch(await worldOf(view), /\[backend \/ API\] Done\./);
});

test("a kept report whose week is over or whose world is gone ends among the missed ones, not silently", async () => {
  const before = await startHerdr(COORD, API);
  await report(before, "Done."); await settled();
  const view = await startHerdr(API);
  await tick([view], 24 * 60 * MINUTE, 7);
  board(COORD, API);
  opens("t3");
  assert.match(await worldOf(view), /may not have reached you[^]*Done\./);
  rmSync(file);
  const again = await startHerdr(COORD, API);
  await report(again, "Done."); await settled();
  const late = await startHerdr();
  late.config = { ...CFG, worlds: [] };
  await tick([late], MINUTE, 12);
  assert.equal(late.reportsWaiting.length, 0);
  late.config = CFG;
  opens("t3");
  board(COORD, API);
  assert.match(await worldOf(late), /may not have reached you[^]*Done\./);
});

test("words typed while the send is being noted on disk keep the report waiting", async () => {
  box = "";
  const view = await startHerdr(COORD, API);
  moves = [() => { box = DRAFT; return { ...OK, code: 1 }; }];
  const answer = await report(view, "Done.");
  await settled();
  assert.deepEqual(sends(), []);
  assert.match(answer.text, /unfinished text/);
  box = "";
  await tick([view]);
  assert.deepEqual(sends(), [["t3", DONE]]);
});

test("colours that cannot be read are asked for once a minute, not at every tick", async () => {
  painted = false;
  const view = await startHerdr(COORD, API);
  await report(view, "Done."); await settled();
  await tick([view], 5000, 24);
  assert.ok(looks("exec") <= 4, `${looks("exec")} starts of python3 in two minutes`);
});

test("the ten minutes of a draft go on while the coordinator works and while the computer sleeps", async () => {
  const view = await startHerdr(COORD, API);
  await report(view, "Done."); await settled();
  for (let n = 0; n < 4; n++) {
    H.agents[0].status = "working"; await tick([view], 2 * MINUTE);
    H.agents[0].status = "idle"; await tick([view], MINUTE);
  }
  assert.equal(H.notified.filter((n) => n.level === "error").length, 1);
});

test("on another machine, where no colours can be read, words in the box hold nothing back, as before", async () => {
  [box, paper] = ["Something new to ask", codex];
  const view = await startHerdr({ ...COORD, address: "box/t3", program: { key: "codex" } }, API);
  await report(view, "Done."); await settled();
  assert.deepEqual([sends(), looks("exec")], [[["box/t3", DONE]], 0]);
});

test("what a closed window was given and had not taken is found by a window with nothing of its own", async () => {
  const one = await startHerdr(COORD, API), two = await openWindow(), three = await openWindow();
  await report(one, "One."); await settled();
  await report(two, "Two."); await settled();
  box = "";
  await tick([three], LEASE_MS / 2, 6);
  assert.deepEqual(sends().flatMap(([, text]) => text.split("\n\n")).sort(), ["[backend / API] One.", "[backend / API] Two."]);
  assert.deepEqual(onDisk(), []);
});

function heldLook() {
  const normal = H.hcResult;
  let open, isStopped = false;
  const gate = new Promise((resolve) => { open = resolve; });
  H.hcResult = async (args) => { if (args[0] === "read" && !isStopped) { isStopped = true; await gate; } return normal(args); };
  return open;
}

test("a second window that opens during the look into the box does not take the lead from the one that types", async () => {
  const one = await startHerdr(COORD, API);
  box = "";
  const open = heldLook(), answer = report(one, "Done.");
  await settled();
  const two = await openWindow();
  open(); await answer;
  await tick([one, two], 5000, 20);
  assert.deepEqual(sends(), [["t3", DONE]]);
});

test("a window that lost the lead during its look types nothing: the one that has it does", async () => {
  const one = await startHerdr(COORD, API), two = await openWindow();
  box = "";
  const open = heldLook(), answer = report(one, "Done.");
  await settled();
  await tick([two], 60 * MINUTE);
  await tick([two], LEASE_MS + 1000, 2);
  open(); await answer; await settled();
  await tick([two, one], 5000, 10);
  assert.deepEqual(sends(), [["t3", DONE]]);
});

test("without colours a suggestion that comes back after the key holds the report no second time", async () => {
  [box, painted] = ["run the tests", false];
  const one = await startHerdr(COORD, API);
  H.shared[ROWS] = { boot: Date.now(), at: Date.now(), rows: [{ id: ID, address: "t3", tab: "tab3", state: "idle", shown: false }] };
  H.hcResult = (args) => { if (args[0] === "keys") box = args[2] === "space" ? "" : "run the tests"; return host(args); };
  await report(one, "Done."); await settled();
  await tick([one], 5000, 4);
  assert.deepEqual(sends(), [["t3", DONE]]);
});

test("a starred session's report to the session that started it waits for that session over a restart", async () => {
  const child = { ...API, startedFrom: PARENT_ID, star: true };
  const before = await startHerdr(COORD, PARENT, child);
  await report(before, "Done."); await settled();
  box = "";
  const view = await startHerdr(COORD, child);
  await tick([view]);
  board(COORD, PARENT, child);
  opens("t20");
  await tick([view], 5000, 5);
  assert.deepEqual(sends(), [["t20", DONE]]);
});

test("a starred session's report whose session is gone for good is told as missed, not dropped in silence", async () => {
  const child = { ...API, startedFrom: PARENT_ID, star: true };
  const before = await startHerdr(COORD, PARENT, child);
  await report(before, "Done."); await settled();
  const view = await startHerdr(COORD, child);
  await tick([view], 5000, 5);
  assert.deepEqual([view.reportsWaiting.length, H.shared[REPORTS_MISSED].map((item) => item.text), sends()], [0, [DONE], []]);
});

const savingWindow = async () => { const view = await openWindow(); delete view.editOwnerAsks; await view.loadOwnerAsks(); return view; };
const coordinator = (view, kind, args) => view.agentAnswer({ kind, terminal: "t3", cwd: "/w", args }, cx);
const answerYes = (view) => pressVerdict(view, cx, { action: "answer", id: "q1", text: "Yes" });
const ANSWER = ["t3", "[Owner's answer to q1] Merge?\nYes"];
async function twoWindowsWithAQuestion() {
  await startHerdr(COORD, API);
  const windows = [await savingWindow(), await savingWindow()];
  assert.equal((await coordinator(windows[0], "question", { action: "put", text: "Merge?", why: "Ready.", options: ["Yes"] })).ok, true);
  return windows;
}

test("the owner's answer over a draft goes once, though a second window opens while it waits", async () => {
  const [one] = await twoWindowsWithAQuestion();
  answerYes(one); await settled();
  const late = await savingWindow();
  await tick([one, late], 5000, 3);
  box = "";
  await tick([one, late], 5000, 15);
  assert.deepEqual(sends(), [ANSWER]);
});

test("the owner's answer given in a window that does not send is sent by the one that does, or by itself once that one is gone", async () => {
  for (const isClosed of [false, true]) {
    const [one, two] = await twoWindowsWithAQuestion();
    box = DRAFT;
    await report(one, "Done."); await settled();
    answerYes(two); await settled();
    const left = isClosed ? [two] : [one, two];
    await tick(left, 5000, 3);
    box = "";
    await tick(left, 5000, 15);
    assert.deepEqual(sends().filter(([, text]) => text.includes("Merge?")).length, 1, `closed: ${isClosed}`);
    assert.ok(sends().some(([, text]) => text.includes(DONE)));
    rmSync(join(app, "data"), { recursive: true, force: true });
  }
});

test("a disk that takes no more notes holds a report on it ten minutes at most; a report it never had goes at once", async () => {
  const one = await startHerdr(COORD, API);
  await report(one, "Done."); await settled();
  isNoteRefused = true; box = "";
  await tick([one], 15000, 6);
  assert.deepEqual(sends(), []);
  await tick([one], 60000, 12);
  assert.deepEqual(sends(), [["t3", DONE]]);
  await report(one, "New."); await tick([one], 5000, 3);
  assert.deepEqual(sends().slice(1), [["t3", "[backend / API] New."]]);
});

test("the owner's answer that cannot be noted as going waits for the disk, ten minutes at most", async () => {
  const [two] = await twoWindowsWithAQuestion();
  isNoteRefused = true; box = ""; answerYes(two); await settled();
  await tick([two], 15000, 6);
  assert.deepEqual(sends(), []);
  await tick([two], 60000, 12);
  assert.deepEqual(sends(), [ANSWER]);
});

function slowReading(whenRead) {
  const normal = H.exec;
  let isFirst = true;
  H.exec = async (command, args) => {
    if (command === "chmod" && args.includes(file) && isFirst) { isFirst = false; await whenRead(); }
    return normal(command, args);
  };
}

test("after a reload a report goes once beside the owner's answer, whether the file is read before the sending, after it or never", async () => {
  const READINGS = { "before the sending": async () => {}, "after it": () => until(() => sends().length > 0), "never the first time": () => new Promise(() => {}) };
  for (const [name, whenRead] of Object.entries(READINGS)) {
    rmSync(join(app, "data"), { recursive: true, force: true });
    box = DRAFT;
    const [one] = await twoWindowsWithAQuestion();
    await report(one, "Done.");
    answerYes(one);
    await tickUntil(one, () => existsSync(file) && onDisk().length === 1);
    box = "";
    slowReading(whenRead);
    const view = await savingWindow();
    await tickUntil(view, () => sends().length > 0);
    await tickUntil(view, () => view.areReportsRead);
    await tick([view], 5000, 12);
    const texts = sends().flatMap(([, text]) => text.split("\n\n"));
    assert.deepEqual(texts.sort(), [DONE, ANSWER[1]].sort(), name);
    assert.deepEqual(onDisk(), [], name);
  }
});

test("the owner's answer is on disk while it is typed", async () => {
  const [one] = await twoWindowsWithAQuestion();
  box = "";
  H.hcResult = (args) => (args[0] === "send" ? new Promise(() => {}) : host(args));
  answerYes(one);
  await until(() => sends().length);
  const [kept] = JSON.parse(readFileSync(file, "utf8")).reports;
  assert.deepEqual([kept.ask.id, kept.out.typed, Number.isFinite(kept.at)], ["q1", ANSWER[1], true]);
});

test("Herdr closed right after the press: the answer is either delivered after the start or the question is open again, never taken for answered", async () => {
  const CUTS = {
    "before the press was taken": { press: pressInChat, until: () => true, sent: 0 },
    "after the answer was saved, before it was typed": { press: async (press) => { box = DRAFT; pressInChat(press); windows[0].verdictsTick(cx); }, until: () => savedAnswer() === "Yes", sent: 1 },
  };
  let windows;
  const savedAnswer = () => openAsks(JSON.parse(readFileSync(join(app, "data/patchbay/owner-asks.json"), "utf8")), "fw")[0]?.answer?.text;
  for (const [name, cut] of Object.entries(CUTS)) {
    rmSync(join(app, "data"), { recursive: true, force: true });
    windows = await twoWindowsWithAQuestion();
    await cut.press({ action: "answer", id: "q1", text: "Yes" });
    await until(cut.until);
    const left = H.shared[OWNER_VERDICTS];
    mock.timers.setTime(Date.now() + MINUTE);
    await startHerdr(COORD, API);
    H.shared[OWNER_VERDICTS] = left;
    box = "";
    const view = await savingWindow();
    view.verdictsTick(cx);
    await tick([view], 5000, 15);
    assert.equal(sends().length, cut.sent, name);
    assert.deepEqual(openAsks(view.ownerAsks, "fw").map((ask) => ask.answer), cut.sent ? [] : [undefined], name);
  }
});

test("an answer whose typing a restart cut goes back to the list when nobody is there to take it", async () => {
  const [one] = await twoWindowsWithAQuestion();
  box = "";
  H.hcResult = (args) => (args[0] === "send" ? new Promise(() => {}) : host(args));
  answerYes(one);
  await until(() => sends().length);
  await startHerdr(API);
  const view = await savingWindow();
  await tick([view], MINUTE, 14);
  assert.ok(openAsks(view.ownerAsks, "fw")[0].answer.failed);
});
