import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { boardCards } from "../lib/parked.js";
import { FIRST } from "../lib/first-message.js";
import { RAISE_EVERY_MS, effectiveLevel, waitingIn } from "../lib/start-queue.js";
const { PENDING, QUEUE_RUNNER, SESSIONS_BOARD, SESSION_ACTS, START_QUEUE } = await import("../roles/shared.js");
const { sentAgain } = await import("../lib/coordinator-texts.js");
const { writeAnswer } = await import("../io.js");
const { postQueueAct } = await import("../roles/start-queue.js");
const { letLeaseGo } = await import("../roles/queue-lease.js");
const { default: Patchbay } = await import("../main.js");

const HOUR = 3600000;
const CFG = parseConfig(JSON.stringify({ version: 1, defaultAgent: "claude", language: "en", worlds: [{ id: "fw", name: "Eastley", projects: [
  { id: "api", name: "API", folder: "/w/api" }, { id: "site", name: "Site", folder: "/w/site", type: "code-product" }] }] }), "/h");
const config = (starts = {}) => ({ ...CFG, sessionStarts: { ...CFG.sessionStarts, limit: 1, ...starts } });
const COORD = { id: "c1", name: "Coordinator", worldId: "fw", coordinates: "fw", projectId: null, address: "t3", state: "idle", lastAt: 1 };
const BUSY = { id: "b1", name: "Busy", worldId: "fw", projectId: "api", address: "t9", tab: "tb9", state: "working", startedBy: "fw", startedFrom: "c1" };
const ASLEEP = { id: "z1", name: "Sleeper", worldId: "fw", projectId: "api", address: null, dir: "/w/api", state: "idle", startedBy: "fw", startedFrom: "c1", asleep: { at: 1 } };
const NEVER = () => new Promise(() => {});
const SETTLE_TURNS = 5000, CUT_TURNS = 15;
const turn = () => new Promise((done) => { setTimeout(done, 1); });
async function settle() {
  let left = SETTLE_TURNS;
  do {
    await turn();
    left = isCut ? Math.min(left, CUT_TURNS) - 1 : left - 1;
  } while (jobs.size > 0 && left > 0);
}
let home, v, clock, live, asleep, branches, trees, cut, asked, tabs, jobs, isCut;
const cx = { spawn(f) { const mine = jobs, job = Promise.resolve().then(() => f(cx)); mine.add(job); job.finally(() => mine.delete(job)); }, async sleep() {}, timer: { every() {} } };
const answers = () => H.execs.filter(([cmd, args]) => cmd === "mv" && args[1].includes("agent-answers")).map(([, args]) => JSON.parse(readFileSync(args[1], "utf8")));
const lastAnswer = () => answers().at(-1);
const onDisk = () => JSON.parse(readFileSync(join(home, "data", "patchbay", "start-queue.json"), "utf8"));
const board = () => { H.shared[SESSIONS_BOARD] = { boot: clock, cards: boardCards({ records: {} }, live, config(), undefined, asleep) }; };
const news = () => H.hcs.filter((args) => args[0] === "send").map((args) => args[4]);
const names = () => waitingIn(v.queue, "fw", clock).map((item) => item.name);

function host(command, args) {
  if (command === "mv") { renameSync(args[0], args[1]); return { code: 0, stdout: "", stderr: "" }; }
  if (command === "chmod") { for (const path of args.slice(1)) if (existsSync(path)) chmodSync(path, Number.parseInt(args[0], 8)); return { code: 0, stdout: "", stderr: "" }; }
  if (command === "test") return { code: args[1] === "/w/api" || trees.has(args[1]) ? 0 : 1, stdout: "", stderr: "" };
  if (command !== "git") return { code: 1, stdout: "", stderr: "" };
  if (args.includes("worktree")) {
    const isNew = args.includes("-b"), branch = isNew ? args[args.indexOf("-b") + 1] : args.at(-1), path = args.at(-2);
    if (isNew ? branches.has(branch) : trees.has(path)) return { code: 128, stdout: "", stderr: "is there already" };
    branches.add(branch); trees.set(path, branch);
    return { code: 0, stdout: "", stderr: "" };
  }
  if (args.includes("branch")) return { code: 0, stdout: [...branches].join("\n"), stderr: "" };
  if (args.includes("symbolic-ref")) return { code: 0, stdout: trees.get(args[1]) ?? "main", stderr: "" };
  return { code: 0, stdout: "", stderr: "" };
}

function exec(command, args) {
  const isCounted = command === "mv" ? args[1].includes("start-queue") : args.includes("worktree");
  if (!isCounted || !cut) return host(command, args);
  cut.left -= 1;
  if (cut.left > 0) return host(command, args);
  isCut = true;
  if (cut.left < 0) return NEVER();
  if (cut.after) host(command, args);
  return NEVER();
}

function openView() {
  jobs = new Set(); isCut = false;
  v = Object.assign(Object.create(Patchbay.prototype), { config: config(), keysStart: clock });
  v.initAgentAsks({ spawn() {}, timer: { every() {} } });
  v.publishOwnerAsks = () => {};
  v.ownerAsks = { version: 1, worlds: {} };
  return v.loadQueue();
}

beforeEach(async (c) => {
  clock = 1_800_000_000_000;
  c.mock.timers.enable({ apis: ["Date"], now: clock });
  home = mkdtempSync(join(tmpdir(), "pb-queue-"));
  c.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, "data", "patchbay", "agent-answers"), { recursive: true });
  branches = new Set(["main"]); trees = new Map(); cut = null; asked = 0; tabs = 0; live = [COORD, BUSY]; asleep = [];
  resetHost({ appHome: home, home: "/h", programs: [{ key: "claude", run: ["claude"], installed: true }], hcResult: { code: 0, stdout: "{}", stderr: "" },
    terminals: ["t3", "t9"].map((address) => ({ address, state: "live" })), agents: [{ address: "t3", status: "idle" }],
    spaces: [{ id: "sp1", name: "api", tabs: [{ id: "tb9", name: "Busy", named: true }] }] });
  H.exec = async (command, args) => exec(command, args);
  H.onRun = (command, args) => {
    const id = `new${tabs += 1}`, name = args.tab ?? args.name;
    H.spaces[0].tabs.push({ id, name, named: true });
    H.terminals.push({ address: `a-${id}`, state: "live", labels: { "herdr.tab": id, "herdr.space": "sp1" } });
  };
  board();
  await openView();
  v.queueStart -= 15000;
});

const pass = (c, ms) => { clock += ms; c.mock.timers.setTime(clock); board(); };
async function tick(c, ms = 5000) { pass(c, ms); v.reportsTick(cx); await settle(); }
async function start(args, over = {}) {
  const name = `${clock}-1-${String(asked += 1).padStart(8, "0")}`;
  cx.spawn(async () => {
    const answer = await v.startAnswer({ terminal: "t3", cwd: "/x", until: clock + 90000, args: { project: "api", brief: `Brief of ${args.name}`, ...args }, ...over }, cx, name);
    if (typeof answer === "object") await writeAnswer(name, answer);
  });
  await settle();
}
const freeThePlace = () => { live = [COORD, { ...BUSY, state: "idle" }]; board(); };

test("the order: importance first, then who asked earlier; an unknown level is refused", async (c) => {
  for (const [name, priority] of [["Usual", null], ["Low", "low"], ["High", "high"], ["Usual 2", "medium"], ["Top", "highest"]]) { await start({ name, priority }); pass(c, 1000); }
  assert.deepEqual(names(), ["Top", "High", "Usual", "Usual 2", "Low"]);
  assert.match(lastAnswer().text, /^"Top" is 1st in the queue, importance highest/);
  await start({ name: "Odd", priority: "urgent" });
  assert.equal(names().length, 5);
  assert.deepEqual(H.runs, []);
});

test("every two hours of waiting lift one level, never above High, and the owner's mark stays", async (c) => {
  await start({ name: "Lowest", priority: "lowest" });
  const { at } = v.queue.items[0], level = (hours) => effectiveLevel({ priority: "lowest", at }, at + hours * HOUR);
  assert.equal(RAISE_EVERY_MS, 2 * HOUR);
  assert.deepEqual([0, 1.9, 2, 4, 6, 60].map(level), ["lowest", "lowest", "low", "medium", "high", "high"]);
  assert.equal(effectiveLevel({ priority: "highest", at }, at + 9 * HOUR), "highest");
  pass(c, 7 * HOUR);
  await start({ name: "High", priority: "high" });
  await start({ name: "Top", priority: "highest" });
  assert.deepEqual(names(), ["Top", "Lowest", "High"]);
  await tick(c);
  const row = H.shared[START_QUEUE].worlds.fw.rows.find((x) => x.name === "Lowest");
  assert.deepEqual([row.priority, row.raised], ["lowest", "high"]);
});

test("a free place starts the first in line, tells the one who asked, and the rest go on waiting", async (c) => {
  await start({ name: "Second" });
  await start({ name: "First", priority: "high" });
  await tick(c);
  assert.deepEqual(H.runs, []);
  freeThePlace();
  await tick(c); await tick(c);
  assert.deepEqual(H.runs.map(([, args]) => args.name), ["First"]);
  assert.equal(H.shared[PENDING][0].priority, "high");
  assert.equal(news().length, 1);
  assert.match(news()[0], /^\[Patchbay\] "First" left the queue and is started at a-new1/);
  assert.deepEqual(names(), ["Second"]);
});

test("a repeated command starts nothing twice: in the queue, while it starts and when it is there already", async (c) => {
  await start({ name: "One" });
  await start({ name: "One" });
  assert.match(lastAnswer().text, /^"One" is already 1st in the queue/);
  await start({ name: "One", priority: "highest" });
  assert.match(lastAnswer().text, /its importance is now highest/);
  await start({ name: "Other", task: "AB-7" });
  await start({ name: "Third", task: "AB-7" });
  assert.match(lastAnswer().error, /Task AB-7 is already asked for as "Other"/);
  assert.equal(v.queue.items.length, 2);
  freeThePlace(); await tick(c);
  await start({ name: "One" });
  assert.match(lastAnswer().text, /is being started already/);
  live = [...live, { ...BUSY, id: "n1", name: "One", tab: "new1", address: "a-new1" }]; H.shared[FIRST] = [];
  await tick(c); await tick(c); await tick(c);
  await start({ name: "One" });
  assert.match(lastAnswer().error, /is there already at a-new1/);
  assert.equal(H.runs.length, 1);
});

test("the conditions are looked at again at the start: a failure keeps the row with its reason, and asking again under the same name replaces it", async (c) => {
  await start({ name: "Blocked", task: "AB-9" });
  live = [COORD, { ...BUSY, state: "idle" }, { ...BUSY, id: "p1", name: "Held", address: "t10", state: "idle", task: "AB-9", parked: { at: 5, reason: "Later" } }];
  await tick(c); await tick(c);
  assert.deepEqual(H.runs, []);
  assert.equal(v.queue.items[0].phase, "failed");
  assert.equal(H.shared[START_QUEUE].worlds.fw.rows[0].failed.key, "queue.failed.blocked");
  assert.match(news()[0], /"Blocked" could not be started: The owner blocked the session "Held"/);
  await tick(c); await tick(c);
  assert.deepEqual([H.runs.length, news().length], [0, 1]);
  live = live.slice(0, 2); board();
  await start({ name: "Blocked", task: "AB-9" });
  await tick(c);
  assert.deepEqual([H.runs.length, onDisk().items.filter((x) => x.phase === "failed").length], [1, 0]);
});

test("start now goes over the limit; take out gives the whole brief back to the one who asked; the importance moves the row", async (c) => {
  await start({ name: "Now" }); await start({ name: "Out", brief: "Line one.\nLine two." }); await start({ name: "Up" });
  const id = (name) => v.queue.items.find((item) => item.name === name).id;
  postQueueAct("priority", id("Up"), { level: "highest" }); await tick(c);
  assert.deepEqual(names(), ["Up", "Now", "Out"]);
  postQueueAct("now", id("Now")); postQueueAct("remove", id("Out"));
  await tick(c); await tick(c);
  assert.deepEqual(H.runs.map(([, args]) => args.name), ["Now"]);
  assert.ok(news().some((text) => /took "Out" out of the queue/.test(text) && text.includes("Line one.\nLine two.")));
  assert.deepEqual(names(), ["Up"]);
  await tick(c);
  assert.equal(onDisk().items.some((item) => item.name === "Out"), false);
});

test("a task taken out while nobody is there to get it waits for the coordinator", async (c) => {
  await start({ name: "Out" });
  postQueueAct("remove", v.queue.items[0].id);
  live = [BUSY];
  for (let i = 0; i < 150; i += 1) { pass(c, 10000); v.reportsTick(cx); }
  await settle(); assert.deepEqual(news(), []);
  await openView();
  live = [COORD, BUSY];
  await tick(c); await tick(c);
  assert.equal(news().length, 1);
  assert.match(news()[0], /Brief of Out/);
});

test("patchbay-wake waits in the same line and wakes once; the owner's answer goes before them all", async (c) => {
  asleep = [ASLEEP]; board();
  await start({ name: "New", priority: "highest" });
  v.wakeAnswer({ terminal: "t3", cwd: "/x", args: { session: "Sleeper", text: "Go on." } }, cx, `${clock}-1-0000abcd`); await settle();
  assert.match(lastAnswer().text, /^"Sleeper" is 2nd in the queue/);
  v.reportsWaiting.push({ worldId: "fw", to: { id: "z1", name: "Sleeper" }, ask: { id: "q1", at: clock }, text: "yes", until: clock + 30000 });
  v.queueAnswers = () => {};
  await tick(c);
  assert.deepEqual(H.shared[START_QUEUE].worlds.fw.rows.map((row) => [row.kind, row.name]), [["answer", "Sleeper"], ["start", "New"], ["wake", "Sleeper"]]);
  freeThePlace(); await tick(c); await tick(c);
  assert.deepEqual([H.runs.length, H.shared[SESSION_ACTS].map((act) => act.id)], [0, ["z1"]]);
});

test("with starting switched off the line stands still, and start now still works", async (c) => {
  await start({ name: "Held" });
  v.config = config({ on: false }); freeThePlace();
  await tick(c); await tick(c);
  assert.equal(H.runs.length, 0);
  postQueueAct("now", v.queue.items[0].id); await tick(c);
  assert.equal(H.runs.length, 1);
});

test("a queue that is on the disk but cannot be read starts nothing", async () => {
  writeFileSync(join(home, "data", "patchbay", "start-queue.json"), "{broken");
  await openView();
  assert.deepEqual(v.queue.items, []);
  assert.equal(existsSync(join(home, "data", "patchbay", "start-queue.json.bad")), true);
});

const briefs = () => (H.shared[FIRST] ?? []).filter((entry) => entry.text.startsWith("Brief of Cut"));
for (const project of ["api", "site"]) {
  for (const isLost of [false, true]) {
    test(`the window restarted at any moment of a start opens it once and keeps the brief (${project}${isLost ? ", shared memory lost" : ""})`, async (c) => {
      const cuts = [1, 2, 3, 4, 5, 6, 7].flatMap((left) => [{ left, after: false }, { left, after: true }]);
      for (const { left, after } of cuts) {
        const at = `cut ${left} ${after ? "after" : "before"}`, name = `Cut ${project} ${left} ${after}`;
        cut = null; H.runs.length = 0; H.shared[FIRST] = []; H.shared[PENDING] = []; live = [COORD, BUSY]; board();
        await start({ name, project });
        assert.equal(names().includes(name), true, at);
        freeThePlace(); cut = { left, after };
        await tick(c); await tick(c, 1000);
        cut = null;
        if (isLost) { H.shared[FIRST] = []; H.shared[PENDING] = []; }
        await openView();
        for (let i = 0; i < 9; i += 1) await tick(c);
        assert.deepEqual([H.runs.length, briefs().length, H.shared[PENDING].filter((entry) => entry.name === name).length], [1, 1, 1], at);
        assert.equal(names().includes(name), false, at);
        v.queue = { version: 1, items: [] }; await v.editQueue((doc) => ({ ...doc }));
      }
    });
  }
}

test("a command that still waits after the restart gets its answer, and no message besides", async (c) => {
  freeThePlace(); cut = { left: 6, after: false };
  await start({ name: "Asked" }); pass(c, 1000);
  assert.deepEqual([onDisk().items[0].phase, answers().length], ["opening", 0]);
  cut = null;
  await openView();
  for (let i = 0; i < 6; i += 1) await tick(c);
  assert.match(lastAnswer().text, /"Asked" .*is started at/);
  assert.deepEqual([H.runs.length, news()], [1, []]);
});

test("a session whose tab came back without its name after the restart is known by its terminal and is not opened again", async (c) => {
  await start({ name: "Nameless" }); freeThePlace(); cut = { left: 5, after: false };
  H.onRun = (command, args) => {
    if (command === "tab.rename") { Object.assign(H.spaces[0].tabs.find((tab) => tab.id === args.id), { name: args.name, named: true }); return; }
    H.spaces[0].tabs.push({ id: "bare", name: "1", named: false });
    H.terminals.push({ address: "t20", state: "live", created_ms: clock, cwd: args.folder, argv: ["zsh", "-lic", ...args.argv], labels: { "herdr.tab": "bare", "herdr.space": "sp1" } });
  };
  await tick(c); await tick(c, 1000);
  assert.equal(onDisk().items[0].phase, "opening");
  cut = null; H.shared[FIRST] = []; H.shared[PENDING] = [];
  await openView();
  for (let i = 0; i < 9; i += 1) await tick(c);
  assert.deepEqual(H.runs.map(([command]) => command), ["tab.new", "tab.rename"]);
  assert.deepEqual([H.shared[PENDING].map((entry) => [entry.name, entry.tab]), H.shared[FIRST].map((entry) => entry.tab)], [[["Nameless", "bare"]], ["bare"]]);
});

test("a session closed right after it opened gives its place to the next one at once", async (c) => {
  freeThePlace();
  await start({ name: "Short" }); await start({ name: "Next" });
  assert.deepEqual([H.runs.length, names()], [1, ["Next"]]);
  H.spaces[0].tabs.pop(); H.shared[FIRST] = [];
  await tick(c); await tick(c);
  assert.deepEqual(H.runs.map(([, args]) => args.name), ["Short", "Next"]);
});

test("news that had to be sent again is told, not kept for ever", async (c) => {
  await start({ name: "Out" });
  postQueueAct("remove", v.queue.items[0].id);
  await tick(c, 100);
  const [entry] = v.reportsWaiting.filter((x) => x.queued);
  await v.queueTold({ ...entry, text: sentAgain(entry.text) });
  assert.equal(v.queue.items.some((item) => item.news), false);
});

test("what cannot start at all is refused at once and does not stay in the line", async () => {
  await start({ name: "\u0414\u043e\u043c", project: "site" });
  assert.match(lastAnswer().error, /Latin letters/);
  live = [COORD, BUSY, { ...BUSY, id: "p1", name: "Held", address: "t8", task: "AB-9", parked: { at: 1, reason: "Wait" } }]; board();
  await start({ name: "Same task", task: "AB-9" });
  assert.match(lastAnswer().error, /blocked/i);
  assert.deepEqual(names(), []);
});

const QUEUE_FILE = () => join(home, "data", "patchbay", "start-queue.json");
const askFile = (name) => join(home, "data", "patchbay", "agent-asks", `${name}.json`);
function putAsk(args) {
  const name = `${clock}-1-${String(asked += 1).padStart(8, "0")}`;
  mkdirSync(join(home, "data", "patchbay", "agent-asks"), { recursive: true });
  writeFileSync(askFile(name), JSON.stringify({ kind: "start", terminal: "t3", cwd: "/x", at: clock, until: clock + 90000, args: { project: "api", brief: `Brief of ${args.name}`, ...args } }));
  return name;
}

test("two windows: the one that holds the queue answers, and when it is closed the other goes on by itself", async (c) => {
  await start({ name: "First" });
  const old = v;
  await openView();
  const fresh = v;
  await start({ name: "Second" });
  assert.match(lastAnswer().text, /^"Second" is 2nd in the queue/);
  const name = putAsk({ name: "Third" });
  await old.answerAgentAsks(cx); await settle();
  assert.equal(existsSync(askFile(name)), true, "left for the window that holds the queue");
  await fresh.answerAgentAsks(cx); await settle();
  assert.match(lastAnswer().text, /^"Third" is 3rd in the queue/);
  v = old; freeThePlace();
  for (let i = 0; i < 30; i += 1) await tick(c);
  assert.deepEqual(H.runs.map(([, args]) => args.name), ["First"]);
  await start({ name: "Fourth" });
  assert.match(lastAnswer().text, /in the queue/);
});

test("an idle window does not keep the queue from the other one", async (c) => {
  await start({ name: "Out" });
  const old = v;
  postQueueAct("remove", v.queue.items[0].id);
  for (let i = 0; i < 6; i += 1) await tick(c);
  assert.deepEqual(old.queue.items, []);
  await openView();
  const fresh = v;
  await start({ name: "New" });
  assert.match(lastAnswer().text, /1st in the queue/);
  assert.notEqual(fresh, old);
  v = old; for (let i = 0; i < 8; i += 1) await tick(c);
  await start({ name: "Later" });
  assert.match(lastAnswer().text, /2nd in the queue/, "the closed window left its row on the disk");
});

test("the same name with another task, or from another session, is refused and changes nothing", async () => {
  await start({ name: "One" });
  await start({ name: "One", brief: "Something else.", priority: "highest" });
  assert.match(lastAnswer().error, /"One" .*another task.*another name/);
  live = [COORD, BUSY, { ...BUSY, id: "b2", name: "Other", address: "t9", state: "working" }]; board();
  await start({ name: "One", priority: "highest" }, { terminal: "t9" });
  assert.match(lastAnswer().error, /another session/);
  assert.deepEqual(v.queue.items.map((item) => [item.name, item.priority, item.args.brief]), [["One", "medium", "Brief of One"]]);
});

test("the coordinator after /clear is the same one: its repeat is a repeat and the news reach it", async (c) => {
  await start({ name: "One" });
  live = [{ ...COORD, id: "c2" }, BUSY]; board();
  await start({ name: "One", priority: "high" });
  assert.match(lastAnswer().text, /already 1st in the queue; its importance is now high/);
  postQueueAct("remove", v.queue.items[0].id); await tick(c); await tick(c);
  assert.equal(news().length, 1);
});

test("an ordinary session after /clear still gets its news", async (c) => {
  live = [COORD, BUSY]; board();
  await start({ name: "Child" }, { terminal: "t9" });
  assert.equal(v.queue.items[0].parent.id, "b1");
  live = [COORD, { ...BUSY, id: "b7", state: "idle" }]; H.agents.push({ address: "t9", status: "idle" }); board();
  postQueueAct("remove", v.queue.items[0].id); await tick(c); await tick(c);
  assert.deepEqual(H.hcs.filter((args) => args[0] === "send").map((args) => args[1]), ["t9"]);
});

test("a file that cannot be written does not send the same news again and again", async (c) => {
  await start({ name: "Out" });
  postQueueAct("remove", v.queue.items[0].id); await tick(c);
  const { exec: works } = H;
  H.exec = async (command, args) => (command === "mv" && args[1].includes("start-queue") ? { code: 1, stdout: "", stderr: "full" } : works(command, args));
  for (let i = 0; i < 12; i += 1) await tick(c, 10000);
  assert.equal(news().length, 1);
  H.exec = works;
  for (let i = 0; i < 4; i += 1) await tick(c, 10000);
  assert.deepEqual([news().length, onDisk().items], [1, []]);
});

async function openedAndHeld(c) {
  freeThePlace(); await start({ name: "Signs in" });
  H.shared[FIRST] = H.shared[FIRST].map((entry) => ({ ...entry, heldAt: clock }));
  for (let i = 0; i < 40; i += 1) await tick(c, 5000);
}

test("an agent that asks to sign in keeps its brief in the queue, and the one who asked is told once", async (c) => {
  await openedAndHeld(c);
  assert.deepEqual([v.queue.items[0].phase, news().length], ["opened", 1]);
  assert.match(news()[0], /"Signs in" is open at a-new1 but has not taken its brief yet.*trust or a sign-in/);
  H.shared[FIRST] = [];
  for (let i = 0; i < 4; i += 1) await tick(c);
  assert.deepEqual([v.queue.items, H.runs.length, news().length], [[], 1, 1]);
});

test("six sessions waiting for a sign-in do not stop the line", async (c) => {
  await openedAndHeld(c);
  const [held] = v.queue.items;
  v.queue = { version: 1, items: Array.from({ length: 6 }, (_, i) => ({ ...held, id: `h${i}`, name: `Held ${i}` })) };
  H.shared[FIRST] = [{ ...H.shared[FIRST][0] }];
  await start({ name: "Next" }); await tick(c);
  assert.equal(H.runs.at(-1)[1].name, "Next");
});

test("closed before it took its brief: the task stays in the queue with the reason, and start now begins it anew", async (c) => {
  await openedAndHeld(c);
  H.spaces[0].tabs.pop(); H.shared[FIRST] = H.shared[FIRST].map((entry) => ({ ...entry, lost: "closed" }));
  for (let i = 0; i < 3; i += 1) await tick(c);
  assert.equal(H.shared[START_QUEUE].worlds.fw.rows[0].failed.key, "queue.failed.closed");
  assert.match(news().at(-1), /closed before it took its brief/);
  assert.deepEqual(H.shared[FIRST], []);
  postQueueAct("now", v.queue.items[0].id); await tick(c); await tick(c);
  assert.equal(H.runs.length, 2);
});

test("Herdr closed before the brief was taken and the tab is gone after it: the task is not lost", async (c) => {
  await openedAndHeld(c);
  H.spaces[0].tabs.pop(); H.shared[FIRST] = []; H.shared[PENDING] = [];
  await openView();
  for (let i = 0; i < 9; i += 1) await tick(c);
  assert.deepEqual(v.queue.items.map((item) => [item.name, item.phase, item.args.brief]), [["Signs in", "failed", "Brief of Signs in"]]);
  assert.equal(H.runs.length, 1);
});

test("a tab that is only not listed yet after a restart does not count as closed", async (c) => {
  await openedAndHeld(c);
  H.shared[FIRST] = H.shared[FIRST].map((entry) => ({ ...entry, lost: "closed" }));
  await openView();
  for (let i = 0; i < 9; i += 1) await tick(c);
  assert.deepEqual([v.queue.items[0].phase, H.shared[FIRST][0].lost], ["opened", undefined]);
});

test("nobody can say whether the brief arrived: the one who asked is told to look, and nothing is started again", async (c) => {
  freeThePlace(); await start({ name: "Unsure" });
  H.shared[FIRST] = H.shared[FIRST].map((entry) => ({ ...entry, lost: "unsure" }));
  for (let i = 0; i < 5; i += 1) await tick(c);
  assert.match(news()[0], /could not confirm that "Unsure" at a-new1 got its brief/);
  assert.deepEqual([H.runs.length, v.queue.items], [1, []]);
});

test("the queue's files are for the owner only, also those written before", async () => {
  const folder = join(home, "data", "patchbay");
  for (const file of ["start-queue.json", "start-queue.json.tmp", "start-queue.json.bad"]) writeFileSync(join(folder, file), file.endsWith("json") ? '{"version":1,"items":[]}' : "x", { mode: 0o644 });
  chmodSync(folder, 0o755);
  await openView();
  await start({ name: "Private" });
  const modeOf = (path) => (statSync(path).mode & 0o777).toString(8);
  assert.equal(modeOf(folder), "700");
  for (const file of readdirSync(folder).filter((name) => name.startsWith("start-queue"))) assert.equal(modeOf(join(folder, file)), "600", file);
});

test("a spoiled record or file loses nothing silently: the rest goes on, the owner is told where the copy is", async (c) => {
  await start({ name: "Good" });
  const doc = onDisk();
  writeFileSync(QUEUE_FILE(), JSON.stringify({ ...doc, items: [{ ...doc.items[0], id: "bad", parent: {}, args: { brief: 7 } }, ...doc.items] }));
  await openView(); freeThePlace();
  for (let i = 0; i < 4; i += 1) await tick(c);
  assert.deepEqual([H.runs.length, H.notified.length], [1, 1]);
  assert.match(H.notified[0].body, /start-queue\.json\.bad/);
  assert.match(readFileSync(`${QUEUE_FILE()}.bad`, "utf8"), /"bad"/);
  writeFileSync(QUEUE_FILE(), "{broken");
  await openView();
  assert.equal(H.notified.length, 2);
});

test("the records of a world that was removed go after a while, and not when no world is known", async (c) => {
  await start({ name: "Orphan" });
  v.config = { ...config(), worlds: [] };
  for (let i = 0; i < 5; i += 1) await tick(c, 300000);
  assert.equal(v.queue.items.length, 1);
  v.config = { ...config(), worlds: [{ ...CFG.worlds[0], id: "other" }] };
  await tick(c, 300000); assert.equal(v.queue.items.length, 1);
  for (let i = 0; i < 4; i += 1) await tick(c, 300000);
  assert.deepEqual(v.queue.items, []);
});

test("many starts at once: the answer says that others are starting, not that there is no place", async () => {
  v.config = config({ limit: 20 }); freeThePlace();
  for (let i = 1; i <= 7; i += 1) await start({ name: `N${i}` });
  assert.match(lastAnswer().text, /"N7" is 1st in the queue.*6 others are just being started/);
  assert.doesNotMatch(lastAnswer().text, /no free place/);
});

test("the one who asked takes its own waiting task back with a command; another's only the coordinator does", async (c) => {
  await start({ name: "Mine" });
  await start({ name: "Mine", cancel: true }, { terminal: "t9" });
  assert.match(lastAnswer().error, /asked for by another session/);
  await start({ name: "Mine", brief: undefined, cancel: true });
  assert.match(lastAnswer().text, /"Mine" is out of the queue and was not started/);
  await start({ name: "Mine", cancel: true });
  assert.match(lastAnswer().error, /No "Mine" waits in the queue/);
  await start({ name: "Child" }, { terminal: "t9" });
  await start({ name: "Child", cancel: true });
  H.agents.push({ address: "t9", status: "idle" }); live = [COORD, { ...BUSY, state: "idle" }];
  await tick(c); await tick(c);
  assert.match(news()[0], /The coordinator took "Child" out of the queue/);
  assert.equal(H.runs.length, 0);
});

test("after a restart nothing starts until the sessions are listed, so the limit holds; only start now does not wait", async (c) => {
  await start({ name: "First" }); await start({ name: "Forced" });
  live = [COORD]; board();
  await openView();
  await tick(c); await tick(c);
  assert.deepEqual(H.runs, [], "the working session is not listed yet");
  await start({ name: "Asked early" });
  assert.match(lastAnswer().text, /"Asked early" is 3rd in the queue.*has just started and first looks which sessions are at work/);
  postQueueAct("now", v.queue.items[1].id); await tick(c, 1000);
  assert.deepEqual(H.runs.map(([, args]) => args.name), ["Forced"]);
  live = [COORD, BUSY]; board();
  for (let i = 0; i < 4; i += 1) await tick(c);
  assert.equal(H.runs.length, 1, "the place turned out to be taken");
});

test("a window that lost the queue does not take the lease from the one that holds it", async () => {
  await start({ name: "First" });
  const old = v; await openView();
  const { token } = H.shared[QUEUE_RUNNER];
  old.queue = { version: 1, items: [] };
  await old.editQueue((doc) => ({ ...doc })); await old.takeQueueOver(); letLeaseGo(old);
  assert.deepEqual([H.shared[QUEUE_RUNNER].token, H.shared[QUEUE_RUNNER].busy], [token, true]);
});

test("an older sleeping session of the same name does not pass for the one that was cut off", async (c) => {
  asleep = [{ ...ASLEEP, id: "old", name: "Signs in" }]; board();
  await openedAndHeld(c);
  H.spaces[0].tabs.pop(); H.shared[FIRST] = []; H.shared[PENDING] = [];
  await openView();
  for (let i = 0; i < 9; i += 1) await tick(c);
  assert.deepEqual(v.queue.items.map((item) => [item.phase, item.args.brief]), [["failed", "Brief of Signs in"]]);
  assert.match(news().at(-1), /closed before it took its brief/);
});

test("an agent that never says its state gives the brief back after ten minutes, one at a sign-in keeps it", async (c) => {
  await openedAndHeld(c);
  H.agents.push({ address: "a-new1", status: "blocked" });
  for (let i = 0; i < 30; i += 1) await tick(c, 60000);
  assert.deepEqual([v.queue.items.length, news().length], [1, 1]);
  H.agents.pop();
  for (let i = 0; i < 14; i += 1) await tick(c, 60000);
  assert.deepEqual([v.queue.items, H.shared[FIRST], news().length, H.runs.length], [[], [], 2, 1]);
  assert.match(news()[1], /"Signs in" at a-new1 .*10 minutes[^]*patchbay-tell a-new1[^]*Brief of Signs in/);
});

test("patchbay-state is answered by any window at once, with the rows of the one that holds the queue", async (c) => {
  await start({ name: "First" });
  const old = v; await openView();
  await start({ name: "Second" }); await tick(c);
  const name = putAsk({}), ask = JSON.parse(readFileSync(askFile(name), "utf8"));
  writeFileSync(askFile(name), JSON.stringify({ ...ask, kind: "state", args: {} }));
  await old.answerAgentAsks(cx); await settle();
  assert.equal(existsSync(askFile(name)), false);
  assert.match(lastAnswer().text, /1\. "First"[^]*2\. "Second"/);
});

test("news for a busy coordinator go once, though a second window opened meanwhile", async (c) => {
  await start({ name: "Out" });
  H.agents[0].status = "working"; live = [{ ...COORD, state: "working" }, BUSY]; board();
  postQueueAct("remove", v.queue.items[0].id);
  for (let i = 0; i < 4; i += 1) await tick(c);
  const old = v; await openView();
  const fresh = v;
  H.agents[0].status = "idle"; live = [COORD, BUSY];
  for (let i = 0; i < 5; i += 1) { v = old; await tick(c); v = fresh; await tick(c); }
  assert.equal(news().length, 1);
});

test("another session that came to the terminal of the one who asked does not take its task back", async () => {
  live = [COORD, BUSY]; board();
  await start({ name: "Child" }, { terminal: "t9" });
  live = [COORD, { ...BUSY, id: "b5", name: "Newcomer" }]; asleep = [{ ...ASLEEP, id: "b1", name: "Busy" }]; board();
  await start({ name: "Child", cancel: true }, { terminal: "t9" });
  assert.match(lastAnswer().error, /asked for by another session/);
  assert.equal(names().length, 1);
});
