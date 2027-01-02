import { test } from "node:test";
import assert from "node:assert/strict";
import { blockedOnTask, blockedTaskError, unblockTarget } from "../lib/session-blocks.js";
import { boardCards } from "../lib/parked.js";
import { stateSummary } from "../lib/state-summary.js";
import { parseConfig } from "../lib/config.js";

const NOW = 1e12;
const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "fw", name: "Eastley", projects: [{ id: "app", folder: "/w/app" }, { id: "web", folder: "/w/web" }] }] }), "/h");
const card = (over = {}) => ({ id: "s1", name: "512 Shelf tour", worldId: "fw", projectId: "app", task: "#512", address: "t5", state: "idle", since: 0, closed: false,
  parked: { at: NOW - 38 * 60000, reason: "Думаем" }, ...over });
const PLACE = { worldId: "fw", projectId: "app" };
const asleep = card({ address: null, closed: true, sleeping: true });

test("a live, sleeping or stopped session with a block holds its task", () => {
  for (const held of [card(), asleep, card({ address: null, closed: true, stopped: { at: 1, cut: false } })]) {
    for (const key of ["#512", "512", "shop/app#512"]) assert.equal(blockedOnTask([held], { ...PLACE, key }), held);
  }
  assert.ok(blockedOnTask([card({ task: "AB-7" })], { ...PLACE, key: "ab-7" }));
});

test("a closed session, one without a block, another task, project or world holds nothing", () => {
  const others = [card({ address: null, closed: true }), card({ parked: null }), card({ task: "#485" }), card({ task: null }), card({ projectId: "web" }), card({ worldId: "sh" })];
  assert.equal(blockedOnTask(others, { ...PLACE, key: "#512" }), null);
  assert.equal(blockedOnTask([card({ task: null })], { ...PLACE, key: null }), null);
});

test("the refusal names the session and the reason", () => {
  assert.equal(blockedTaskError(card()), 'The owner blocked the session "512 Shelf tour" (t5) on this task: Думаем. Nothing was started. To ask the owner to lift the block: patchbay-unblock t5 --why "<why now>"; then go on in that session.');
  assert.match(blockedTaskError(card({ address: null, parked: { at: 1, reason: "" } })), /"512 Shelf tour" on this task: no reason given\. .*patchbay-unblock "512 Shelf tour"/);
});

test("a block is found by address, id or name, live or not, in the coordinator's own world", () => {
  for (const ref of ["t5", "s1", "512 Shelf tour"]) assert.equal(unblockTarget([card()], "fw", ref).card.id, "s1");
  assert.equal(unblockTarget([asleep], "fw", "512 Shelf tour").card, asleep);
  assert.match(unblockTarget([card()], "sh", "t5").error, /No session "t5"/);
  assert.equal(unblockTarget([card({ parked: null })], "fw", "t5").error, '"512 Shelf tour" is not blocked.');
  assert.equal(unblockTarget([card(), card({ id: "s2", address: null, closed: true, sleeping: true })], "fw", "512 Shelf tour").error,
    'Two blocked sessions are named "512 Shelf tour"; use the address or the id: t5, s2.');
  assert.equal(unblockTarget([card(), card({ id: "s2", address: "t6", parked: null })], "fw", "512 Shelf tour").card.id, "s1");
  assert.match(unblockTarget([card({ coordinates: "fw" })], "fw", "t5").error, /No session/);
});

const summary = (cards, over = {}) => stateSummary({ config: CFG, tasks: null, ideas: [], now: NOW, asker: { terminal: "t3" },
  cards: [card({ id: "c1", name: "Coordinator", address: "t3", coordinates: "fw", projectId: null, parked: null, task: null }), ...cards], ...over }).text;

test("patchbay-state shows every block with its reason: live, waiting, asleep, stopped and closed", () => {
  const text = summary([card(), card({ id: "s2", name: "Asks", address: "t6", state: "waiting", waitingFor: "ask", task: null }), { ...asleep, id: "s3", name: "Sleeps" },
    card({ id: "s4", name: "Stopped", address: null, closed: true, stopped: { at: 1, cut: false }, parked: { at: NOW, reason: "" } }), card({ id: "s5", name: "Gone", address: null, closed: true })]);
  assert.ok(text.includes(`Blocked by the owner 5 (do not type into them, continue their work or start it anew until the owner lifts the block)
- t5 "512 Shelf tour", live, project app, task #512, 38 min: Думаем
- t6 "Asks", live, project app, 38 min: Думаем
- id s3 "Sleeps", asleep, project app, task #512, 38 min: Думаем
- id s4 "Stopped", stopped by itself, project app, task #512, now: no reason given
- id s5 "Gone", closed, project app, task #512, 38 min: Думаем
`), text);
  assert.ok(text.indexOf("Blocked by the owner 5") < text.indexOf("Coordinator\n"), "a long summary is cut at its end, never here");
  assert.match(text, /Asleep \([^)]*\) 1:\n {4}"Sleeps" asleep, id s3, .*blocked by the owner.*\n {2}Closed 1: "Gone"/);
});

test("one project shows its own blocks, and a world without blocks says nothing of them", () => {
  assert.equal(summary([card()], { project: "web" }).includes("Blocked by the owner"), false);
  assert.ok(summary([card()], { project: "app" }).includes("Blocked by the owner 1"));
  assert.equal(summary([card({ parked: null })]).includes("Blocked by the owner"), false);
});

test("the board marks a blocked session that sleeps, and not one closed for good", () => {
  const record = { position: "tab", parkedAt: 5, parkedReason: "Думаем", projectId: "app", name: "Shelf tour" };
  const asleepSnap = { name: "Shelf tour", projectId: "app", worldId: "fw", agent: "claude", cwd: "/w/app", branch: null, said: null, lastAt: 1 };
  const cards = boardCards({ records: { a: { ...record, asleepAt: 4, asleepSnap }, b: record } }, [], CFG);
  assert.deepEqual(cards.map((c) => [c.id, c.sleeping === true]), [["a", true], ["b", false]]);
});
