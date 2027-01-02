import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost, state, reset } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { t } from "../lib/i18n.js";
import { tokens } from "../lib/tokens.js";
import { buildSidebar } from "../lib/tree.js";
import { restartItem } from "../lib/menu.js";

const { default: Patchbay } = await import("../main.js");
const { TAB_SELECT } = await import("../roles/shared.js");
const { worldsView } = await import("../ui/sidebar-worlds.js");
const { sidebarCtx } = await import("../ui/sidebar-rows.js");

const CONFIG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", hue: 250, projects: [{ id: "backend", name: "backend", folder: "/w/backend" }] }] }), "/Users/a");

const execFileP = promisify(execFile);
const realExec = async (command, args) => {
  try {
    const { stdout, stderr } = await execFileP(command, args, { encoding: "utf8" });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? String(error) };
  }
};

let tmp, view, spawned;
const tmpRoots = [];
let onSleep = null;
const cx = { spawn: (f) => { const p = f(cx); spawned.push(p); return p; }, notify() {}, sleep: async (ms) => onSleep?.(ms) };
const settled = () => Promise.all(spawned);
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));
const coord = (id, lastAt, tab) => ({ id, name: "Координатор", state: "idle", lastAt, tab, coordinates: "fw", worldId: "fw", projectId: null });

const sidebarView = (config) => {
  const v = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config, store: { version: 1, records: {} },
    live: [], knownKeys: new Set(), logs: new Map(), published: {}, dirty: false, saving: false, boot: 0 });
  v.sessions = () => [];
  for (const name of ["publish", "flush"]) v[name] = () => {};
  return v;
};

beforeEach(() => {
  resetHost();
  H.exec = realExec;
  spawned = [];
  tmp = mkdtempSync(join(tmpdir(), "pb-coord-start-"));
  tmpRoots.push(tmp);
  H.home = tmp;
  H.programs = [{ key: "claude", name: "Claude", run: ["claude"], installed: true }];
  H.spaces = [];
  view = sidebarView(CONFIG);
  view.sessions = () => [];
});

after(() => { for (const root of tmpRoots) rmSync(root, { recursive: true, force: true }); });

test("a world without a coordinator gets one: its files, a focused tab in its own space and a pending record with the world", async () => {
  view.coordinator("fw", cx);
  await settled();
  assert.ok(readFileSync(join(tmp, ".herdr/coordinators/fw/AGENTS.md"), "utf8").includes('the world "Eastley"'));
  assert.equal(H.runs[0][0], "space.new");
  assert.equal(H.runs[0][1].focus, true);
  assert.deepEqual(pick(H.shared["patchbay.pending"].at(-1), ["coordinates", "cwd"]), { coordinates: "fw", cwd: join(tmp, ".herdr/coordinators/fw") });
});

test("a new world's coordinator starts without the agent's own memory; one with a notebook from before keeps it until the notebook is split", async () => {
  H.appHome = tmp;
  view.coordinator("fw", cx);
  await settled();
  assert.ok(H.runs[0][1].argv.includes("--settings"));
  while (!existsSync(join(tmp, "data/patchbay/notebooks.json"))) await new Promise((resolve) => setTimeout(resolve, 5));
  rmSync(join(tmp, "data"), { recursive: true });
  H.runs.length = 0;
  H.shared["patchbay.pending"] = [];
  view.coordinator("fw", cx);
  await settled();
  assert.equal(H.runs[0][0], "space.new");
  assert.equal(H.runs[0][1].argv.includes("--settings"), false);
});

test("a world with live coordinators shows the most recently active one instead of starting another", () => {
  view.sessions = () => [coord("c1", 5, "t1"), coord("c2", 9, "t2")];
  view.coordinator("fw", cx);
  assert.deepEqual(H.runs, [[TAB_SELECT, { id: "t2" }]]);
});

test("a second press while the first start is still running starts nothing", async () => {
  view.coordinator("fw", cx);
  view.coordinator("fw", cx);
  await settled();
  assert.equal(H.runs.filter(([name]) => name === "space.new").length, 1);
});

test("a second press after a finished start whose pending tab exists selects that tab and starts no second coordinator", async () => {
  H.onRun = (name, args) => {
    if (name === "space.new") H.spaces.push({ id: "sp1", name: args.name, tabs: [{ id: "t1", name: args.tab, named: true }] });
  };
  view.coordinator("fw", cx);
  await settled();
  view.coordinator("fw", cx);
  assert.equal(H.runs.length, 2);
  assert.equal(H.runs[0][0], "space.new");
  assert.deepEqual(H.runs[1], [TAB_SELECT, { id: "t1" }]);
  assert.equal(H.runs.filter(([name]) => name === "tab.new").length, 0);
});

test("no installed default agent: a warning and nothing made", async () => {
  H.programs = [];
  view.coordinator("fw", cx);
  await settled();
  assert.equal(H.notified[0].level, "warning");
  assert.deepEqual(H.runs, []);
  assert.equal(existsSync(join(tmp, ".herdr/coordinators/fw")), false);
});

test("a started coordinator is claimed with its name and world, so it keeps both after a reload and /clear", async () => {
  H.onRun = (name, args) => {
    if (name === "space.new") H.spaces.push({ id: "sp1", name: args.name, tabs: [{ id: "t1", name: args.tab, named: true }] });
  };
  view.coordinator("fw", cx);
  await settled();
  view.live = [{ id: "s1", tab: "t1", space: "sp1", cwd: join(tmp, ".herdr/coordinators/fw"), agent: "claude" }];
  view.claimPending();
  assert.equal(view.store.records.s1.coordinates, "fw");
  assert.equal(view.store.records.s1.name, t("en", "sidebar.coordinator"));
  assert.deepEqual(H.shared["patchbay.pending"], []);
});

test("the world menu offers «Координатор» right after «Новый проект здесь»", () => {
  view.menu({ kind: "world", id: "fw" });
  const items = H.opened.at(-1).props.items;
  assert.equal(items[items.indexOf("newProject") + 1], "coordinator");
});

const eventCx = { stop_propagation() {}, notify() {} };
const drawWorlds = (ui, log) => {
  reset();
  const worlds = buildSidebar([coord("c", 5, "t1")], CONFIG, null);
  const handlers = new Proxy({}, { get: (_t, k) => (...a) => { log.push([k, ...a.filter((x) => x !== eventCx)]); } });
  worldsView(sidebarCtx({ worlds, pinned: [] }, { now: 10, ...ui }, tokens(true), "ru", handlers));
  return worlds;
};

test("pointing at a coordinator's light asks for its card with the head row's place, so the card opens beside the panel", () => {
  const log = [];
  const worlds = drawWorlds({ over: "s:c" }, log);
  const c = worlds[0].coordinators[0];
  const e = { local_position: { x: 4, y: 2 }, position: { x: 10, y: 40 }, bounds: { width: 220, height: 30 } };
  state.on["pb-w-fw"].on_mouse_move(e, eventCx);
  assert.deepEqual(log.filter(([name]) => name === "peek"), [["peek", { sessionId: c.id, name: c.name, state: c.state }, e]]);
  const quiet = [];
  drawWorlds({}, quiet);
  state.on["pb-w-fw"].on_mouse_move(e, eventCx);
  assert.equal(quiet.some(([name]) => name === "peek"), false);
});

test("leaving a coordinator's light over the world head restores the head's over key, so its «⋯» does not stay hidden until a re-enter", () => {
  const log = [];
  drawWorlds({ over: null }, log);
  const e = { local_position: { x: 4, y: 2 }, position: { x: 10, y: 40 }, bounds: { width: 220, height: 30 } };
  state.on["pb-w-fw"].on_mouse_move(e, eventCx);
  assert.deepEqual(log.filter(([name]) => name === "over"), [["over", "w:fw", true]]);
  const onLight = [];
  drawWorlds({ over: "s:c" }, onLight);
  state.on["pb-w-fw"].on_mouse_move(e, eventCx);
  assert.ok(onLight.some(([name]) => name === "peek"));
  assert.equal(onLight.some(([name]) => name === "over"), false);
});

test("the light opens its coordinator on a click and its menu on a right click", () => {
  const log = [];
  const worlds = drawWorlds({}, log);
  const c = worlds[0].coordinators[0];
  state.clicks["pb-lead-c"]({}, eventCx);
  assert.deepEqual(log.at(-1), ["open", c]);
  state.mouse["pb-lead-c"].right({}, eventCx);
  assert.deepEqual(log.at(-1), ["menu", c]);
  state.on["pb-lead-c"].on_hover(true, eventCx);
  assert.deepEqual(log.at(-1), ["over", "s:c", true]);
});


test("coordinator: an agent that is not installed starts nothing and says so", async () => {
  view.config = { ...CONFIG, coordinator: { agent: "antigravity", agentChosen: true } };
  await view.startCoordinator(CONFIG.worlds[0]);
  assert.deepEqual(H.notified, [{ title: t("en", "newnow.noAgent", { agent: "antigravity" }), level: "warning" }]);
  assert.deepEqual(H.runs, []);
  assert.deepEqual(H.execs, []);
  assert.equal(H.shared["patchbay.pending"], undefined);
});

test("coordinator: with no agent chosen it starts on one that is installed, and says what to install when none is", async () => {
  view.config = parseConfig(JSON.stringify({ worlds: CONFIG.worlds }), "/h");
  H.programs.length = 0;
  H.programs.push({ key: "opencode", run: ["opencode"], installed: true });
  await view.startCoordinator(CONFIG.worlds[0]);
  assert.equal(H.runs[0][1].argv[0], "opencode");
  H.programs.length = 0;
  await view.startCoordinator(CONFIG.worlds[0]);
  assert.deepEqual(H.notified.at(-1), { title: t("en", "newnow.noAgents"), level: "warning" });
  assert.equal(H.runs.length, 1);
});

test("coordinator: the saved agent launches with its own flags and settings-shaped role and pending view", async () => {
  view.config = parseConfig(JSON.stringify({ worlds: CONFIG.worlds, defaultAgent: "claude",
    coordinator: { agent: "pi", limit: 10, typeInto: false }, sessionStarts: { limit: 2 } }), "/h");
  H.programs.push({ key: "pi", run: ["pi"], installed: true });
  await view.startCoordinator(CONFIG.worlds[0]);
  assert.deepEqual(H.runs[0][1].argv, ["pi", "--name", "Coordinator"]);
  const role = readFileSync(join(tmp, ".herdr/coordinators/fw/AGENTS.md"), "utf8");
  assert.ok(role.includes("at most 2 of the sessions\n  you started work at once"));
  assert.ok(role.includes("Never write to another session"));
  assert.equal(H.shared["patchbay.pending"].at(-1).view, "chat");
});

function restartable(turn = "idle") {
  const old = { ...coord("s1", 1, "t1"), state: turn, program: { key: "claude" } };
  view = sidebarView({ ...CONFIG, coordinator: { ...CONFIG.coordinator, agent: "opencode" } });
  view.listed = () => [old];
  view.live = [{ id: "s1", tab: "t1", address: "a1" }];
  view.sessions = () => [old];
  H.programs = [{ key: "opencode", name: "OpenCode", run: ["opencode"], installed: true }];
  onSleep = null;
  return old;
}

const appears = (old) => () => { view.sessions = () => [old, coord("s2", 2, "t2")]; };
const ran = () => H.runs.map(([name]) => name);
const said = (key) => H.notified.at(-1)?.title === t("en", key);

test("a coordinator running another agent than the chosen one is offered a restart: the new one starts and lives, then the old one is closed", async () => {
  const old = restartable();
  const atClose = [];
  onSleep = () => { atClose.push(ran().includes("tab.close")); appears(old)(); };
  view.restartCoordinator("s1", cx);
  await settled();
  assert.deepEqual(atClose, [false], "nothing is closed while the new one is still on its way");
  assert.deepEqual(ran(), ["space.new", "tab.close"]);
  assert.equal(H.shared["patchbay.finish.done"].id, "s1");
  assert.equal(restartItem(old, "opencode"), "restartCoordinator");
  assert.equal(restartItem(old, "claude"), null);
  assert.equal(restartItem({ id: "s2", program: { key: "claude" } }, "opencode"), null);
});

test("the world menu restarts its coordinator by the world", async () => {
  const old = restartable();
  onSleep = appears(old);
  view.restartCoordinator(old.coordinates, cx);
  await settled();
  assert.deepEqual(ran(), ["space.new", "tab.close"]);
});

test("a second press while the first restart runs starts nothing more, and neither does the Coordinator button", async () => {
  const old = restartable();
  onSleep = appears(old);
  view.restartCoordinator("s1", cx);
  view.restartCoordinator("s1", cx);
  view.listed = () => [];
  view.sessions = () => [];
  view.coordinator("fw", cx);
  view.sessions = () => [old];
  view.listed = () => [old];
  await settled();
  assert.equal(ran().filter((name) => name === "space.new").length, 1);
});

test("the old coordinator stays when the new one never appears, and the person is told", async () => {
  restartable();
  view.restartCoordinator("s1", cx);
  await settled();
  assert.deepEqual(ran(), ["space.new"]);
  assert.ok(said("coordinator.restart.noNew"));
});

test("a coordinator in the middle of a turn, waiting for an answer or on a clean slate is not restarted", async () => {
  for (const turn of ["working", "waiting"]) {
    restartable(turn);
    view.restartCoordinator("s1", cx);
    await settled();
    assert.ok(said("coordinator.restart.busy"), turn);
  }
  restartable();
  view.cleanSlates = new Map([["a1", {}]]);
  view.restartCoordinator("s1", cx);
  await settled();
  assert.ok(said("coordinator.restart.busy"));
  assert.deepEqual(ran(), []);
});

test("a turn that began while the new one was starting keeps the old coordinator open", async () => {
  const old = restartable();
  onSleep = () => { old.state = "working"; appears(old)(); };
  view.restartCoordinator("s1", cx);
  await settled();
  assert.deepEqual(ran(), ["space.new"]);
  assert.ok(said("coordinator.restart.kept"));
});

test("a new coordinator that came too late is taken on the next press: the old one is closed and no third tab opens", async () => {
  const old = restartable();
  view.restartCoordinator("s1", cx);
  await settled();
  assert.ok(said("coordinator.restart.noNew"));
  const late = { ...coord("s2", 2, "t2"), program: { key: "opencode" } };
  view.store = { version: 1, records: { s1: { firstSeenAt: 100 }, s2: { firstSeenAt: 200 } } };
  view.sessions = () => [late, old];
  view.listed = () => [late, old];
  view.restartCoordinator(old.coordinates, cx);
  await settled();
  assert.deepEqual(ran(), ["space.new", "tab.close"]);
  assert.equal(H.shared["patchbay.finish.done"].id, "s1");
});

test("with the same agent the late one is told from the old by when it appeared, not by which spoke last", async () => {
  const old = { ...restartable(), program: { key: "opencode" }, lastAt: 9 };
  const late = { ...coord("s2", 2, "t2"), program: { key: "opencode" } };
  view.store = { version: 1, records: { s1: { firstSeenAt: 100 }, s2: { firstSeenAt: 200 } } };
  view.sessions = () => [old, late];
  view.listed = () => [late, old];
  view.restartCoordinator(old.coordinates, cx);
  await settled();
  assert.deepEqual(ran(), ["tab.close"]);
  assert.equal(H.shared["patchbay.finish.done"].id, "s1");
});

test("while the new coordinator's tab is still waiting for its agent, another press opens nothing", async () => {
  restartable();
  view.restartCoordinator("s1", cx);
  await settled();
  H.spaces = [{ id: "sp", tabs: [{ id: "t9" }] }];
  H.shared["patchbay.pending"] = [{ at: Date.now(), coordinates: "fw", tab: "t9", view: "chat" }];
  view.restartCoordinator("s1", cx);
  await settled();
  assert.equal(ran().filter((name) => name === "space.new").length, 1);
  assert.ok(said("coordinator.restart.noNew"));
});

test("when the new agent cannot start, the running coordinator stays", async () => {
  view.listed = () => [{ ...coord("s1", 1, "t1"), program: { key: "claude" } }];
  H.programs = [];
  view.restartCoordinator("s1", cx);
  await settled();
  assert.deepEqual(H.runs, []);
});
