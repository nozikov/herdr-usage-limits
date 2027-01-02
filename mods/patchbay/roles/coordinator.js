import { home, knownAgents, notify, shared } from "herdr";
import { spaces } from "./now.js";
import { blockedCoordinator } from "../lib/parked.js";
import { HeldSet } from "../lib/hold.js";
import { t } from "../lib/i18n.js";
import { coordinatorsOf, coordinatorFiles, coordinatorFolder, NOTES_START } from "../lib/coordinator.js";
import { NOTES_INDEX } from "../lib/notebook.js";
import { coordinatorLaunch } from "../lib/coordinator-launch.js";
import { UNCLAIMED_PENDING_MS, installedProgram, ownNewTab } from "../lib/new-session.js";
import { permitsFor } from "../lib/coordinator-permits.js";
import { noteMoved, writeCoordinatorFiles } from "../io.js";
import { memoryIsOff } from "./coordinator-memory.js";
import { openTab, pushPending } from "./new-create.js";
import { PENDING } from "./shared.js";
import { showTab } from "./open-tab.js";
import { closeSession } from "./finish.js";
import { finishSession } from "./session-menu.js";
import { missingAgentKey, withCoordinatorAgent } from "../lib/agent-pick.js";

const START_HELD_MS = 180000;
const APPEAR_WAIT_MS = 45000;
const APPEAR_POLL_MS = 1000;

const startingOf = (view) => (view.coordinatorStarting ??= new HeldSet(START_HELD_MS));

const midway = (view, session) => ["working", "waiting"].includes(session.state)
  || Boolean(view.cleanSlates?.has(view.live.find((x) => x.id === session.id)?.address));

const warnOf = (view, key) => notify({ title: t(view.config.language, key), level: "warning" });

async function appeared(view, worldId, known, cx) {
  for (let waited = 0; waited < APPEAR_WAIT_MS; waited += APPEAR_POLL_MS) {
    await cx.sleep(APPEAR_POLL_MS);
    if (coordinatorsOf(view.sessions(), worldId).some((x) => !known.has(x.id))) return true;
  }
  return false;
}

function pendingOf(worldId) {
  const pending = shared(PENDING);
  return (Array.isArray(pending) ? pending : []).filter((e) => e?.coordinates === worldId && Date.now() - e.at < UNCLAIMED_PENDING_MS);
}
const tabsNow = () => spaces().flatMap((s) => s.tabs ?? []);

function tabOfStart(entry) {
  const tabs = tabsNow();
  return entry.tab ? tabs.find((tab) => tab.id === entry.tab) : ownNewTab(tabs, new Set(entry.before ?? []), entry.tabName);
}

function pendingStart(worldId, entries = pendingOf(worldId)) {
  for (const entry of entries) {
    const tab = tabOfStart(entry);
    if (tab) return { ...entry, tab: tab.id };
  }
  return null;
}

const isBeingOpened = (worldId, entries = pendingOf(worldId)) => entries.some((entry) => !entry.tab);

export function startingLead(view, worldId) {
  const entries = pendingOf(worldId), hasTab = Boolean(pendingStart(worldId, entries));
  return { starting: hasTab || startingOf(view).has(worldId) || isBeingOpened(worldId, entries), hasTab };
}

function latestStart(view, worldId) {
  const runs = (view.coordinatorRuns ??= new Map()), mine = Symbol(worldId);
  runs.set(worldId, mine);
  return () => runs.get(worldId) === mine;
}

const bornAt = (view, id) => view.store?.records?.[id]?.firstSeenAt ?? 0;

const replacedAlready = (view, worldId, id) => coordinatorsOf(view.sessions(), worldId)
  .some((x) => x.program?.key === view.config.coordinator.agent && bornAt(view, x.id) > bornAt(view, id));

async function startedAnew(view, world, id, cx) {
  if (replacedAlready(view, world.id, id)) return true;
  const known = new Set([id, ...coordinatorsOf(view.sessions(), world.id).map((x) => x.id)]);
  if (!pendingStart(world.id) && !(await view.startCoordinator(world))) return false;
  const there = await appeared(view, world.id, known, cx);
  if (!there) warnOf(view, "coordinator.restart.noNew");
  return there;
}

async function replaceCoordinator(view, world, id, cx) {
  if (!(await startedAnew(view, world, id, cx))) return;
  const old = view.listed().find((x) => x.id === id);
  if (!old) return;
  if (midway(view, old)) { warnOf(view, "coordinator.restart.kept"); return; }
  closeSession({ session: finishSession(view, id, old) });
}

export function toReplace(view, worldId) {
  const mine = view.listed().filter((x) => x.coordinates === worldId);
  return mine.find((x) => x.program?.key !== view.config?.coordinator?.agent)
    ?? mine.sort((a, b) => bornAt(view, a.id) - bornAt(view, b.id))[0];
}

async function wroteFiles(lang, folder, texts) {
  const files = await writeCoordinatorFiles(folder, texts, { path: NOTES_INDEX, text: NOTES_START });
  if (!files.ok) notify({ title: t(lang, "coordinator.failed", { error: files.error }), level: "error" });
  else if (files.kept) notify({ title: t(lang, "coordinator.settingsKept", { files: files.kept.join(", ") }), level: "info" });
  return files;
}

export const coordinatorMethods = {
  coordinator(worldId, cx) {
    if (!this.config) return;
    const world = this.config.worlds.find((w) => w.id === worldId);
    if (!world) return;
    const live = coordinatorsOf(this.sessions(), worldId);
    if (live.length) {
      this.open(live[0]);
      return;
    }
    const stopped = this.listed().find((s) => s.asleep && s.coordinates === worldId);
    if (stopped) {
      this.open(stopped, cx);
      return;
    }
    const blocked = blockedCoordinator(this.store, this.sessions().map((s) => s.id), this.config, worldId);
    if (blocked) {
      this.open(blocked, cx);
      return;
    }
    const waiting = pendingStart(worldId);
    if (waiting) {
      showTab(waiting.tab, waiting.view);
      return;
    }
    const starting = startingOf(this);
    if (starting.has(worldId) || isBeingOpened(worldId)) return;
    starting.add(worldId);
    cx.notify();
    cx.spawn(async (cx) => {
      try { await this.startCoordinator(world); }
      finally { starting.delete(worldId); cx.notify(); }
    });
  },

  restartCoordinator(id, cx) {
    const old = this.listed().find((x) => x.id === id) ?? toReplace(this, id);
    const world = this.config?.worlds.find((w) => w.id === old?.coordinates);
    if (!world || startingOf(this).has(world.id)) return;
    if (midway(this, old)) { warnOf(this, "coordinator.restart.busy"); return; }
    startingOf(this).add(world.id);
    cx.spawn(async (cx) => {
      try { await replaceCoordinator(this, world, old.id, cx); }
      finally { startingOf(this).delete(world.id); }
    });
  },

  async startCoordinator(world) {
    const lang = this.config.language, isLatest = latestStart(this, world.id);
    let programs;
    try { programs = await knownAgents(); } catch (error) {
      console.log(`patchbay: coordinator: knownAgents failed: ${error?.message ?? error}`);
      notify({ title: t(lang, "newnow.agentsFailed"), level: "error" });
      return false;
    }
    const config = withCoordinatorAgent(this.config, programs);
    const co = config.coordinator;
    const program = installedProgram(programs, co.agent);
    if (!program) {
      notify({ title: t(lang, missingAgentKey(programs), { agent: co.agent }), level: "warning" });
      return false;
    }
    const worldName = world.name || world.id;
    const folder = coordinatorFolder(home(), world.id);
    const permits = permitsFor(config.access, world, folder, home());
    const files = await wroteFiles(lang, folder, coordinatorFiles(worldName, co, config.sessionStarts, permits));
    if (!files.ok) return false;
    if (files.began) noteMoved(world.id, Date.now());
    const launch = coordinatorLaunch({ config, world, program, spaceList: spaces(),
      memoryOff: files.began || await memoryIsOff(world.id), name: t(lang, "sidebar.coordinator"), label: t(lang, "coordinator.space", { world: worldName }), folder });
    if (!isLatest() || pendingOf(world.id).length) return false;
    const { where } = openTab(launch.command, launch.args, launch.record.view);
    pushPending({ at: Date.now(), ...launch.record, ...where });
    return true;
  },
};
