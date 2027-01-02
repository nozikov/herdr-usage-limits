import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { hostClock } from "./stubs/host-clock.mjs";
import { execShellAtOnce, slateHome } from "./slate-kit.mjs";
import { t } from "../lib/i18n.js";
import { parseConfig } from "../lib/config.js";
import { CLEAN_POLL_MS } from "../lib/clean-slate.js";
import { coordinatorRole } from "../lib/coordinator-role.js";
import { PERMITS_FILE, coordinatorPermits } from "../lib/coordinator-permits.js";
import { CLEAN_SLATE_FIRST, CLEAN_SLATE_NOTE, NOTEBOOK_READY, ROLE_UPDATED } from "../lib/clean-slate-texts.js";
import { ownerWrote } from "../lib/owner-words.js";

const { default: Patchbay } = await import("../main.js");

const NOW = Date.UTC(2026, 11, 30, 10);
const ok = { code: 0, stdout: "", stderr: "" };
const OLD_ROLE = "# World coordinator, as an older Patchbay wrote it\n";
const NOTES = "# Notebook\n- contract: notes/api.md\n";
const home = slateHome(), { folder } = home;
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());

const realExec = async (command, args) => execShellAtOnce(command, args);
const configOf = (over = {}, name = "Eastley") => ({ ...parseConfig(JSON.stringify({ version: 1, ...over,
  worlds: [{ id: "fw", name, hue: 250, projects: [{ id: "backend", name: "backend", folder: "/w/backend" }] }] }), "/h"), language: "en" });

let clock, view, session, running, roleAtClear;
const at = (name) => join(folder, name);
const role = () => readFileSync(at("AGENTS.md"), "utf8");
const sent = () => H.hcs.filter(([verb]) => verb === "send").map((args) => args.at(-1));
const titles = () => H.notified.map((n) => n.title);

beforeEach(() => {
  mock.timers.setTime(NOW);
  resetHost(home.begin());
  writeFileSync(at("AGENTS.md"), OLD_ROLE);
  writeFileSync(at("notes/index.md"), NOTES);
  running = [];
  H.exec = (command, args) => {
    const work = realExec(command, args);
    running.push(work);
    return work;
  };
  clock = hostClock();
  session = { id: "c1", agent: "claude", address: "t1", name: "C", state: "idle", coordinates: "fw", closed: false };
  roleAtClear = null;
  H.hcResult = (args) => {
    if (["/clear", "/new"].includes(args.at(-1))) {
      roleAtClear = role();
      session = { ...session, id: `${session.id}-next` };
    }
    return ok;
  };
  const facts = () => ({ lastAssistantText: NOTEBOOK_READY, lastAssistantAt: Date.now() + 1, lastUserAt: 0 });
  view = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: configOf(), pidsOk: true,
    store: { version: 1, records: {} }, cleanSlates: new Map(), sessions: () => [session], request() {}, publish() {},
    logs: { get: () => ({ facts: facts() }) } });
});

async function settleFiles() {
  await clock.settle();
  await Promise.all(running);
  await clock.settle();
}

async function slate() {
  const { id } = session;
  view.cleanSlate(id, clock.cx);
  await clock.settle();
  view.store.records[id] = { finishedAt: Date.now() + 1 };
  await clock.advance(CLEAN_POLL_MS);
  await settleFiles();
  await clock.advance(CLEAN_POLL_MS * 2);
  await clock.settle();
}

test("the role is rewritten before the new conversation begins, and its first message says so", async () => {
  await slate();
  assert.equal(roleAtClear, coordinatorRole("Eastley", view.config.coordinator, view.config.sessionStarts));
  assert.deepEqual(sent(), [CLEAN_SLATE_NOTE, "/clear", `${CLEAN_SLATE_FIRST} ${ROLE_UPDATED}`]);
});

test("a role that did not change is not mentioned", async () => {
  writeFileSync(at("AGENTS.md"), coordinatorRole("Eastley", view.config.coordinator, view.config.sessionStarts));
  await slate();
  assert.equal(sent().at(-1), CLEAN_SLATE_FIRST);
});

test("Pi's clean slate gets the current role too", async () => {
  session.agent = "pi";
  await slate();
  assert.notEqual(roleAtClear, OLD_ROLE);
  assert.equal(sent()[1], "/new");
});

test("a renamed world and the settings of today are in the role, whichever agent the settings name now", async () => {
  view.config = configOf({ coordinator: { agent: "codex", typeInto: false }, sessionStarts: { on: false } }, "Westley");
  await slate();
  assert.equal(roleAtClear, coordinatorRole("Westley", { typeInto: false }, { on: false }));
  assert.equal(sent()[1], "/clear");
});

test("the notebook is never touched: neither a written one nor a missing one", async () => {
  writeFileSync(at("notes/api.md"), "GET /things\n");
  await slate();
  assert.equal(readFileSync(at("notes/index.md"), "utf8"), NOTES);
  assert.deepEqual(readdirSync(at("notes")).sort(), ["api.md", "archive", "index.md"]);
  rmSync(at("notes"), { recursive: true });
  await slate();
  assert.deepEqual(readdirSync(at("notes")), ["archive"]);
});

test("the person's own .claude/settings.json stays as it is, and the person is told that the bans go by it", async () => {
  mkdirSync(at(".claude"));
  writeFileSync(at(PERMITS_FILE), '{"permissions":{}}');
  await slate();
  assert.equal(readFileSync(at(PERMITS_FILE), "utf8"), '{"permissions":{}}');
  assert.notEqual(roleAtClear, OLD_ROLE);
  assert.deepEqual(titles().filter((title) => title.includes(PERMITS_FILE)), [t("en", "coordinator.settingsKept", { files: PERMITS_FILE })]);
});

test("with access on ask the permission list is the one a start would write", async () => {
  view.config = configOf({ access: "ask" });
  await slate();
  assert.equal(readFileSync(at(PERMITS_FILE), "utf8"), coordinatorPermits(view.config.worlds[0], folder, H.home));
});

test("with full access a list written earlier stays: the running agent may still ask by it, and without it would stop at patchbay-state", async () => {
  view.config = configOf({ access: "ask" });
  await slate();
  const list = readFileSync(at(PERMITS_FILE), "utf8");
  view.config = configOf({ access: "full" });
  await slate();
  assert.equal(readFileSync(at(PERMITS_FILE), "utf8"), list);
});

test("a list written before the ban gets it with a clean slate, though access is full by now", async () => {
  view.config = configOf({ access: "ask" });
  await slate();
  const before = readFileSync(at(PERMITS_FILE), "utf8").replace('"Bash(hc get)"', '"Bash(hc send)",\n      "Bash(hc get)"').replace(/ +"Bash\(hc send \*\)",\n/, "");
  for (const name of [PERMITS_FILE, `${PERMITS_FILE}.patchbay`]) writeFileSync(at(name), before);
  view.config = configOf({ access: "full" });
  await slate();
  const { allow, ask, deny } = JSON.parse(readFileSync(at(PERMITS_FILE), "utf8")).permissions;
  assert.ok(deny.includes("Bash(hc send *)") && !allow.includes("Bash(hc send)") && ask.length > 0);
});

test("a role that cannot be written does not stop the clean slate: the old one stays and the owner is told once", async (run) => {
  run.mock.method(console, "log", () => {});
  const work = H.exec, full = { code: 1, stdout: "", stderr: "No space left on device" };
  H.exec = async (command, args) => (args.includes("AGENTS.md") ? full : work(command, args));
  await slate();
  assert.equal(roleAtClear, OLD_ROLE);
  assert.equal(sent().at(-1), CLEAN_SLATE_FIRST);
  const old = H.notified.filter(({ title }) => title === t("en", "cleanSlate.oldRole", { world: "Eastley" }));
  assert.deepEqual(old.map((n) => [n.level, n.body]), [["warning", t("en", "cleanSlate.oldRole.body", { error: "No space left on device" })]]);
  assert.equal(titles().at(-1), t("en", "cleanSlate.done", { world: "Eastley" }));
});

test("the owner's words that came while the role was being written stop the clean slate before it asks anything, and the next clean slate still tells of the new role", async () => {
  const write = H.exec;
  H.exec = async (...args) => {
    const result = await write(...args);
    H.shared["patchbay.chat.wrote"] = { t1: Date.now() };
    return result;
  };
  await slate();
  assert.deepEqual(sent(), []);
  H.exec = write;
  mock.timers.setTime(NOW + 60000);
  await slate();
  assert.equal(sent().at(-1), `${CLEAN_SLATE_FIRST} ${ROLE_UPDATED}`);
});

test("the news of the role is Patchbay's own message, not the owner's", () => {
  assert.equal(ownerWrote(`${CLEAN_SLATE_FIRST} ${ROLE_UPDATED}`), false);
});
