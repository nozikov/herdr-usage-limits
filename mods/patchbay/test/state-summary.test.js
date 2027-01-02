import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { ageWords, oneLine, sessionLines } from "../lib/state-lines.js";
import { askerOf, stateSummary } from "../lib/state-summary.js";

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", projects: [
    { id: "backend", name: "backend", folder: "/w/backend", worktreeRoots: ["/w/backend-wt"] },
    { id: "front", name: "frontend", folder: "/w/front" } ] },
  { id: "sh", name: "Ashdown", projects: [ { id: "patrons", name: "patrons", folder: "/w/patrons" } ] } ] }), "/h");

const NOW = 1e12;
const M = 60000;
const DAY = 86400000;

const card = (over = {}) => ({
  id: "c", address: null, name: "Session", worldId: "fw", projectId: null, program: null,
  state: "working", since: 0, words: null, said: null, task: null, branch: null, dir: null,
  command: null, waitingFor: null, parked: null, closed: false, ...over,
});

const goldenCards = [
  card({ id: "c1", address: "t3", name: "Координатор", coordinates: "fw", program: { coordinator: true }, since: NOW - 2 * M, words: "Читает notes/index.md" }),
  card({ id: "s1", address: "t12", name: "Бронирование: API", projectId: "backend", since: NOW - 2 * M, words: "Правит HoldController.java", said: "Миграция готова.\nAPI в работе.", task: "ER-12", branch: "feat/holds", dir: "/w/backend-wt/holds" }),
  card({ id: "s2", address: "t14", name: "Бронирование: миграция", projectId: "backend", state: "done", since: NOW - 9 * M, words: "Таблица готова, тесты зелёные.", said: "Таблица готова, тесты зелёные.", branch: "feat/mig", dir: "/w/backend" }),
  card({ id: "s3", address: "t20", name: "Экран библиотекаря", projectId: "front", state: "waiting", waitingFor: "ask", since: NOW - 4 * M, words: "Показывать снятые брони?", said: "Показывать снятые брони?" }),
  card({ id: "s4", name: "Старая сессия", projectId: "backend", state: "closed", closed: true, since: NOW - 3 * DAY }),
  card({ id: "x1", address: "t30", name: "Читальные залы", worldId: "sh", projectId: "patrons", state: "seen", since: NOW - 5 * M }),
];

const goldenTasks = { columns: [
  { id: "todo", cards: [
    { key: "ER-20", title: "Экран брони", worldId: "fw", projectId: "backend" },
    { key: "ER-1", title: "Общая задача", worldId: "fw", projectId: null } ] },
  { id: "doing", cards: [ { key: "ER-12", title: "Бронирование", worldId: "fw", projectId: "backend" } ] },
  { id: "mine", cards: [] },
  { id: "review", cards: [ { key: "!42 shop/front", title: "Fix login", worldId: "fw", projectId: "front" } ] },
] };

const goldenIdeas = [
  { id: "i1", title: "Тёмная тема", projectId: "front", at: 2 },
  { id: "i2", title: "Чужая идея", projectId: "patrons", at: 3 },
];

const coordinator = { terminal: "t3", cwd: "/h/.herdr/coordinators/fw" };

const GOLDEN = `World "Eastley" (id fw). You are its coordinator.
Each live session starts with its terminal address; hc read <address> shows its screen, patchbay-tell <address> "<text>" passes it something it must know.

Coordinator
- t3 "Координатор" (you): working, 2 min: Читает notes/index.md

Project "backend" (id backend): 2 live, 1 closed
- t14 "Бронирование: миграция": finished, not read yet, 9 min: Таблица готова, тесты зелёные.
  branch feat/mig
- t12 "Бронирование: API": working, 2 min: Правит HoldController.java
  task ER-12, branch feat/holds, worktree /w/backend-wt/holds
  said: Миграция готова. API в работе.
  Closed 1: "Старая сессия"
  To do 1: ER-20 Экран брони
  In progress 1: ER-12 Бронирование

Project "frontend" (id front): 1 live, 0 closed
- t20 "Экран библиотекаря": asks you, 4 min: Показывать снятые брони?
  MRs for the owner to review 1: !42 shop/front Fix login
  Ideas 1: Тёмная тема

Tasks not tied to a project
  To do 1: ER-1 Общая задача

More: patchbay-state --project <id> shows one project in full, patchbay-state --tasks every task.`;

test("the summary of a world reads as agreed", () => {
  const r = stateSummary({ config: CFG, cards: goldenCards, tasks: goldenTasks, ideas: goldenIdeas, asker: coordinator, now: NOW });
  assert.deepEqual(r, { ok: true, text: GOLDEN });
});

test("a sleeping session is listed as asleep, not as closed: it comes back with its conversation", () => {
  const slept = card({ id: "s5", name: "Уснувшая сессия", projectId: "backend", state: "idle", closed: true, slept: true, resumable: true, since: NOW - DAY, sleptAt: NOW - 5 * 3600000, branch: "dev/x", dir: "/w/x", said: "Готово.\nЖду  ревью" });
  const r = stateSummary({ config: CFG, cards: [...goldenCards, slept], tasks: goldenTasks, ideas: goldenIdeas, asker: coordinator, now: NOW, project: "backend" });
  assert.match(r.text, /Project "backend" \(id backend\): 2 live, 1 asleep, 1 closed/);
  assert.match(r.text, /\n {2}Asleep \(.*patchbay-wake <name or id>.*\) 1:\n {4}"Уснувшая сессия" asleep for 5 h, id s5, branch dev\/x, folder \/w\/x: Готово\. Жду ревью\n {2}Closed 1: "Старая сессия"/);
});

test("a session whose agent stopped by itself says so, when, and whether its work was cut; a coordinator and one outside projects too", () => {
  const at = new Date(2026, 11, 23, 11, 19).getTime();
  const stopped = (id, name, cut, over = {}) => card({ id, name, projectId: "backend", state: "idle", closed: true, slept: true, resumable: true, since: NOW - DAY, stopped: { at, cut }, ...over });
  const cards = [...goldenCards.filter((c) => c.coordinates == null), stopped("s6", "Перенос", true), stopped("s7", "Обзор", false), stopped("s8", "Координатор", true, { projectId: null, coordinates: "fw" }), stopped("s9", "Без места", false, { projectId: null })];
  const { text } = stateSummary({ config: CFG, cards, tasks: goldenTasks, ideas: goldenIdeas, asker: { terminal: null, cwd: "/h/.herdr/coordinators/fw" }, now: NOW });
  assert.match(text, /2 live, 2 stopped by themselves, 1 closed/);
  assert.match(text, /\n {4}"Перенос" stopped at 2026-12-23 11:19, in the middle of its work; id s6.*\n {4}"Обзор" stopped at 2026-12-23 11:19; id s7.*\n/);
  assert.match(text, /Coordinator\n.*\n {4}"Координатор" stopped at 2026-12-23 11:19, in the middle/);
  assert.match(text, /Not in a project\n.*\n {4}"Без места" stopped at 2026-12-23 11:19; id s9.*\n/);
});

test("another world never shows up", () => {
  const r = stateSummary({ config: CFG, cards: goldenCards, tasks: goldenTasks, ideas: goldenIdeas, asker: coordinator, now: NOW });
  assert.equal(r.text.includes("Ashdown"), false);
  assert.equal(r.text.includes("Читальные залы"), false);
  assert.equal(r.text.includes("Чужая идея"), false);
});

test("a terminal is matched only by its exact address", () => {
  const s1 = goldenCards.find((c) => c.id === "s1");
  assert.deepEqual(askerOf(CFG, goldenCards, { terminal: "t12", cwd: "/tmp/x" }), { worldId: "fw", coordinator: false, card: s1 });
  const far = card({ id: "x9", address: "far/t12", name: "Far", worldId: "sh", projectId: "patrons", state: "seen" });
  assert.equal(askerOf(CFG, [...goldenCards, far], { terminal: "t12", cwd: "/tmp/x" }).card.id, "s1");
  assert.deepEqual(askerOf(CFG, [far], { terminal: "t12", cwd: "/tmp/x" }),
    { error: "This terminal is not a Patchbay session and its folder is in no project." });
  const r = stateSummary({ config: CFG, cards: goldenCards, tasks: goldenTasks, ideas: goldenIdeas, asker: { terminal: "t12", cwd: "/tmp/x" }, now: NOW });
  assert.ok(r.text.startsWith('World "Eastley" (id fw). You are "Бронирование: API" in project backend.'));
});

test("hidden tasks are not counted as ordinary ones", () => {
  const cfg = parseConfig(JSON.stringify({ version: 1, worlds: [
    { id: "fw", name: "Eastley", projects: [ { id: "backend", name: "backend", folder: "/w/backend" } ] } ] }), "/h");
  const tasks = { columns: [
    { id: "todo", cards: [
      { key: "ER-1", title: "A", worldId: "fw", projectId: "backend" },
      { key: "ER-2", title: "B", worldId: "fw", projectId: "backend" },
      { key: "ER-3", title: "Blocked", worldId: "fw", projectId: "backend", hidden: "blocked" } ] },
    { id: "doing", cards: [] }, { id: "mine", cards: [] }, { id: "review", cards: [] } ] };
  const asker = { terminal: null, cwd: "/h/.herdr/coordinators/fw" };
  const r = stateSummary({ config: cfg, cards: [], tasks, ideas: [], asker, now: NOW });
  assert.equal(r.ok, true);
  assert.ok(r.text.includes("To do 2: ER-1 A; ER-2 B"));
  assert.equal(r.text.includes("ER-3"), false);
  const all = stateSummary({ config: cfg, cards: [], tasks, ideas: [], asker, allTasks: true, now: NOW });
  assert.ok(all.text.includes("To do 2, hidden 1: ER-1 A; ER-2 B; ER-3 Blocked [blocked]"));
});

test("hidden old and parent tasks are marked in --tasks", () => {
  const cfg = parseConfig(JSON.stringify({ version: 1, worlds: [
    { id: "fw", name: "Eastley", projects: [ { id: "backend", name: "backend", folder: "/w/backend" } ] } ] }), "/h");
  const tasks = { columns: [
    { id: "todo", cards: [
      { key: "ER-1", title: "Shown", worldId: "fw", projectId: "backend" },
      { key: "ER-2", title: "Blocked", worldId: "fw", projectId: "backend", hidden: "blocked" },
      { key: "ER-3", title: "Old MR", worldId: "fw", projectId: "backend", hidden: "old" },
      { key: "ER-4", title: "Parent", worldId: "fw", projectId: "backend", hidden: "rest" } ] },
    { id: "doing", cards: [] }, { id: "mine", cards: [] }, { id: "review", cards: [] } ] };
  const all = stateSummary({ config: cfg, cards: [], tasks, ideas: [], asker: { terminal: null, cwd: "/h/.herdr/coordinators/fw" }, allTasks: true, now: NOW });
  assert.ok(all.text.includes("To do 1, hidden 3: ER-1 Shown; ER-2 Blocked [blocked]; ER-3 Old MR [old]; ER-4 Parent [parent]"));
});

test("a terminal outside every project is refused", () => {
  assert.deepEqual(askerOf(CFG, [], { terminal: null, cwd: "/tmp/x" }),
    { error: "This terminal is not a Patchbay session and its folder is in no project." });
  assert.deepEqual(stateSummary({ config: CFG, cards: [], tasks: goldenTasks, ideas: [], asker: { terminal: null, cwd: "/tmp/x" }, now: NOW }),
    { ok: false, error: "This terminal is not a Patchbay session and its folder is in no project." });
});

test("a coordinator's folder tells its world without a card", () => {
  assert.deepEqual(askerOf(CFG, [], { terminal: null, cwd: "/h/.herdr/coordinators/fw" }), { worldId: "fw", coordinator: true, card: null });
  const r = stateSummary({ config: CFG, cards: [], tasks: goldenTasks, ideas: [], asker: { terminal: null, cwd: "/h/.herdr/coordinators/fw" }, now: NOW });
  assert.ok(r.text.startsWith('World "Eastley" (id fw). You are its coordinator.'));
});

test("tasks with no project are listed under the world", () => {
  const cfg = parseConfig(JSON.stringify({ version: 1, worlds: [
    { id: "fw", name: "Eastley", projects: [ { id: "backend", name: "backend", folder: "/w/backend" } ] } ] }), "/h");
  const tasks = { columns: [
    { id: "todo", cards: [ { key: "ER-1", title: "Общая задача", worldId: "fw", projectId: null } ] },
    { id: "doing", cards: [] }, { id: "mine", cards: [] }, { id: "review", cards: [] } ] };
  const r = stateSummary({ config: cfg, cards: [], tasks, ideas: [], asker: { terminal: null, cwd: "/h/.herdr/coordinators/fw" }, now: NOW });
  assert.ok(r.text.includes("Tasks not tied to a project"));
  assert.ok(r.text.includes("To do 1: ER-1 Общая задача"));
  assert.equal(r.text.split("Tasks not tied to a project")[0].includes("ER-1"), false);
});

test("a project of another world is refused", () => {
  const r = stateSummary({ config: CFG, cards: goldenCards, tasks: goldenTasks, ideas: goldenIdeas, asker: coordinator, project: "patrons", now: NOW });
  assert.deepEqual(r, { ok: false, error: 'No project "patrons" in world "Eastley". Its projects: backend, front.' });
});

test("a project is found by its name", () => {
  const r = stateSummary({ config: CFG, cards: goldenCards, tasks: goldenTasks, ideas: goldenIdeas, asker: coordinator, project: "Frontend", now: NOW });
  assert.equal(r.ok, true);
  assert.ok(r.text.includes('Project "frontend" (id front): 1 live, 0 closed'));
  assert.equal(r.text.includes('Project "backend"'), false);
  assert.equal(r.text.includes("More:"), false);
  assert.ok(r.text.includes("MRs for the owner to review 1: !42 shop/front Fix login"));
  assert.ok(r.text.includes("Ideas 1:\n    Тёмная тема"));
});

function todoOf(n, worldId = "fw", projectId = "backend") {
  const cards = [];
  for (let i = 1; i <= n; i++) cards.push({ key: `ER-${i}`, title: `Задача ${i}`, worldId, projectId });
  return { columns: [ { id: "todo", cards }, { id: "doing", cards: [] }, { id: "mine", cards: [] }, { id: "review", cards: [] } ] };
}

test("--tasks lists every task, nothing cut", () => {
  const cfg = parseConfig(JSON.stringify({ version: 1, worlds: [
    { id: "fw", name: "Eastley", projects: [ { id: "backend", name: "backend", folder: "/w/backend" } ] } ] }), "/h");
  const r = stateSummary({ config: cfg, cards: [], tasks: todoOf(5), ideas: [], asker: { terminal: null, cwd: "/h/.herdr/coordinators/fw" }, allTasks: true, now: NOW });
  assert.equal(r.ok, true);
  for (const k of ["ER-1", "ER-2", "ER-3", "ER-4", "ER-5"]) assert.ok(r.text.includes(k));
  assert.equal(r.text.includes(" more"), false);
});

test("long lists show the first names and how many more", () => {
  const cfg = parseConfig(JSON.stringify({ version: 1, worlds: [
    { id: "fw", name: "Eastley", projects: [ { id: "backend", name: "backend", folder: "/w/backend" } ] } ] }), "/h");
  const r = stateSummary({ config: cfg, cards: [], tasks: todoOf(5), ideas: [], asker: { terminal: null, cwd: "/h/.herdr/coordinators/fw" }, now: NOW });
  assert.ok(r.text.includes("To do 5: ER-1 Задача 1; ER-2 Задача 2; ER-3 Задача 3; 2 more"));
});

test("a blocked session shows why", () => {
  const c = card({ address: "t2", name: "Blocked", since: NOW - 2 * M, parked: { at: NOW - 2 * M, reason: "ждёт макет" } });
  assert.equal(sessionLines(c, { project: null, now: NOW, you: false })[0], `- t2 "Blocked": blocked by the owner, 2 min: ждёт макет`);
});

test("what a session waits for is said plainly", () => {
  const base = card({ address: "t1", name: "S", state: "waiting", since: NOW - M });
  assert.equal(sessionLines({ ...base, waitingFor: "permission", command: "npm test" }, { project: null, now: NOW, you: false })[0],
    `- t1 "S": waits for your permission, 1 min: npm test`);
  assert.equal(sessionLines({ ...base, waitingFor: "permission", command: null, words: "Скажи да" }, { project: null, now: NOW, you: false })[0],
    `- t1 "S": waits for your permission, 1 min`);
  assert.equal(sessionLines({ ...base, waitingFor: "subagent" }, { project: null, now: NOW, you: false })[0],
    `- t1 "S": a helper waits for your permission, 1 min`);
  assert.equal(sessionLines({ ...base, waitingFor: null, words: "Продолжить?" }, { project: null, now: NOW, you: false })[0],
    `- t1 "S": waits for your reply, 1 min: Продолжить?`);
});

test("an answer longer than the limit is cut at a line with a hint", () => {
  const cfg = parseConfig(JSON.stringify({ version: 1, worlds: [
    { id: "fw", name: "Eastley", projects: [ { id: "backend", name: "backend", folder: "/w/backend" } ] } ] }), "/h");
  const many = [];
  for (let i = 0; i < 60; i++) many.push(card({ id: `w${i}`, address: `t${i}`, name: `Рабочая ${i}`, projectId: "backend", since: NOW - (i + 1) * M, words: "x".repeat(150) }));
  const r = stateSummary({ config: cfg, cards: many, tasks: null, ideas: [], asker: { terminal: null, cwd: "/h/.herdr/coordinators/fw" }, now: NOW, limit: 8000 });
  assert.equal(r.ok, true);
  assert.ok(r.text.length <= 8000);
  assert.ok(r.text.endsWith("… cut at 8000 characters: patchbay-state --project <id> shows one project in full."));
  assert.ok(r.text.includes('- t0 "Рабочая 0": working'));
});

test("without tracker data the summary says tasks are not shown", () => {
  const r = stateSummary({ config: CFG, cards: goldenCards, tasks: null, ideas: goldenIdeas, asker: coordinator, now: NOW });
  assert.equal(r.ok, true);
  assert.ok(r.text.includes("Tasks are not shown: Patchbay has no tracker data yet."));
  assert.equal(r.text.includes("Tasks not tied to a project"), false);
  assert.equal(r.text.includes("To do"), false);
});

test("ageWords turns a delay into words", () => {
  assert.equal(ageWords(null, 0), "");
  assert.equal(ageWords(0, 0), "");
  assert.equal(ageWords(1000, 1000 + 59999), "now");
  assert.equal(ageWords(1000, 1000 + 60000), "1 min");
  assert.equal(ageWords(1000, 1000 + 3599999), "59 min");
  assert.equal(ageWords(1000, 1000 + 3600000), "1 h");
  assert.equal(ageWords(1000, 1000 + 47 * 3600000), "47 h");
  assert.equal(ageWords(1000, 1000 + 48 * 3600000), "2 d");
});

test("oneLine flattens and cuts", () => {
  assert.equal(oneLine(null), null);
  assert.equal(oneLine("  a\n\nb  "), "a b");
  assert.equal(oneLine("   "), null);
  assert.equal(oneLine("abcdef", 4), "abc…");
  assert.equal(oneLine("abcd", 4), "abcd");
});
