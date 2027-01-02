import { shared } from "herdr";
import { answerDelivered, answerFailed, answerText, answersToSend, followSessions, hasSessionAsks, namesSessions, settledInChat, withoutSessions } from "../lib/owner-asks.js";
import { ownerWroteIn } from "../lib/talks.js";
import { FINISH_DONE, SESSIONS_BOARD, TALKS } from "./shared.js";
import { t } from "../lib/i18n.js";
import { areAsksFresh } from "./asks-fresh.js";
import { claimLead } from "./report-lead.js";
import { ANSWER_TRY_MS } from "../lib/coordinator-report.js";

const HC_BLOCKED = 9;
const keyOf = ({ worldId, ask }) => `${worldId}/${ask.id}/${ask.at}`;
const sessionFailed = (entry, target) => {
  if (entry.unsure) return "asks.failed.unsure";
  if (entry.noRoomSince !== undefined) return "asks.failed.noRoom";
  if (entry.wokenAt && entry.code !== HC_BLOCKED) return "asks.failed.wake";
  if (!target) return "asks.failed.closed";
  return entry.code === HC_BLOCKED ? "asks.failed.itsDialog" : "asks.failed.itsTerminal";
};
const failedBecause = (entry, target) => {
  if (entry.to) return sessionFailed(entry, target);
  if (!target) return "asks.failed.gone";
  if (entry.unsure) return "asks.failed.unsure";
  return entry.code === HC_BLOCKED ? "asks.failed.asking" : "asks.failed.failed";
};

const holdOf = (entry) => {
  if (entry.byBlock) return "heldByBlock";
  if (entry.marking) return "heldByDisk";
  if (entry.noRoomSince !== undefined) return "noRoom";
  return entry.draft ? "draft" : null;
};
const HELD = new Set(["heldByBlock", "heldByDisk"]);
const holdShown = (language, hold) => (HELD.has(hold) ? { held: t(language, `asks.${hold}`) } : { [hold]: true });
const heldAnswers = (view) => (view.reportsWaiting ?? []).filter((entry) => entry.ask && holdOf(entry));
const holdFor = (view, worldId, ask) => heldAnswers(view).find((entry) => entry.worldId === worldId && entry.ask.id === ask.id && entry.ask.at === ask.answer?.at);
export const roomSignature = (view) => heldAnswers(view).map((entry) => `${keyOf(entry)}/${holdOf(entry)}`).join();

export const languageOf = (view) => view.config?.language ?? null;

export const ownerAnswersMethods = {
  asksWithRoom(worlds) {
    if (!roomSignature(this)) return worlds;
    const shown = (worldId) => (ask) => {
      const entry = holdFor(this, worldId, ask);
      return entry ? { ...ask, answer: { ...ask.answer, ...holdShown(this.config?.language, holdOf(entry)) } } : ask;
    };
    return Object.fromEntries(Object.entries(worlds).map(([worldId, asks]) => [worldId, asks.map(shown(worldId))]));
  },

  tellOfRoom() {
    const now = roomSignature(this), isSaidInAnother = this.asksSaidIn !== undefined && this.asksSaidIn !== languageOf(this) && this.ownerAsks && areAsksFresh(this);
    if (now === (this.roomTold ?? "") && !isSaidInAnother) return;
    this.roomTold = now;
    this.publishOwnerAsks();
  },

  queueAnswers(cx) {
    const answers = this.ownerAsks ? answersToSend(this.ownerAsks) : [];
    if (!this.ownerAsks || ((this.leadsReports || answers.length) && !areAsksFresh(this))) { cx.spawn(() => this.loadOwnerAsks()); return; }
    this.followAsked(cx);
    this.settleElsewhere(cx);
    if (this.answersGone.size) cx.spawn(() => this.strikeAnswered());
    const wanted = new Map(answers.length && claimLead(this) ? answers.map((x) => [keyOf(x), x]) : []);
    this.reportsWaiting = this.reportsWaiting.filter((entry) => !entry.ask || entry.sending || wanted.has(keyOf(entry)));
    for (const entry of this.reportsWaiting) if (entry.ask) wanted.delete(keyOf(entry));
    for (const [key, { worldId, ask, open, to }] of wanted) {
      if (!this.answersGone.has(key)) this.reportsWaiting.push({ worldId, ask, at: ask.at, ...(to ? { to } : {}), text: answerText(open), until: Date.now() + ANSWER_TRY_MS });
    }
  },

  followAsked(cx) {
    if (!namesSessions(this.ownerAsks)) return;
    const follow = (doc) => followSessions(doc, shared(SESSIONS_BOARD)?.cards);
    if (follow(this.ownerAsks) !== this.ownerAsks) cx.spawn(() => this.editOwnerAsks(follow));
  },

  settleElsewhere(cx) {
    if (!hasSessionAsks(this.ownerAsks)) return;
    const talks = shared(TALKS)?.worlds ?? {}, closed = shared(FINISH_DONE);
    const wroteAt = (worldId, ask) => (this.isAnswerOut(ask) ? 0 : ownerWroteIn(talks[worldId], ask));
    const settle = (doc) => settledInChat(closed ? withoutSessions(doc, { ids: closed.ids ?? [closed.id], at: closed.at }) : doc, wroteAt);
    if (settle(this.ownerAsks) !== this.ownerAsks) cx.spawn(() => this.editOwnerAsks(settle));
  },

  isAnswerOut(open) {
    return this.reportsWaiting.some((entry) => entry.ask && entry.out && entry.ask.id === open.id && entry.ask.at === open.answer?.at);
  },

  async answersSent(entries) {
    const answers = entries.filter((entry) => entry.ask);
    for (const entry of answers) this.answersGone.set(keyOf(entry), entry);
    if (answers.length) await this.strikeAnswered();
  },

  async strikeAnswered() {
    for (const [key, { worldId, ask }] of [...this.answersGone]) {
      const r = await this.editOwnerAsks((doc) => answerDelivered(doc, worldId, ask.id, ask.at));
      if (!r.error) this.answersGone.delete(key);
    }
  },

  answerExpired(entry, target) {
    const { worldId, ask } = entry;
    return this.editOwnerAsks((doc) => answerFailed(doc, worldId, ask.id, { reason: t(this.config?.language, failedBecause(entry, target)), answeredAt: ask.at }));
  },
};
