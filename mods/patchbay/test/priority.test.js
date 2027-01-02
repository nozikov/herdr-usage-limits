import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { levelNamed, priorityOf, LEVELS } from "../lib/priority.js";
import { claimRecord, parseStore, serializeStore, setPriority } from "../lib/store.js";
import { moveParked } from "../lib/parked-store.js";
import { jiraRequest, parseJira } from "../lib/trackers.js";
import { cleanPrefill, findTask, prefillFor } from "../lib/tasks-start.js";
import { planSession } from "../lib/new-session.js";
import { parseConfig } from "../lib/config.js";
import { sessionCards } from "../lib/parked.js";
import { levelRows, rowsHeight, menuHeight } from "../lib/menu.js";

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "w", projects: [{ id: "p", folder: "/w/p" }] }] }), "/h");

test("only Jira's five usual names are levels, in English and in Russian; any other name gives none", () => {
  assert.deepEqual(["Highest", "high", " Medium ", "Low", "Lowest"].map(levelNamed), [...LEVELS]);
  assert.deepEqual(["Наивысший", "Высокий", "Средний", "Низкий", "Самый низкий"].map(levelNamed), [...LEVELS]);
  for (const name of ["Blocker", "P1", "Major", "", null, undefined, 3]) assert.equal(levelNamed(name), null);
});

test("the importance is asked from Jira and read into the task; an unknown name leaves the task without one", () => {
  assert.match(jiraRequest({ url: "https://jira.example" }).url, /fields=[^&]*\bpriority\b/);
  const [known, unknown] = parseJira({ issues: [{ key: "AB-1", fields: { priority: { name: "High" } } }, { key: "AB-2", fields: { priority: { name: "Blocker" } } }] }, "https://jira.example");
  assert.equal(known.priority, "high");
  assert.equal("priority" in unknown, false);
  assert.equal(findTask({ issues: [{ ...known, title: "T" }] }, { kind: "jira", key: "AB-1" }).priority, "high");
});

test("a session started from a task takes its importance; one started for a review does not", () => {
  const card = { kind: "issue", key: "AB-1", taskKey: "AB-1", title: "T", projectId: "p", priority: "highest", id: "issue:AB-1", branch: null };
  const prefill = prefillFor(card, "start", { config: CFG });
  assert.equal(prefill.priority, "highest");
  assert.equal(cleanPrefill(prefill, CFG).priority, "highest");
  assert.equal(cleanPrefill({ ...prefill, priority: "nonsense" }, CFG).priority, undefined);
  assert.equal(prefillFor(card, "review", { config: CFG }).priority, undefined);
});

test("the importance is written into the record, survives the disk and a new id, and Medium is not shown", () => {
  const plan = planSession({ name: "N", projectId: "p", where: "project", agent: "claude", priority: "low" }, CFG, { programs: [{ key: "claude", run: ["claude"], installed: true }] });
  assert.equal(plan.record.priority, "low");
  let store = claimRecord({ version: 1, records: {}, ui: {} }, "a", plan.record, 1);
  store = parseStore(serializeStore(store));
  assert.deepEqual(priorityOf(store.records.a), { priority: "low" });
  store.records.a.parkedAt = 5;
  assert.equal(moveParked(store, "a", "b").records.b.priority, "low");
  assert.deepEqual(priorityOf(setPriority(store, "a", "medium").records.a), {});
  assert.equal(setPriority(store, "a", "urgent"), store);
  assert.equal(parseStore(JSON.stringify({ version: 1, records: { a: { priority: "urgent" } } })).records.a.priority, undefined);
});

test("the board's card carries the importance, so agents and the queue see it", () => {
  const [card] = sessionCards([{ id: "a", name: "A", state: "idle", priority: "high", projectId: "p", worldId: "w" }], CFG);
  assert.equal(card.priority, "high");
});

test("the list of levels takes the height of its rows", () => {
  const rows = levelRows("high");
  assert.deepEqual(rows.filter((r) => r.checked).map((r) => r.id), ["high"]);
  assert.equal(rowsHeight(rows, 28), menuHeight(["back", "-", ...LEVELS], 28));
});

test("the menu opens the list of levels, a press on one keeps it in the record, the chosen one only closes", async () => {
  const { H, resetHost } = await import("./stubs/ui.mjs");
  const { MENU_ACT } = await import("../roles/shared.js");
  const { default: Patchbay } = await import("../main.js");
  resetHost({ shared: { "patchbay.menu.ticket": "t1" }, props: { ticket: "t1", role: "menu", view: "priority", id: "s1", kind: "session", items: ["pin", "priority"], rows: [], level: "high", overlay: "o", lang: "en" } });
  const cx = { focus_handle: () => ({ focus() {} }), timer: { after() {} }, notify() {}, spawn(f) { return f(cx); } };
  const v = Object.create(Patchbay.prototype);
  v.initMenu(cx);
  assert.equal(v.mn.at, 1);
  v.pickMove(v.mn.rows[1]);
  assert.equal(H.shared[MENU_ACT], undefined);
  v.pickMove(v.mn.rows[0]);
  assert.deepEqual([H.shared[MENU_ACT].name, H.shared[MENU_ACT].level], ["priority", "highest"]);
  const side = Object.assign(Object.create(Patchbay.prototype), { store: { version: 1, records: {}, ui: {} }, publish() {}, flush() {} });
  side.menuAct(H.shared[MENU_ACT], cx);
  assert.equal(side.store.records.s1.priority, "highest");
});
