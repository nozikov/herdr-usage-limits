import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import { emptyQueue } from "../lib/start-queue.js";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { REPORT_KEEP_MS } from "../lib/coordinator-report.js";
import { BLOCK_SETTLE_MS, blockNews, blockedText, unblockedText } from "../lib/block-news.js";
const { SESSIONS_BOARD, BLOCKS_KNOWN } = await import("../roles/shared.js");
const { default: Patchbay } = await import("../main.js");

const T0 = 1_000_000_000_000;
const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "fw", name: "Eastley", projects: [{ id: "app", name: "app", folder: "/w/app" }] }] }), "/h");
const COORD = { id: "c1", name: "Coordinator", worldId: "fw", coordinates: "fw", address: "t3", closed: false };
const parked = (at, reason = "Думаем") => ({ at, reason });
const card = (over = {}) => ({ id: "s1", name: "512 Shelf tour", worldId: "fw", projectId: "app", task: "#512", address: "t5", closed: false, parked: null, startedFrom: "p1", ...over });
const PARENT = card({ id: "p1", name: "Parent", address: "t7", task: null });
const SENT = { code: 0, stdout: "{}", stderr: "" };

const flush = () => new Promise((resolve) => { setImmediate(resolve); });
let v, now;
const cx = { spawn(f) { f(cx); }, async sleep() {} };
const board = (cards, slates) => { H.shared[SESSIONS_BOARD] = { boot: T0, cards, ...(slates ? { slates } : {}) }; };
async function pass(ms, cards, slates) {
  now += ms;
  board(cards, slates);
  v.reportsTick(cx);
  await flush();
}
const texts = () => H.hcs.map((args) => args[4]);

beforeEach((t) => {
  now = T0;
  t.mock.method(Date, "now", () => now);
  resetHost({ terminals: [], hcResult: SENT });
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: T0 });
  v.initAgentAsks({ spawn() {}, timer: { every() {} } }); v.queue = emptyQueue();
});

const BLOCKED = blockedText(card(), "Думаем", "app");
const FREE = unblockedText(card(), "app");

test("the words name the session, its address, project, task and reason, and how to lift the block", () => {
  assert.equal(BLOCKED, '[Patchbay] The owner blocked the session "512 Shelf tour" (t5, project app, task #512): Думаем. Leave it alone: do not type into it, continue its work or start it anew until the owner lifts the block. To ask the owner to lift it: patchbay-unblock t5 --why "<why now>". Nothing to answer.');
  assert.match(blockedText(card({ address: null, task: null }), "", null), /"512 Shelf tour": no reason given\. .*patchbay-unblock "512 Shelf tour"/);
  assert.equal(FREE, '[Patchbay] The session "512 Shelf tour" (t5, project app, task #512) is no longer blocked.');
});

test("a block is told to the world's coordinator, not to the session's starter, once", async () => {
  const cards = [COORD, PARENT, card({ parked: parked(T0) })];
  await pass(BLOCK_SETTLE_MS, cards);
  await pass(5000, cards);
  assert.deepEqual(H.hcs, [["send", "t3", "--json", "--", BLOCKED]]);
});

test("a block lifted at once is never told", async () => {
  await pass(1000, [COORD, card({ parked: parked(T0) })]);
  for (let i = 0; i < 4; i++) await pass(5000, [COORD, card()]);
  assert.deepEqual(H.hcs, []);
});

test("a lift is told once, after it held", async () => {
  await pass(5000, [COORD, card({ parked: parked(T0) })]);
  await pass(5000, [COORD, card()]);
  assert.equal(H.hcs.length, 1);
  for (let i = 0; i < 3; i++) await pass(5000, [COORD, card()]);
  assert.deepEqual(texts(), [BLOCKED, FREE]);
});

test("lifted and put back with the same reason says nothing; with a new reason it is told", async () => {
  await pass(5000, [COORD, card({ parked: parked(T0) })]);
  await pass(5000, [COORD, card()]);
  const again = now + 1000;
  await pass(6000, [COORD, card({ parked: parked(again) })]);
  await pass(5000, [COORD, card({ parked: parked(again) })]);
  assert.deepEqual(texts(), [BLOCKED]);
  const third = now;
  await pass(5000, [COORD, card({ parked: parked(third, "Ждём макет") })]);
  assert.equal(texts()[1], blockedText(card(), "Ждём макет", "app"));
});

test("a clean slate holds the news, and a block lifted meanwhile is never told", async () => {
  const slates = [{ id: "c1", address: "t3", worldId: "fw", until: T0 + 900000 }];
  await pass(5000, [COORD, card({ parked: parked(T0) })], slates);
  assert.equal(v.reportsWaiting.length, 1);
  await pass(5000, [COORD, card()], slates);
  await pass(5000, [COORD, card()], slates);
  assert.deepEqual(v.reportsWaiting, []);
  await pass(5000, [COORD, card()]);
  assert.deepEqual(H.hcs, []);
});

test("a lift is told when the notice of the block may have arrived and waits to go again", async () => {
  const slates = [{ id: "c1", address: "t3", worldId: "fw", until: T0 + 900000 }];
  await pass(5000, [COORD, card({ parked: parked(T0) })], slates);
  v.reportsWaiting[0].doubt = { at: T0, typed: BLOCKED };
  await pass(5000, [COORD, card()], slates);
  await pass(5000, [COORD, card()], slates);
  await pass(5000, [COORD, card()]);
  assert.deepEqual(texts(), [FREE]);
});

test("a block held by a clean slate is told when it is over", async () => {
  const slates = [{ id: "c1", address: "t3", worldId: "fw", until: T0 + 900000 }];
  await pass(5000, [COORD, card({ parked: parked(T0) })], slates);
  await pass(REPORT_KEEP_MS + 60000, [COORD, card({ parked: parked(T0) })], slates);
  await pass(5000, [{ ...COORD, id: "c1-new" }, card({ parked: parked(T0) })]);
  assert.deepEqual(texts(), [BLOCKED]);
});

test("a coordinator's own block is not told to it, and a block older than the queue keeps is only remembered", async () => {
  await pass(REPORT_KEEP_MS, [{ ...COORD, parked: parked(now - 5000) }, card({ parked: parked(T0) })]);
  assert.deepEqual(H.hcs, []);
  await pass(5000, [COORD, card()]);
  await pass(5000, [COORD, card()]);
  assert.deepEqual(texts(), [FREE]);
});

test("a blocked session that comes back under another id or falls asleep stays one block", async () => {
  await pass(5000, [COORD, card({ parked: parked(T0) })]);
  await pass(5000, [COORD, card({ parked: parked(T0), closed: true, sleeping: true, address: null })]);
  await pass(5000, [COORD, card({ id: "s1-new", parked: parked(T0) })]);
  await pass(5000, [COORD, card({ id: "s1-new", parked: parked(T0) })]);
  assert.deepEqual(texts(), [BLOCKED]);
  assert.deepEqual(Object.keys(H.shared[BLOCKS_KNOWN]), ["s1-new"]);
});

test("a blocked session that is gone from the board is told as no longer blocked", async () => {
  await pass(5000, [COORD, card({ parked: parked(T0) })]);
  for (let i = 0; i < 3; i++) await pass(5000, [COORD]);
  assert.deepEqual(texts(), [BLOCKED, '[Patchbay] The session "512 Shelf tour" (project app, task #512) is no longer blocked: it was unblocked or removed.']);
});

test("quiet passes write no shared state", () => {
  const known = blockNews({}, [card({ parked: parked(T0) })], T0 + 6000).known;
  const again = blockNews(known, [card({ parked: parked(T0) })], T0 + 12000);
  assert.equal(again.known, known);
  assert.deepEqual(again.news, []);
});

test("a second window's copy tells nothing twice", async () => {
  const twin = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: T0 });
  twin.initAgentAsks({ spawn() {}, timer: { every() {} } }); twin.queue = emptyQueue();
  await pass(5000, [COORD, card({ parked: parked(T0) })]);
  twin.reportsTick(cx);
  await flush();
  assert.deepEqual(texts(), [BLOCKED]);
});
