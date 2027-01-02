import { openOverlay, setShared, settings, shared } from "herdr";
import { goesToSession, isAbout } from "../lib/owner-asks.js";
import { terminals, agents, run } from "./now.js";
import { toReplace } from "./coordinator.js";
import { chosenCoordinatorAgent } from "../lib/agent-pick.js";
import { postQueueAct } from "./start-queue.js";
import { queueMenu, queuedRow } from "../lib/queue-view.js";
import { showRuns } from "./open-tab.js";
import { underRoots } from "../lib/tree.js";
import { shellClose } from "../lib/live.js";
import { levelOf } from "../lib/priority.js";
import { pin, unpin, moveTo, setPriority, markUnread, markRead } from "../lib/store.js";
import { park, unpark, addNote } from "../lib/parked-store.js";
import { leftAsleep, parkedWhileAsleep } from "../lib/asleep-store.js";
import { sleepItem } from "../lib/sleep-rules.js";
import { MENU, menuItems, moveRows, menuHeight, unreadItem, parkItem, placeItems, restartItem } from "../lib/menu.js";
import { cleanSlateOffered } from "../lib/coordinator.js";
import { isDark } from "../lib/tokens.js";
import { subagentLog } from "../lib/claude-tasks.js";
import { killTarget, goTarget, taskText } from "../lib/children.js";
import { placedTerminals } from "./placed.js";
import { tok, NEW_WIDTH, NEW_REQ, OWNER_ASKS, START_QUEUE, SETTINGS_REQ, TERMINAL_KILL, newerAt } from "./shared.js";
import { PARK_ASK_WIDTH } from "../ui/park-ask.js";
import { SESSION_SETTINGS_WIDTH } from "../ui/session-settings.js";
import { applySettings } from "../lib/session-settings.js";
import { projectChoices } from "../lib/new-session.js";
import { commit } from "./records.js";
import { knownId } from "../lib/session-id.js";
import { sessionIdLookup } from "../io.js";
import { updateOf } from "../lib/cli-version.js";
import { updateFailed, updateLeftOf } from "../lib/update-left.js";
import { lookBeforeMenu, versionsOf } from "./update-versions.js";
import { menuTicket } from "./menu-ticket.js";
import { PARK_RESUME } from "./parked-resume.js";

const WORKTREE_LIST_WIDTH = 640;

const GROUPS_OF_KIND = new Map([
  ["world", [["newProject", "coordinator"], ["rename"], ["settingsWorld"]]],
  ["project", [["rename"], ["new"], ["worktrees", "settingsProject"]]],
  ["child", [["showChild"], ["closeChild"]]],
  ["shell", [["closeShell"]]],
]);

function wakeItem(sleep, record) {
  if (updateFailed(record)) return "updateRetry";
  return sleep === "wake" && !updateLeftOf(record) ? sleep : null;
}

const updateItem = (view, id) => (updateOf(versionsOf(view, id)) ? "updateNow" : null);

function sessionGroups(view, s, rows, copyId) {
  const record = view.store?.records?.[s.id];
  const session = view.listed().find((x) => x.id === s.id);
  const rename = session?.coordinates != null ? null : "rename";
  const sleep = sleepItem(session);
  return [[wakeItem(sleep, record), record?.pinnedAt > 0 ? "unpin" : "pin", unreadItem(session?.state, record), session?.coordinates == null && "priority", parkItem(record), sleep === "sleep" && sleep], ["sessionSettings", rename, ...placeItems(session, rows, !session?.asleep && cleanSlateOffered(session)), restartItem(session, chosenCoordinatorAgent(view.config)), updateItem(view, s.id), copyId && "copyId"], ["finish"]];
}

function worldGroups(view, worldId) {
  const [first, ...rest] = GROUPS_OF_KIND.get("world");
  const coordinator = toReplace(view, worldId);
  return [[...first, restartItem(coordinator, chosenCoordinatorAgent(view.config))], ...rest];
}

const queuedNow = (id) => queuedRow(shared(START_QUEUE), id);

function menuGroups(view, s, kind, rows, copyId) {
  if (kind === "world") return worldGroups(view, s.id);
  if (kind === "queued") return queueMenu(queuedNow(s.id));
  return GROUPS_OF_KIND.get(kind) ?? sessionGroups(view, s, rows, copyId);
}

function pinAct(view, a, cx) {
  view.store = a.name === "pin" ? pin(view.store, a.id, Date.now()) : unpin(view.store, a.id);
  commit(view, cx);
}

function unreadAct(view, a, cx) {
  const mark = a.name === "markUnread" ? markUnread : markRead;
  view.store = mark(view.store, a.id, Date.now());
  if (a.name === "markRead" && view.hold?.id === a.id) view.hold = { ...view.hold, group: null };
  commit(view, cx);
}

function unblocked(view, id) {
  const asked = Object.values(shared(OWNER_ASKS)?.worlds ?? {}).flat().some((ask) => goesToSession(ask) && isAbout(ask, { id }));
  const isClosed = !view.sessions().some((s) => s.id === id && !s.asleep);
  return unpark(asked && isClosed ? leftAsleep(view.store, id, Date.now()) : view.store, id);
}

function unparkAct(view, a, cx) {
  view.store = unblocked(view, a.id);
  commit(view, cx);
}

const PARK_OF_KIND = new Map([
  ["park", (store, req) => park(parkedWhileAsleep(store, req.id, Date.now()), req.id, req.reason, Date.now())],
  ["unpark", (_store, req, view) => unblocked(view, req.id)],
  ["note", (store, req) => addNote(store, req.id, req.text, Date.now())],
  ["settings", (store, req) => applySettings(store, req.id, req, Date.now())],
]);

const settingsAct = () => setShared(SETTINGS_REQ, { at: Date.now(), section: "worlds" });

function moveAct(view, a, cx) {
  const next = moveTo(view.store, a.id, a.projectId, Date.now());
  if (next === view.store) return;
  view.store = next;
  commit(view, cx);
}

const MENU_ACTS = new Map([
  ["rename", (view, a, cx) => view.startRename(a.kind ?? "session", a.id, cx)],
  ["pin", pinAct],
  ["unpin", pinAct],
  ["markUnread", unreadAct],
  ["markRead", unreadAct],
  ["park", (view, a) => view.openPark(a.id)],
  ["sessionSettings", (view, a) => view.openSessionSettings(a.id)],
  ["unpark", unparkAct],
  ["sleep", (view, a, cx) => cx.spawn((cx) => view.putToSleep(a.id, cx, true))],
  ["wake", (view, a, cx) => cx.spawn(() => view.parkResume(a.id))],
  ["new", (_view, a) => setShared(NEW_REQ, { projectId: a.id, at: Date.now() })],
  ["newProject", (_view, a) => setShared(NEW_REQ, { projectId: null, worldId: a.id, create: true, at: Date.now() })],
  ["coordinator", (view, a, cx) => view.coordinator(a.id, cx)],
  ["cleanSlate", (view, a, cx) => view.cleanSlate(a.id, cx)],
  ["updateNow", (view, a, cx) => cx.spawn((cx) => view.updateNow(a.id, cx))],
  ["updateRetry", (view, a, cx) => cx.spawn((cx) => view.updateRetry(a.id, cx))],
  ["restartCoordinator", (view, a, cx) => view.restartCoordinator(a.id, cx)],
  ["openAsked", (view, a, cx) => view.openAsked(a, cx)],
  ["showChild", (view, a) => view.openChild(a.sessionId, a.id)],
  ["closeChild", (view, a) => view.closeChild(a.sessionId, a.id)],
  ["closeShell", (view, a) => view.closeShell(a.id)],
  ["finish", (view, a) => view.openFinish(a.id)],
  ["worktrees", (view, a) => view.openWorktrees(a.id)],
  ["settingsWorld", settingsAct],
  ["settingsProject", settingsAct],
  ["move", moveAct],
  ["startNow", (_view, a) => postQueueAct("now", a.id)],
  ["unqueue", (_view, a) => postQueueAct("remove", a.id)],
  ["priority", (view, a, cx) => { if (a.kind === "queued") { postQueueAct("priority", a.id, { level: a.level }); return; } view.store = setPriority(view.store, a.id, a.level); commit(view, cx); }],
]);

function projectOf(config, id) {
  return (config?.worlds ?? []).flatMap((w) => w.projects).find((x) => x.id === id) ?? null;
}

export function finishSession(view, id, s) {
  const a = view.live.find((x) => x.id === id) ?? null;
  return { id, name: s.name, tab: a?.tab ?? s.tab ?? null, address: a?.address ?? null,
    sharedTab: Boolean(a?.tab && view.live.some((x) => x.id !== id && x.tab === a.tab)) };
}

function childProps(view, s, k, a, sessionId) {
  const log = k.kind === "task" && view.logs.get(sessionId)?.agent === "claude" ? subagentLog(view.logs.get(sessionId)?.path, k.agentId) : null;
  return { role: "child", session: { id: s.id, name: s.name, tab: a.tab ?? s.tab ?? null, address: a.address },
    child: { id: k.id, kind: k.kind, name: k.name, state: k.state, what: k.what ?? null, address: k.kind === "terminal" ? k.address ?? k.id : null,
      task: taskText(k.task), log }, ...view.wtLook() };
}

export const sessionMenuMethods = {
  menu(s) {
    if (!this.config || !s?.id) return null;
    const kind = s.kind ?? "session";
    if (kind !== "session") return this.openMenu(s, kind, [], null);
    const rows = moveRows(this.config, s.projectId);
    const known = knownId(s.id);
    const lookup = known ? null : sessionIdLookup(this.live.find((x) => x.id === s.id), this.live);
    const look = lookBeforeMenu(this, this.sessions().find((x) => x.id === s.id));
    if (!lookup && !look) return this.openMenu(s, kind, rows, known);
    return Promise.all([lookup ?? known, look]).then(([copyId]) => this.openMenu(s, kind, rows, copyId));
  },

  openMenu(s, kind, rows, copyId) {
    const items = menuItems(menuGroups(this, s, kind, rows, copyId));
    if (!items.length) return null;
    openOverlay({ mod: "patchbay", kind: "popup", width: MENU.width, height: menuHeight(items, tok(false, this.config.density).size.row), at: "pointer",
      props: { ...menuTicket(), role: "menu", view: "menu", kind, id: s.id, ...(kind === "child" ? { sessionId: s.sessionId } : {}), ...(copyId ? { copyId } : {}), ...(items.includes("updateNow") ? { update: updateOf(versionsOf(this, s.id)) } : {}), rows, items, ...(items.includes("priority") ? { level: levelOf(kind === "queued" ? queuedNow(s.id)?.priority : this.store?.records?.[s.id]?.priority) } : {}),
        lang: this.config.language, dark: isDark(this.config.theme, settings()?.dark), density: this.config.density } });
    return null;
  },

  menuAct(a, cx) {
    MENU_ACTS.get(a.name)?.(this, a, cx);
  },

  wtSessions() {
    return this.listed().map((x) => ({ id: x.id, name: x.name, program: x.program ?? null, dir: x.dir ?? x.cwd ?? null, state: x.state }));
  },

  wtLook() {
    return { lang: this.config.language, dark: isDark(this.config.theme, settings()?.dark), density: this.config.density };
  },

  openFinish(id) {
    const s = this.listed().find((x) => x.id === id);
    if (!s) return;
    const roots = projectOf(this.config, s.projectId)?.worktreeRoots ?? [];
    const dir = s.dir ?? s.cwd ?? null;
    const session = finishSession(this, id, s), asks = (shared(OWNER_ASKS)?.worlds?.[s.worldId] ?? []).filter((ask) => goesToSession(ask) && isAbout(ask, { ...s, address: session.address })).length;
    openOverlay({ mod: "patchbay", kind: "popup", width: NEW_WIDTH,
      props: { role: "finish", session, dir: underRoots(dir, roots) ? dir : null, roots, sessions: this.wtSessions(), ...(asks ? { asks } : {}), ...this.wtLook() } });
  },

  openPark(id) {
    const s = this.listed().find((x) => x.id === id);
    if (!s) return;
    openOverlay({ mod: "patchbay", kind: "popup", width: PARK_ASK_WIDTH,
      props: { role: "park", session: { id, name: s.name, state: s.state, program: s.program ?? null }, ...this.wtLook() } });
  },

  openSessionSettings(id) {
    const s = this.listed().find((x) => x.id === id);
    if (!s) return;
    const record = this.store?.records?.[id];
    const session = { id, name: s.name, state: s.state, program: s.program ?? null, branch: s.branch ?? null, task: s.task ?? "",
      guessed: Boolean(s.task) && !record?.task, projectId: s.projectId ?? null, ...(s.coordinates != null ? { fixedProject: true } : {}) };
    openOverlay({ mod: "patchbay", kind: "popup", width: SESSION_SETTINGS_WIDTH,
      props: { role: "sessionSettings", session, choices: projectChoices(this.config), ...this.wtLook() } });
  },

  parkRequest(req, cx) {
    if (!newerAt(req, this.parkReqAt ?? 0)) return;
    this.parkReqAt = req.at;
    if (typeof req.id !== "string" || !req.id || req.at < (this.boot ?? 0)) return;
    if (req.kind === PARK_RESUME) {
      cx.spawn(() => this.parkResume(req.id));
      return;
    }
    const apply = PARK_OF_KIND.get(req.kind);
    if (!apply) return;
    const next = apply(this.store, req, this);
    if (next === this.store) return;
    this.store = next;
    commit(this, cx);
    if (req.kind === "park") this.lookupParkedConv(req.id);
  },

  openWorktrees(projectId) {
    const p = projectOf(this.config, projectId);
    if (!p) return;
    openOverlay({ mod: "patchbay", kind: "dialog", width: WORKTREE_LIST_WIDTH,
      props: { role: "worktrees", project: { id: p.id, name: p.name || p.id, folder: p.folder, repos: p.repos ?? [] },
        sessions: this.wtSessions(), ...this.wtLook() } });
  },

  openChild(sessionId, childId) {
    if (!this.config) return;
    const s = this.listed().find((x) => x.id === sessionId);
    const k = s?.children?.find((x) => x.id === childId);
    const a = this.live.find((x) => x.id === sessionId);
    if (!k || !a) return;
    if (k.kind === "terminal") {
      showRuns(goTarget(placedTerminals(), agents(), k.address ?? k.id));
      return;
    }
    openOverlay({ mod: "patchbay", kind: "popup", width: NEW_WIDTH, props: childProps(this, s, k, a, sessionId) });
  },

  closeChild(sessionId, address) {
    const a = this.live.find((x) => x.id === sessionId);
    const target = killTarget(terminals(), a?.address ?? null, address);
    if (target) run(TERMINAL_KILL, { terminal: target });
  },

  closeShell(address) {
    const cmd = shellClose(placedTerminals(), this.knownKeys, address);
    if (cmd) run(cmd[0], cmd[1]);
  },
};
