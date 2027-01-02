import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { diskAtRest } from "./disk-at-rest.mjs";
import { pressInChat, pressVerdict } from "./press-verdict.mjs";
import { emptyQueue } from "../lib/start-queue.js";
import { t } from "../lib/i18n.js";
import { parseConfig } from "../lib/config.js";
import { KEPT_QUIET_MS, LIFT_COORDINATOR_ERROR } from "../lib/block-asks.js";
import { ownerWrote } from "../lib/owner-words.js";
const { MENU_ACT, OWNER_ASKS, OWNER_VERDICTS, PARK_REQ, SESSIONS_BOARD, SESSION_ACTS } = await import("../roles/shared.js");
const { default: Patchbay } = await import("../main.js");

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "fw", name: "Eastley", projects: [{ id: "app", folder: "/w/app" }] }, { id: "sh", name: "Ashdown", projects: [] }] }), "/h");
const COORD = { id: "c1", name: "Coordinator", worldId: "fw", coordinates: "fw", address: "t3", closed: false };
const HELD = { id: "s1", name: "Event posters", worldId: "fw", projectId: "app", address: "t5", closed: false, parked: { at: 5, reason: "No poster yet" } };
const REPORTER = { id: "s2", name: "Reporter", worldId: "fw", projectId: "app", address: "t6", closed: false };
const NAMED = '"Event posters" (t5)', WHY = "The poster came";
const OK = { code: 0, stdout: "", stderr: "" };
let v, clock, file;
const board = (...cards) => { H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards }; };
const settled = () => diskAtRest(60);
const cx = { spawn(f) { Promise.resolve().then(() => f(cx)); }, sleep: () => diskAtRest(10), timer: { every() {} } };
const ask = (args, terminal = "t3") => v.unblockResult({ terminal, cwd: "/w/app", args: { session: "t5", ...args } }, cx);
const listed = () => H.shared[OWNER_ASKS]?.worlds?.fw ?? [];
const lifts = () => (H.shared[SESSION_ACTS] ?? []).filter((act) => act.kind === "unpark");
const told = () => H.hcs.filter((args) => args[0] === "send").map((args) => [args[1], args[4]]);
const press = async (action, id = "q1") => { pressVerdict(v, cx, { action, id }); await settled(); };
async function tick(c, ms = 0, times = 1) {
  for (let i = 0; i < times; i += 1) { c.mock.timers.setTime(clock += ms); v.reportsTick(cx); await settled(); }
}

async function openWindow(config = CFG) {
  const view = Object.assign(Object.create(Patchbay.prototype), { config, keysStart: Date.now() - 1000 });
  view.initAgentAsks({ spawn() {}, timer: { every() {} } });
  Object.assign(view, { queue: emptyQueue() });
  view.queueStart -= 15000;
  await view.loadOwnerAsks();
  return view;
}

beforeEach(async (c) => {
  clock = 1_800_000_000_000;
  c.mock.timers.enable({ apis: ["Date"], now: clock });
  const appHome = mkdtempSync(join(tmpdir(), "pb-lift-"));
  mkdirSync(join(appHome, "data/patchbay"), { recursive: true });
  file = join(appHome, "data/patchbay/owner-asks.json");
  resetHost({ appHome, hcResult: OK, terminals: ["t3", "t5", "t6"].map((address) => ({ address, state: "live" })), agents: ["t3", "t5", "t6"].map((address) => ({ address, status: "idle" })) });
  H.exec = async (cmd, args) => { if (cmd === "mv") renameSync(...args); return OK; };
  board(COORD, HELD, REPORTER);
  v = await openWindow();
});

test("the command lifts nothing: it puts a request with both reasons on the owner's list", async () => {
  assert.deepEqual(await ask({ why: WHY }), { ok: true, text: `The owner is asked to lift the block on ${NAMED}. It stays blocked until they press the button. Their answer comes to you as a message; do not wait for it.` });
  const [one] = listed();
  assert.deepEqual([one.text, one.why, one.options, one.session.id, one.lift], ["Lift the block on “Event posters”?", WHY, [], "s1", { parkedAt: 5, reason: "No poster yet", project: "app" }]);
  assert.deepEqual([H.shared[PARK_REQ], H.shared[SESSION_ACTS]], [undefined, undefined]);
});

test("a second request adds nothing, whatever its words", async () => {
  await ask({ why: WHY });
  assert.deepEqual(await ask({ why: "Another reason" }), { ok: true, text: `The owner is asked about ${NAMED} already; nothing was added.` });
  assert.equal(listed().length, 1);
});

test("without a reason nothing is asked, and an old habit of the command is told how to ask", async () => {
  assert.deepEqual(await ask({}), { ok: false, error: 'Say why the block should go now: patchbay-unblock t5 --why "<text>". The owner sees these words. Nothing was asked.' });
  assert.equal((await ask({ why: "x".repeat(1001) })).ok, false);
  assert.deepEqual(listed(), []);
});

test("only the coordinator of the session's world asks", async () => {
  for (const terminal of ["t5", "t6", null, "t99"]) assert.deepEqual(await ask({ why: WHY }, terminal), { ok: false, error: LIFT_COORDINATOR_ERROR });
  board({ ...COORD, worldId: "sh", coordinates: "sh" }, HELD);
  assert.deepEqual(await ask({ why: WHY }), { ok: false, error: 'No session "t5" in your world.' });
  assert.deepEqual(listed(), []);
});

test("a session that is not blocked, and one the owner leads, are not asked about", async () => {
  board(COORD, { ...HELD, parked: null });
  assert.deepEqual(await ask({ why: WHY }), { ok: false, error: '"Event posters" is not blocked.' });
  board(COORD, { ...HELD, star: true });
  assert.match((await ask({ why: WHY })).error, /The owner leads/);
  assert.deepEqual(listed(), []);
});

test("the owner's press lifts that very block, and the coordinator hears that it was as it asked", async (c) => {
  await ask({ why: WHY }); await tick(c);
  await press("lift");
  assert.deepEqual(lifts().map((act) => [act.id, act.upTo]), [["s1", 5]]);
  board(COORD, { ...HELD, parked: null }, REPORTER);
  await tick(c, 6000, 3);
  assert.deepEqual(listed(), []);
  assert.deepEqual(told(), [["t3", `[Patchbay] The owner lifted the block on ${NAMED}, as you asked.`]]);
});

test("«Keep it» leaves the block, tells the coordinator, and the same request is refused until something changes", async (c) => {
  await ask({ why: WHY }); await tick(c);
  await press("keep"); await tick(c, 1000, 2);
  assert.deepEqual([listed(), lifts()], [[], []]);
  assert.deepEqual(told(), [["t3", `[Patchbay] The owner keeps the block on ${NAMED}. Leave it alone.`]]);
  const refusal = /^The owner kept the block on "Event posters" \(t5\) (just now|\d+ (min|h|d) ago)\. Nothing was asked\./;
  assert.match((await ask({ why: "Something else now" })).error, refusal);
  c.mock.timers.setTime(clock += KEPT_QUIET_MS + 1);
  assert.match((await ask({ why: " the POSTER came." })).error, refusal);
  assert.equal((await ask({ why: "Something else now" })).ok, true);
});

test("the words of the request are in the shared memory only while one is open", async (c) => {
  await ask({ why: WHY }); await tick(c);
  assert.equal(H.shared["patchbay.owner.asks"].words["asks.keep"], "Keep it");
  await press("keep"); await tick(c, 1000, 2);
  assert.equal(H.shared["patchbay.owner.asks"].words, undefined);
});

test("the words of the request follow the language: changed while it is open, or known only after the list was read", async (c) => {
  await ask({ why: WHY }); await tick(c);
  const words = () => H.shared[OWNER_ASKS].words["asks.keep"];
  v.config = { ...CFG, language: "ru" }; await tick(c);
  assert.deepEqual([words(), listed()[0].text], [t("ru", "onNeed.asks.keep"), t("ru", "asks.lift", { name: HELD.name })]);
  const late = await openWindow(null);
  assert.equal(words(), t("en", "onNeed.asks.keep"));
  late.config = { ...CFG, language: "ru" };
  c.mock.timers.setTime(clock += 40000); late.reportsTick(cx); await settled();
  assert.equal(words(), t("ru", "onNeed.asks.keep"));
});

test("a star put after the request does not keep the coordinator from hearing how it ended", async (c) => {
  await ask({ why: WHY }); await tick(c);
  board(COORD, { ...HELD, star: true }, REPORTER); await tick(c, 3000);
  await press("lift");
  board(COORD, { ...HELD, star: true, parked: null }, REPORTER);
  await tick(c, 3000, 5);
  assert.deepEqual(told(), [["t3", `[Patchbay] The owner lifted the block on ${NAMED}, as you asked.`]]);
});

test("with two windows the coordinator hears of a lift once, whichever looks first", async (c) => {
  for (const isSecondFirst of [false, true]) {
    await ask({ why: WHY }); await tick(c);
    const two = await openWindow(), pair = isSecondFirst ? [two, v] : [v, two], before = told().length;
    board(COORD, { ...HELD, parked: null }, REPORTER);
    for (let i = 0; i < 16; i += 1) { c.mock.timers.setTime(clock += 2500); pair[i % 2].reportsTick(cx); await settled(); }
    assert.deepEqual(told().slice(before).map(([, text]) => text), [`[Patchbay] The owner lifted the block on ${NAMED} without your request; the request is off the list.`], `second first: ${isSecondFirst}`);
    board(COORD, { ...HELD, parked: { at: clock, reason: "Again" } }, REPORTER);
  }
});

test("after the owner blocks it anew the old refusal does not count", async (c) => {
  await ask({ why: WHY }); await tick(c);
  await press("keep");
  board(COORD, { ...HELD, parked: { at: 99, reason: "Again" } });
  assert.equal((await ask({ why: WHY })).ok, true);
});

test("a block lifted by the owner first takes the request off the list, and the coordinator hears why", async (c) => {
  await ask({ why: WHY }); await tick(c);
  board(COORD, { ...HELD, parked: null }, REPORTER);
  await tick(c, 3000, 6);
  assert.deepEqual(listed(), []);
  assert.deepEqual(told(), [["t3", `[Patchbay] The owner lifted the block on ${NAMED} without your request; the request is off the list.`]]);
});

test("a press on a request about a block that was set anew lifts nothing", async (c) => {
  await ask({ why: WHY }); await tick(c);
  board(COORD, { ...HELD, parked: { at: 99, reason: "Again" } });
  await press("lift");
  assert.deepEqual(lifts(), []);
  await tick(c, 3000, 4);
  assert.deepEqual(listed(), []);
});

test("the coordinator takes its request back, and the block stays", async () => {
  await ask({ why: WHY });
  assert.deepEqual(await ask({ cancel: true }), { ok: true, text: `Your request about ${NAMED} is off the owner's list; the session stays blocked.` });
  assert.deepEqual([listed(), lifts()], [[], []]);
  assert.equal((await ask({ cancel: true })).ok, false);
});

test("every command file the coordinator can write leaves the block where it is", async (c) => {
  await ask({ why: WHY }); await tick(c);
  const at = Date.now(), args = { action: "lift", id: "q1", text: "Lift the block", world: "fw", key: "k", upTo: 9, session: "t5", kind: "unpark", name: "unpark" };
  for (const kind of ["verdict", "lift", "unpark", "park", "menu", "act"]) {
    assert.deepEqual(await v.agentAnswer({ kind, terminal: "t3", cwd: "/w/app", args, at }, cx), { ok: false, error: `Unknown ask "${kind}".` });
  }
  for (const action of ["lift", "answer", "keep"]) assert.equal((await v.agentAnswer({ kind: "question", terminal: "t3", cwd: "/w/app", args: { ...args, action } }, cx)).ok, false);
  assert.equal((await v.agentAnswer({ kind: "question", terminal: "t3", cwd: "/w/app", args: { ...args, action: "change", text: "Yes" } }, cx)).ok, false);
  await settled(); await tick(c, 1000, 3);
  assert.deepEqual([lifts(), H.shared[PARK_REQ], listed().length], [[], undefined, 1]);
});

test("a typed answer to the request lifts nothing: there is no such answer, only the two buttons", async (c) => {
  await ask({ why: WHY }); await tick(c);
  pressVerdict(v, cx, { action: "answer", id: "q1", text: "Yes, but later" }); await settled(); await tick(c, 1000, 2);
  assert.deepEqual([lifts(), told(), listed()[0].answer], [[], [], undefined]);
});

test("none of Patchbay's messages about a block counts as the owner's own words in the session", () => {
  for (const text of [`[Patchbay] The owner lifted the block on ${NAMED}, as you asked.`, `[Patchbay] The owner keeps the block on ${NAMED}. Leave it alone.`]) assert.equal(ownerWrote(text), false);
});

test("a press left in Herdr's memory by an earlier run does not lift a block; the request stays to be pressed again", async (c) => {
  await ask({ why: WHY });
  pressInChat({ action: "lift", id: "q1" });
  v = await openWindow();
  v.verdictsTick(cx); await settled(); await tick(c);
  assert.deepEqual([lifts(), listed().length, H.shared[OWNER_VERDICTS]], [[], 1, []]);
});

test("the request outlives a restart, and one press in two windows lifts once", async (c) => {
  await ask({ why: WHY });
  delete H.shared[OWNER_ASKS];
  const [one, two] = [await openWindow(), await openWindow()];
  one.reportsTick(cx); two.reportsTick(cx); await settled();
  pressInChat({ action: "lift", id: "q1" });
  one.verdictsTick(cx); two.verdictsTick(cx); await settled();
  assert.equal(lifts().length, 1);
  v = one; await tick(c);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).worlds.fw.open[0].lift.parkedAt, 5);
});

test("a menu with a ready «Unblock» that Patchbay did not open is empty, and a ticket serves one menu", () => {
  const menuOf = (props) => {
    H.props = { role: "menu", view: "menu", kind: "session", id: "s1", items: ["unpark"], rows: [], lang: "en", overlay: "o", ...props };
    const m = Object.create(Patchbay.prototype);
    m.initMenu({ focus_handle: () => ({ focus() {} }), timer: { after() {} } });
    return m;
  };
  for (const props of [{}, { ticket: null }, { ticket: undefined }, { ticket: "guess" }]) assert.deepEqual(menuOf(props).mn.items, []);
  const panel = Object.assign(Object.create(Patchbay.prototype), { config: CFG });
  H.opened = []; H.shared[MENU_ACT] = undefined;
  panel.openMenu({ id: "s1" }, "project", [], null);
  const { props } = H.opened.at(-1);
  assert.notDeepEqual(menuOf(props).mn.items, []);
  assert.deepEqual(menuOf(props).mn.items, []);
});
