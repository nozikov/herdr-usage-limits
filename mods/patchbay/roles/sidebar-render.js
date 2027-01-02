import { div } from "gpui-kit";
import { settings, setShared, shared } from "herdr";
import { focused, spaces } from "./now.js";
import { projectForCwd } from "../lib/config.js";
import { buildSidebar, buildStatus, pinnedSessions, followCurrent, followedView } from "../lib/tree.js";
import { withEpicGroups } from "../lib/epic-of.js";
import { liveShells, liveSessions } from "../lib/live.js";
import { isDark } from "../lib/tokens.js";
import { unfoldBeside } from "../lib/children.js";
import { withAsks } from "../lib/owner-asks-count.js";
import { railModel } from "../lib/rail.js";
import { worldFilter } from "../lib/world-filter.js";
import { glyphOf } from "../lib/glyph.js";
import { agentProgram, namedBack, withoutLeft } from "../lib/asleep.js";
import { QUEUE_KEY, queueView } from "../lib/queue-view.js";
import { t } from "../lib/i18n.js";
import { sidebarView } from "../ui/sidebar.js";
import { railView } from "../ui/rail.js";
import { railWorld } from "../ui/world-pick.js";
import { railLead } from "../ui/lead.js";
import { sidebarRoot, loadingRoot, railList } from "../ui/sidebar-root.js";
import { readTasks } from "../io.js";
import { placedTerminals } from "./placed.js";
import { tok, NEW_REQ, TASKS_STATE, OWNER_ASKS, START_QUEUE, isRail } from "./shared.js";
import { postQueueAct } from "./start-queue.js";
import { ringMail } from "./pulse.js";

const isPeeked = (key) => key.startsWith("s:") || key.startsWith(QUEUE_KEY);
const asksShown = () => shared(OWNER_ASKS)?.worlds ?? {};

function sidebarHandlers(view) {
  return {
    open: (target, cx) => { view.peekMute(target?.id); view.open(target, cx); },
    toggle: (kind, key, openNow, cx) => view.toggle(kind, key, openNow, cx),
    star: (id, cx) => view.star(id, cx),
    dismiss: (id, cx) => view.dismiss(id, cx),
    hover: (id, on, cx) => view.hover(id, on, cx),
    hoverProject: (key, on, cx) => view.hover(key, on, cx, "hoveredProject"),
    over: (key, on, cx) => { if (!on && isPeeked(key)) view.peekLeave(key.startsWith(QUEUE_KEY) ? key : key.slice(2), cx, true); view.hover(key, on, cx, "over"); },
    peek: (row, e, cx) => view.peekMove(row, e, cx),
    peekOut: (cx) => { if (view.peek) view.peekLeave(view.peek.id, cx); },
    add: (projectId) => setShared(NEW_REQ, { projectId: projectId ?? null, at: Date.now() }),
    menu: (s) => { view.peekMute(s?.kind === "queued" ? `${QUEUE_KEY}${s.id}` : s?.id); view.menu(s); },
    startNow: (id) => { view.peekMute(`${QUEUE_KEY}${id}`); postQueueAct("now", id); },
    coordinator: (worldId, cx) => view.coordinator(worldId, cx),
    updateRetry: (id, cx) => cx.spawn((cx) => view.updateRetry(id, cx)),
    asks: (worldId, cx) => view.openAsks(worldId, cx),
    cancelRename: (cx) => view.endRename(cx),
    dragPress: (item, e) => view.dragPress(item, e),
    dragMove: (target, e, cx) => view.dragMove(target, e, cx),
    dragEnd: (cx) => view.dragEnd(cx),
    dragCancel: (cx) => view.dragCancel(cx),
    tab: (id, cx) => view.setTab(id, cx),
    statusView: (by, cx) => view.setStatusView(by, cx),
    worldList: (cx) => view.toggleWorldList(cx),
    pickWorld: (id, cx) => view.setStatusWorld(id, cx),
    toggleFold: (key, cx) => view.toggleFold(key, cx),
    toggleChildren: (id, cx) => view.toggleChildren(id, cx),
    openChild: (s, k) => view.openChild(s.id, k.id),
    railFree: (cx) => { view.railFreeOpen = !view.railFreeOpen; cx.notify(); },
  };
}

export const sidebarRenderMethods = {
  sessions(live = this.snapshot()) {
    const facts = {};
    for (const [id, log] of this.logs) if (log.facts) facts[id] = log.facts;
    const sessions = liveSessions(namedBack(live, this.store), facts, this.store, { config: this.config, exists: () => true, now: Date.now() });
    unfoldBeside(sessions, this.besideSeen ??= new Set(), this.openChildren ??= new Set());
    return sessions;
  },

  statusOptions(lang = this.config?.language ?? "en", by = "state") {
    return { order: this.config.sidebar.queueOrder, hold: this.hold, by, unfolded: [...(this.unfolded ?? []), ...(this.store?.ui?.toggledDays ?? [])], t: (key, params) => t(lang, key, params) };
  },

  status(sessions, lang, by, asks = asksShown()) {
    return buildStatus(withAsks(sessions, asks), this.config, this.statusOptions(lang, by));
  },

  model() {
    const config = this.config;
    const sessions = this.listed();
    const focusedProject = projectForCwd(config, focused()?.cwd)?.projectId ?? null;
    const only = config.sidebar.expandOnlyCurrent;
    if (only) this.follow = followCurrent(this.follow, focusedProject);
    const project = only ? this.follow.project : focusedProject;
    const asks = asksShown();
    const stored = { ...(this.store?.ui ?? {}), ...this.opened };
    const view = only ? followedView(stored, this.follow) : stored;
    const by = this.store?.ui?.statusView ?? "state";
    const { sessions: chosen, world } = worldFilter(withAsks(sessions, asks), config, this.store?.ui?.statusWorld);
    const { lead, rest } = this.leadOf({ sessions, chosen, picked: world.picked, options: this.statusOptions() });
    const all = this.status(rest, undefined, by, asks);
    const tab = this.tab;
    return {
      project,
      status: all,
      railStatus: () => (by === "state" ? all : this.status(rest, undefined, "state", asks)),
      sidebar: {
        tab,
        by,
        waiting: world.waiting,
        world,
        lead,
        pinned: pinnedSessions(sessions, config),
        worlds: buildSidebar(withAsks(withEpicGroups(sessions, this.epicSnap, config), asks), config, project, withoutLeft(liveShells(placedTerminals(), spaces(), this.knownKeys), sessions.filter((s) => s.asleep)), { ...view, asks }),
        queue: this.queueShown(world.picked),
        status: tab === "status" ? all : undefined,
      },
    };
  },

  queueShown(picked) {
    const lang = this.config.language, queue = queueView(shared(START_QUEUE), this.config, { picked, unfolded: this.unfolded, t: (key, params) => t(lang, key, params) });
    return { ...queue, starts: queue.starts.map((row) => ({ ...row, glyph: this.queuedGlyph(row) })) };
  },

  queuedGlyph({ agent }) {
    const key = agent ?? this.config.defaultAgent;
    return glyphOf(agentProgram(key, this.knownIcons?.get(key)));
  },

  followEpics(cx) {
    const at = shared(TASKS_STATE)?.at ?? null;
    if (at === this.epicsAt) return;
    this.epicsAt = at;
    cx.spawn(async (cx) => {
      try { const snap = await readTasks(); this.epicSnap = { epics: snap.epics, remotes: snap.remotes, mrs: snap.mrs }; } catch {}
      cx.notify();
    });
  },

  renderKeys() {
    this.isRedrawn = true;
    this.viewOnRedraw();
    ringMail(this);
    return div().id("pb-keys").size_full();
  },

  renderSidebar() {
    ringMail(this);
    const lang = this.config?.language ?? "en";
    const tk = tok(isDark(this.config?.theme, settings()?.dark), this.config?.density);
    const root = sidebarRoot(tk);
    if (!this.loaded || !this.config) return loadingRoot(root, tk, t(lang, "sidebar.loading"));
    const { project, sidebar, railStatus } = this.model();
    const now = Date.now();
    const handlers = sidebarHandlers(this);
    const sized = root.on_size_change(({ width }, cx) => {
      if (width !== this.width) { this.width = width; cx.notify(); }
    });
    if (isRail(this.width)) return sized.children(railWorld(sidebar.world, tk, (key, params) => t(lang, key, params), handlers)).children(railLead(sidebar.lead, tk, handlers)).child(railList(railView(railModel(railStatus()), tk, lang, handlers, this.railFreeOpen === true)));
    return sized.children(sidebarView(sidebar, { now, project, width: this.width, hoveredProject: this.hoveredProject, over: this.over,
      openChildren: [...(this.openChildren ?? [])],
      hovered: this.hovered, editing: this.editing, worldsOpen: this.worldsOpen === true,
      drag: this.drag?.on ? { kind: this.drag.kind, id: this.drag.id, over: this.drag.over } : null }, tk, lang, handlers));
  },
};
