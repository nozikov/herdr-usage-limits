import { focused, shared, setShared, layout, props } from "herdr";
import { agents, terminals, panes } from "../live.js";
import { sinceCut } from "../side-cut.js";
import { pickAgent, chatShown, chatSelected, sideShown, sideBranch, sideAddrs, listOnly } from "../showing.js";
import { adapterFor, kindOf, programName } from "../agents/index.js";
import { PX, SIDE_PX } from "../ui/look.js";
import { SIDE, SIDE_SENT, PREFS, VIEW_SHOWN, branchKey } from "./shared.js";
import { isAway } from "./slate-watch.js";

const tabOf = (addr) => terminals().find((x) => x.address === addr)?.labels?.["herdr.tab"] ?? null;

function ownerWentTo(addr, from) {
  if (!addr || addr === from) return false;
  const f = focused();
  return f?.terminal === addr || f?.tab !== tabOf(from);
}

const staysWith = (chat, addr) => isAway(chat.addr) && (chat.side || !ownerWentTo(addr, chat.addr));

const OF_THE_ROWS = ["opened", "results", "unfolded", "workOpen", "natural"];

function forgetRows(chat) {
  for (const name of OF_THE_ROWS) chat[name].clear();
  chat.forgetHeights();
}

export function agentInFront(t) {
  if (!t || (t.state && t.state !== "live")) return false;
  return Boolean(kindOf(t.program?.key, programName(t)));
}

const SHOWN_LOOK_MS = 1000;
export const AGENT_WAIT_MS = 5000;
const movedTo = (chat, w) => branchKey(w) !== branchKey(chat.branch) || Boolean(w?.addr && w.addr !== chat.addr);

function takeEntry(chat, w) {
  const moved = movedTo(chat, w);
  chat.branch = w;
  chat.branchTab = w ? focused()?.tab ?? null : null;
  chat.branchRows = Array.isArray(w?.rows) ? w.rows : [];
  chat.branchListOpen = moved ? listOnly(w) : Boolean(chat.branchListOpen) || listOnly(w);
  if (!moved) return;
  chat.branchOver = null;
  chat.follow_to(w?.addr ?? null);
}

const machineOf = (addr) => (addr?.includes("/") ? addr.slice(0, addr.indexOf("/")) : null);

export const nothingKnownOf = (addr) => ({
  addr, machine: machineOf(addr), phase: "finding",
  kind: null, conv: null, t: null, fgPid: null, fgSince: 0, picking: null, freshSent: 0,
  cmds: [], slashOff: null, sideCut: null, sideFirst: null,
  toldNotes: [], toldStamp: null, toldWaiting: [], toldSeen: "[]",
  pinned: true, stick: true, anchor: null, autoSpent: false,
});

const wordsForItsAgent = (chat, addr) => !chat.side && !chat.addr && Boolean(addr && chat.noAgentTab) && chat.noAgentTab === focused()?.tab;

const YOUNG_AGENT_MS = 10000;

export const awaitsAgent = (chat) => !chat.side && !chat.addr && Date.now() - (chat.noAgentAt ?? 0) < AGENT_WAIT_MS;

export const targetMethods = {
  awaitsAgent() {
    return awaitsAgent(this);
  },

  agentIsYoung() {
    return Boolean(this.fgPid) && Date.now() - this.fgSince < YOUNG_AGENT_MS;
  },

  readProps(own) {
    let p = own;
    try { p ??= props(); } catch {}
    this.inPane = Boolean(p?.pane);
    this.side = p?.side === true;
    this.ownPane = typeof p?.pane === "string" ? p.pane : null;
    this.codeWrap = shared(PREFS)?.codeWrap !== false;
  },

  watchPrefs(cx) {
    const wrap = shared(PREFS)?.codeWrap !== false;
    if (wrap === this.codeWrap) return;
    this.codeWrap = wrap;
    cx.notify();
  },

  keysAtStart() {
    if (!this.shown) return false;
    if (!this.side) return chatSelected(layout());
    return sideShown(layout()) && Boolean(sideBranch(shared(SIDE), focused()?.tab)?.addr);
  },

  isShown() {
    return this.side ? sideShown(layout()) : chatShown(layout(), this.paneOf());
  },

  watchShown(cx) {
    const at = Date.now();
    if (!this.drawnSinceLook && at - (this.shownLookedAt ?? 0) < SHOWN_LOOK_MS) return;
    this.drawnSinceLook = false;
    this.shownLookedAt = at;
    const now = !this.drawnBehind && this.isShown();
    this.drawnBehind = false;
    if (now === this.shown) return;
    if (!now) this.placeLeave();
    else if (!this.side) this.retargetNow();
    this.shown = now;
    if (now) {
      if (!this.side && chatSelected(layout())) { this.takeKeys(); cx.timer.after(60, () => { if (chatSelected(layout())) this.takeKeys(); }); }
      this.forgetHeights();
      if (this.pinned) this.stick = true;
      this.hintKey = undefined;
      this.wakeUp();
      this.placeShown(cx);
    }
    cx.notify();
  },

  focusCommand(c) {
    if (c === "focus" && !this.side && chatSelected(layout())) this.takeKeys();
    if (c === "side-focus" && this.side && sideShown(layout()) && !listOnly(this.branch)) this.takeKeys();
  },

  target() {
    if (!this.side) {
      const terms = terminals();
      return pickAgent(focused(), agents(), sideAddrs(terms, shared(SIDE)), (addr) => agentInFront(terms.find((x) => x.address === addr)));
    }
    const tab = focused()?.tab;
    return tab ? sideBranch(shared(SIDE), tab) : undefined;
  },

  retargetNow() {
    const w = this.target();
    if (staysWith(this, w)) return false;
    if (!this.side) { if (w !== this.addr) this.follow_to(w); return true; }
    this.branchAt = shared(SIDE)?.at ?? null;
    if (w !== undefined) takeEntry(this, w);
    return true;
  },

  retarget(cx) {
    if (this.side) { this.retargetSideSoon(cx); return; }
    const next = this.target(), other = next !== this.addr && !staysWith(this, next);
    if (other) this.retargetNow();
    this.waitForAgent(cx);
    const back = this.backFromTerminal() || this.noAgentNews;
    const inFront = (other || back) && this.boxIsInFront();
    if (inFront) this.box.focus();
    if (other) cx.timer.after(0, (cx) => { if (inFront) this.takeKeys(); cx.notify(); });
  },

  retargetSideSoon(cx) {
    const want = this.target();
    const moved = want !== undefined && branchKey(want) !== branchKey(this.branch);
    if (!moved || this.retargeting || isAway(this.addr)) return;
    this.retargeting = true;
    cx.timer.after(0, (cx) => { this.retargeting = false; this.retargetNow(); cx.notify(); });
  },

  backFromTerminal() {
    if (this.inPane) return false;
    const away = shared(VIEW_SHOWN)?.away ?? null;
    this.drawnBehind = false;
    if (away === this.awayAt) return false;
    if (this.awayAt === undefined && this.shown !== false) { this.awayAt = away; return false; }
    this.drawnBehind = !chatSelected(layout());
    if (!this.drawnBehind) this.awayAt = away;
    return !this.drawnBehind;
  },

  boxIsInFront() {
    return Boolean(this.addr || this.awaitsAgent()) && chatSelected(layout());
  },

  waitForAgent(cx) {
    const tab = this.addr ? null : focused()?.tab ?? null;
    this.noAgentNews = Boolean(tab) && tab !== this.noAgentTab;
    if (tab === this.noAgentTab) return;
    this.noAgentTab = tab;
    this.noAgentAt = Date.now();
    if (tab) cx.timer.after(AGENT_WAIT_MS, (cx) => cx.notify());
  },

  slate(recs) {
    if (!this.side || !this.branch) return recs;
    const { records, cut, first } = sinceCut(recs, this.sideAt(), { cut: this.sideCut, first: this.sideFirst }, adapterFor(this.kind)?.isPrompt ?? undefined);
    if (cut !== null) this.sideCut = cut;
    if (first !== null) this.sideFirst = first;
    return records;
  },

  sideAt(branch = this.branch) {
    if (branch?.resumed) return Number(branch.startedAt) || 0;
    const sent = Number(shared(SIDE_SENT)?.[branchKey(branch)]) || 0;
    return Math.max(Number(branch?.startedAt) || 0, sent);
  },

  sideSending(addr, cx, branch = this.branch) {
    if (!this.side || !branch || branch.resumed || addr !== branch.addr) return;
    const key = branchKey(branch), had = shared(SIDE_SENT) ?? {};
    if (had[key]) return;
    const live = new Set(Object.values(shared(SIDE)?.branches ?? {}).map(branchKey));
    setShared(SIDE_SENT, { ...Object.fromEntries(Object.entries(had).filter(([k]) => live.has(k) || k === key)), [key]: Date.now() - 1 });
    if (key !== branchKey(this.branch)) return;
    this.sideFirst = null;
    if (cx && this.conv && !this.building) cx.spawn(async (cx) => { await this.rebuild(cx); cx.notify(); });
  },

  gutter() {
    return this.side ? SIDE_PX : PX;
  },

  paneOf() {
    if (!this.inPane) return null;
    let tab = null, list = [];
    try { tab = focused()?.tab ?? null; list = panes(); } catch {}
    return { tab, panes: list, own: this.ownPane };
  },

  mayBeStarting() {
    return Date.now() - (this.followedAt ?? 0) < AGENT_WAIT_MS || this.agentIsYoung();
  },

  follow_to(addr) {
    const typedAhead = wordsForItsAgent(this, addr);
    this.followedAt = Date.now();
    this.leaveSession();
    if (!typedAhead) this.leaveDraft();
    this.tail.open(null);
    this.tail.reset();
    Object.assign(this, nothingKnownOf(addr ?? null));
    if (typedAhead && this.early) this.early.addr = this.addr;
    forgetRows(this);
    this.stopNoteBack();
    this.bringBack();
    this.wakeUp();
  },

  set(phase, cx) {
    if (this.phase === phase) return;
    this.phase = phase;
    cx.notify();
  },

  nap(cx, ms) {
    return Promise.race([cx.sleep(ms), new Promise((r) => { this.wakeUp = r; })]);
  },
};
