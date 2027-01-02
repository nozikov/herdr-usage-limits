import { nextCommand, setShared, shared, knownAgents, notify, settings } from "herdr";
import { focused, spaces, layout } from "./now.js";
import { pulse, lookOnRedraw, ALWAYS } from "./pulse.js";
import { projectForCwd } from "../lib/config.js";
import { newNowArgs, currentRow, sessionRows, isStale, coldSessions, coldNext } from "../lib/jump.js";
import { placeTab } from "../lib/new-session.js";
import { findNode } from "../lib/narrow.js";
import { viewOfNew } from "../lib/view.js";
import { SESSIONS_TAB } from "../lib/parked.js";
import { editConfig } from "../lib/json-edit.js";
import { t } from "../lib/i18n.js";
import { editHerdrSettings, flippedAppearance } from "../lib/settings.js";
import { readStore, pidSessions, takeNarrowFake, takeSettingsTest, saveConfig, saveHerdrSettings } from "../io.js";
import {
  SAFETY, ROWS, CMD, DEBUG, OPENING, WINDOW_WIDTH, IDEAS_ACT, IDEA_DONE, TASKS_REQ, NEW_REQ, TASKS_START,
  SETTINGS_REQ, IDEAS_REQ, VIEW_ACT, HISTORY_REQ, HISTORY_START, GIT_REQ, SIDE_ACTS,
} from "./shared.js";
import { newRequest } from "./keys-open.js";
import { openTab } from "./new-create.js";
import { showTab } from "./open-tab.js";
import { askRetry } from "./update.js";
import { sideInit } from "./side-acts.js";
import { defaultAgentFor, missingAgentKey } from "../lib/agent-pick.js";

const ACT_OF_COMMAND = new Map([
  ["next", (view) => view.keysNext()],
  ["back", (view) => view.keysVisit(-1)],
  ["forward", (view) => view.keysVisit(1)],
  ["find", (view) => view.openFind(null)],
  ["jump", (view) => view.openFind("sessions")],
  ["new-now", (view, cx) => view.newNow(cx)],
  ["new", (view) => view.keysNew()],
  ["view", (view, cx) => view.keysView(cx)],
  ["settings", (view) => view.openSettings(null)],
  ["tasks", (view) => view.openTasks("board")],
  ["sessions", (view) => view.openTasks(SESSIONS_TAB)],
  ["side", (view, cx) => view.side(cx)],
  ["side-new", (view, cx) => view.sideNew(cx)],
  ["ideas", (view) => view.openIdeas()],
  ["git", (view) => view.openGit(view.focusedProjectId())],
  ["history", (view) => view.openHistory(null, view.focusedProjectId())],
  ["update-retry", () => askRetry()],
  ["theme", (view, cx) => flipTheme(view, cx)],
]);

function flipTheme(view, cx) {
  const appearance = flippedAppearance(settings()?.dark);
  cx.spawn(async () => {
    const r = await saveHerdrSettings((raw) => editHerdrSettings(raw, { appearance }));
    if (r.ok) return;
    notify({ title: t(view.config?.language ?? "en", "theme.failed", { error: r.error }), level: "error" });
  });
}

function keysState(view) {
  view.knownKeys = new Set();
  view.config = null;
  view.store = null;
  view.pids = {};
  view.keysStart = Date.now();
  view.findId = null;
  view.newId = null;
  view.settingsId = null;
  view.tasksId = null;
  view.ideasId = null;
  view.historyId = null;
  view.gitId = null;
}

export const since = (key) => shared(key)?.at ?? 0;

function keysMarks(view) {
  view.ideasActAt = since(IDEAS_ACT);
  view.ideaDoneAt = since(IDEA_DONE);
  view.tasksOpenAt = since(TASKS_REQ);
  view.newReqAt = since(NEW_REQ);
  view.tasksStartAt = since(TASKS_START);
  view.settingsReqAt = since(SETTINGS_REQ);
  view.ideasReqAt = since(IDEAS_REQ);
  view.viewAt = since(VIEW_ACT);
  view.openingAt = since(OPENING);
  view.historyReqAt = since(HISTORY_REQ);
  view.gitReqAt = since(GIT_REQ);
  view.historyStartAt = since(HISTORY_START);
}

function keysViews(view) {
  view.views = new Map();
  view.unsaved = new Map();
  view.viewTab = undefined;
  view.opened = new Map();
  view.keysReady = false;
  view.viewDebug = null;
  view.published = {};
}

const sideActsStamp = () => {
  const acts = shared(SIDE_ACTS)?.acts;
  return Array.isArray(acts) ? `${acts.length}:${acts.at(-1)?.at ?? ""}` : "";
};
const viewSign = (view) => (view.unsaved.size ? ALWAYS : `${focused()?.tab ?? ""}|${shared(VIEW_ACT)?.at ?? ""}`);
const narrowSign = () => `${shared(WINDOW_WIDTH)?.at ?? ""}`;
const sideBusy = (view) => Boolean(view.sideStarting?.size || view.sideEdits?.length);
const sideSign = (view) => (sideBusy(view) ? ALWAYS : `${focused()?.tab ?? ""}|${sideActsStamp()}`);

const keysPulse = pulse("keys", [
  { name: "view", step: (view) => view.viewTick(), sign: viewSign },
  { name: "narrow", step: (view) => view.narrowTick(), sign: narrowSign },
  { name: "new request", step: (view) => newRequest(view) },
  { name: "settings request", step: (view) => view.settingsRequestTick() },
  { name: "tasks request", step: (view) => view.tasksRequestTick() },
  { name: "ideas request", step: (view) => view.ideasRequestTick() },
  { name: "history request", step: (view) => view.historyRequestTick() },
  { name: "git request", step: (view) => view.gitRequestTick() },
  { name: "history start", step: (view, cx) => view.historyStartTick(cx) },
  { name: "tasks start", step: (view) => view.tasksStartTick() },
  { name: "tasks", step: (view, cx) => view.tasksTick(cx) },
  { name: "side", step: (view, cx) => view.sideTick(cx), sign: sideSign },
  { name: "ideas acts", step: (view, cx) => view.ideasActTick(cx) },
  { name: "owner verdicts", step: (view, cx) => view.verdictsTick(cx) },
  { name: "queue acts", step: (view, cx) => view.queueActsTick(cx) },
  { name: "visits", step: (view) => view.visitsTick() },
  { name: "config", step: (view, cx) => view.configTick(cx) },
]);

const STORE_FOR_DEFAULTS_EVERY_MS = 300000;

const sidebarListsSessions = (view) => !isStale(shared(ROWS), view.keysStart);

async function readOwnCopies(view, now) {
  const cold = !sidebarListsSessions(view);
  if (cold || now - view.storeReadAt >= STORE_FOR_DEFAULTS_EVERY_MS) {
    view.storeReadAt = now;
    try { view.store = await readStore(); } catch {}
  }
  if (!cold) return;
  try { view.pids = await pidSessions(); } catch {}
}

function keysLoad(view, readConfig, cx) {
  view.storeReadAt = -STORE_FOR_DEFAULTS_EVERY_MS;
  const load = (cx) => cx.spawn(async () => {
    await readConfig(cx);
    await readOwnCopies(view, Date.now());
    view.keysReady = true;
  });
  load(cx);
  cx.timer.every(SAFETY, (cx) => load(cx));
}

async function debugCommand(view, c) {
  if (c === "narrow-test") {
    const fake = await takeNarrowFake();
    if (fake?.clear) setShared(WINDOW_WIDTH, null);
    else if (fake) { view.fakeAt = Date.now(); setShared(WINDOW_WIDTH, { width: fake.width, at: view.fakeAt, fake: true }); }
  } else if (c === "settings-test") {
    const edit = await takeSettingsTest();
    if (edit) await saveConfig((raw) => editConfig(raw, edit.path, edit.value));
  }
}

function commandLoop(view) {
  return async (cx) => {
    for (;;) {
      const c = await nextCommand();
      await cx.sleep(0);
      const act = ACT_OF_COMMAND.get(c);
      cx.spawn(async (cx) => {
        if (act) act(view, cx);
        else if (DEBUG) await debugCommand(view, c);
      });
    }
  };
}

export const keysMethods = {
  initKeys(cx) {
    keysState(this);
    keysMarks(this);
    keysViews(this);
    this.initTasks(cx);
    this.initIdeas(cx);
    this.initAgentAsks(cx);
    this.initSecretAsks(cx);
    sideInit(this, cx);
    this.narrowLast = { at: shared(WINDOW_WIDTH)?.at ?? null, hidden: Boolean(findNode(layout(), "sidebar")?.hidden) };
    this.fakeAt = null;
    const readConfig = this.followConfig(cx, (cx) => this.keysConfigRead(cx), { ownTimer: false });
    lookOnRedraw(this, cx, keysPulse);
    keysLoad(this, readConfig, cx);
    cx.spawn(commandLoop(this));
  },

  async keysConfigRead(cx) {
    await this.loadKnown();
    this.tasksConfigRead(cx);
  },

  keysRows() {
    const published = shared(ROWS);
    if (!isStale(published, this.keysStart)) return { rows: published.rows, sessions: null };
    const live = this.snapshot();
    const sessions = coldSessions(live, this.store, this.config, Date.now());
    return { rows: sessionRows(sessions, live, this.config), sessions };
  },

  keysNext() {
    if (!this.config) return;
    const { rows, sessions } = this.keysRows();
    if (!sessions) { setShared(CMD, { name: "next", at: Date.now() }); return; }
    const target = coldNext(sessions, this.config, currentRow(rows, focused())?.id ?? null);
    if (target?.tab) showTab(target.tab, this.viewFor(target.tab));
  },

  shownRow(f) {
    return this.config ? currentRow(this.keysRows().rows, f) : null;
  },

  newNow(cx) {
    const config = this.config;
    if (!config) return;
    const f = focused();
    const session = currentRow(this.keysRows().rows, f);
    const machine = spaces().find((s) => s.id === f?.space)?.machine ?? null;
    cx.spawn(async () => {
      let programs;
      try { programs = await knownAgents(machine ? { on: machine } : undefined); } catch (e) {
        console.log(`patchbay: new-now: knownAgents failed: ${e?.message ?? e}`);
        notify({ title: t(config.language, "newnow.agentsFailed"), level: "error" });
        return;
      }
      const args = newNowArgs(config, session, f, programs);
      if (!args) {
        notify({ title: t(config.language, missingAgentKey(programs), { agent: config.defaultAgent }), level: "warning" });
        return;
      }
      const projectId = session?.projectId ?? projectForCwd(config, f?.cwd)?.projectId ?? null;
      const place = machine ? { command: "tab.new", args } : placeTab(spaces(), config, projectId, args);
      openTab(place.command, place.args, viewOfNew(defaultAgentFor(config, programs), null, config.chat?.defaultView));
    });
  },

  focusedProjectId() {
    if (!this.config) return null;
    const f = focused();
    return currentRow(this.keysRows().rows, f)?.projectId ?? projectForCwd(this.config, f?.cwd)?.projectId ?? null;
  },

  keysNew() {
    if (!this.config) return;
    this.openNew(this.focusedProjectId());
  },
};
