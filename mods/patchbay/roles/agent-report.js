import { isMoving, isUnopened } from "./update-hold.js";
import { readsBox } from "../lib/sleep-rules.js";
import { askerOf } from "../lib/state-summary.js";
import { forgetUnseen } from "./report-unseen.js";
import { noteMissed } from "./reports-missed.js";
import { isDiskTriedJustNow, keepWaiting, takeFromDisk } from "./reports-kept.js";
import { mayStillBeTyped } from "../lib/reports-kept.js";
import { beginReports, claimLead, handOver, restOrKeep, settleLead } from "./report-lead.js";
import { findsNobody, isHeld, isOverForGood, placeOfEntry, reportCards, turnHolds } from "./report-place.js";
import { isCoordinator } from "../lib/session-blocks.js";
import { giveUp, keptSoon, lettingGoOfLost, removeReports, sendBundle } from "./report-deliver.js";
import { reportText, reportState, reportTarget, ownerLeads, BUNDLE_MAX, REPORT_KEEP_MS, REPORT_SEND_WAIT_MS, ANSWER_TRY_MS } from "../lib/coordinator-report.js";
import { REPORT_SESSION_ERROR, REPORT_OWNER_LEADS, REPORT_COORDINATOR_ERROR, noReportCoordinator, reportDelivered, reportQueued, reportHeld, reportAfterTurn, reportAfterDraft, reportExpired, reportRecipient } from "../lib/coordinator-texts.js";
import { noteBlockNews } from "./block-news.js";
import { keepCard } from "./report-cards.js";
import { giveTimeToStart, holdAnswer, isHeldByBlock, isUp, statusOf, wakeFor } from "./answer-wake.js";
import { readyWake, tellLateWakes } from "./agent-wake.js";
import { postAct } from "./session-acts.js";
import { publishTold, readyTell } from "./tell-ends.js";
import { canTell } from "./queue-lease.js";
import { NOT_LISTED } from "./agent-asks.js";

function reportRequest(view, ask) {
  const cards = reportCards(view);
  if (!cards) return { error: NOT_LISTED };
  const who = askerOf(view.config, cards, ask);
  if (who.error || !who.card) return { error: REPORT_SESSION_ERROR };
  if (who.coordinator) return { error: REPORT_COORDINATOR_ERROR };
  const world = view.config.worlds.find((item) => item.id === who.worldId);
  const worldName = world.name || world.id;
  const target = reportTarget(cards, who.card, world.id);
  const state = reportState(ask.args?.state);
  if (ownerLeads(who.card, target)) return { kept: REPORT_OWNER_LEADS, card: who.card, state };
  const held = isHeld(who.card, target, world.id);
  if (!target && !held) return { error: noReportCoordinator(worldName) };
  const project = world.projects.find((item) => item.id === who.card.projectId);
  return { worldId: world.id, worldName, card: who.card, target, held, state, text: reportText(who.card, ask.args?.text, project?.name || project?.id, state) };
}

function expired(view, entry, target) {
  if (Date.now() < entry.until) return false;
  if (!entry.ask) console.log(reportExpired(entry.worldId));
  giveUp(view, entry, target);
  return true;
}

function keptByOwner(view, entry, cards) {
  if (entry.ask || entry.tell || entry.asked || entry.sending || entry.out) return false;
  if (entry.meant && !canTell(view)) return false;
  const card = (cards ?? []).find((item) => item.id === entry.cardId);
  return ownerLeads(card, entry.blockOf ? null : placeOfEntry(view, entry, cards).target);
}

function dropKeptByOwner(view, cards) {
  const kept = view.reportsWaiting.filter((entry) => keptByOwner(view, entry, cards));
  removeReports(view, kept);
  for (const entry of kept) if (entry.meant) noteMissed(entry, entry.meant);
}

function readySession(view, entry, cards) {
  const { card, target } = placeOfEntry(view, entry, cards);
  if (isMoving(card?.id) || isUnopened(card?.id)) { holdAnswer(entry); return null; }
  if (isHeldByBlock(card, entry)) { holdAnswer(entry); return null; }
  if (target) entry.noRoomSince = undefined;
  else if (card?.resumable) wakeFor(view, entry, { card, cards });
  if (turnHolds(entry, target)) {
    Object.assign(entry, { until: Date.now() + ANSWER_TRY_MS, draft: undefined });
    return null;
  }
  if (expired(view, entry, target) || !target || view.reportsSending.has(target.address)) return null;
  if (isUp(entry, target, statusOf(target))) return target;
  giveTimeToStart(entry);
  return null;
}

const isOwedLook = (entry, target) => readsBox(target?.program?.key) && (entry.triedAt ?? 0) < entry.until;

const readyByName = (view, entry, cards) => (entry.tell ? readyTell(view, entry, cards) : readySession(view, entry, cards));

const isOnHold = (view, entry) => entry.sending || mayStillBeTyped(entry, Date.now()) || isDiskTriedJustNow(view, entry);

function readyTarget(view, entry, cards, cx) {
  if (entry.wake) return readyWake(view, entry, cards, cx);
  if (entry.to) return readyByName(view, entry, cards);
  const { card, target } = placeOfEntry(view, entry, cards);
  if (isHeld(card, target, entry.worldId) || turnHolds(entry, target)) {
    Object.assign(entry, { until: Date.now() + (entry.ask ? ANSWER_TRY_MS : REPORT_KEEP_MS), draft: undefined });
    return null;
  }
  if (isOverForGood(view, entry)) { giveUp(view, entry, target); return null; }
  if (findsNobody(view, entry, target) && entry.restored && !entry.ask) return null;
  const isGivenUp = !isOwedLook(entry, target) && expired(view, entry, target);
  return isGivenUp || !target || view.reportsSending.has(target.address) ? null : target;
}

function forgetEndedWaits(view, cards) {
  const isNoneWaiting = view.reportsWaiting.length === 0;
  if (!cards || (isNoneWaiting && view.areWaitsForgotten)) return;
  view.areWaitsForgotten = isNoneWaiting;
  const awaited = new Set(view.reportsWaiting.map((entry) => placeOfEntry(view, entry, cards).target?.id));
  if (awaited.has(undefined)) return;
  forgetUnseen((id) => !awaited.has(id));
}

const goesAlone = (entry) => Boolean(entry.wake || entry.tell);
const sameSend = (first, entry) => !first || (!goesAlone(first) && !goesAlone(entry) && first.out?.at === entry.out?.at && first.doubt?.at === entry.doubt?.at);

function queuedText(to, { held, working, drafted }) {
  if (held) return reportHeld(to);
  if (drafted) return reportAfterDraft(to);
  return working ? reportAfterTurn(to) : reportQueued(to);
}

const meantFor = (target) => (target && !isCoordinator(target) ? { meant: { id: target.id, name: target.name } } : {});

export const agentReportMethods = {
  initReports() {
    beginReports(this);
    this.reportsSending = new Map();
    this.answersGone = new Map();
  },

  takeReportsFromDisk() {
    return takeFromDisk(this);
  },

  async reportAnswer(ask, cx) {
    const request = reportRequest(this, ask);
    if (request.error) return { ok: false, error: request.error };
    if (request.card.talk && request.state === "done") postAct("talkDone", request.card.id);
    if (request.kept) return { ok: true, text: request.kept };
    const { worldId, card, text, target, held } = request, cardId = card.id;
    keepCard(cx, { config: this.config, text, card, kind: request.state ?? "report" });
    const cards = reportCards(this), address = target?.address, to = reportRecipient(target, request.worldName, held), leads = claimLead(this);
    const ahead = this.reportsWaiting.filter((item) => placeOfEntry(this, item, cards).target?.address === address);
    const behind = this.reportsSending.has(address) || ahead.length > 0;
    const entry = { worldId, cardId, text, ...meantFor(target), at: Date.now(), until: Date.now() + REPORT_KEEP_MS };
    if (!leads) { handOver([entry]); return { ok: true, text: queuedText(to, { held, working: turnHolds(entry, target) }) }; }
    this.reportsWaiting.push(entry);
    keepWaiting(this);
    const working = turnHolds(entry, target), drafted = !working && ahead.some((item) => item.draft);
    if (behind || held || working) {
      await keptSoon(this, cx);
      return { ok: true, text: queuedText(to, { held, working, drafted }) };
    }
    const sent = await Promise.race([sendBundle(this, [entry], target, cx), cx.sleep(REPORT_SEND_WAIT_MS).then(() => false)]);
    if (sent) return { ok: true, text: reportDelivered(to) };
    return { ok: true, text: queuedText(to, { drafted: entry.draft }) };
  },

  reportsTick(cx) {
    lettingGoOfLost(this, Date.now());
    this.queueAnswers(cx);
    const cards = reportCards(this), ready = new Map();
    tellLateWakes(this, cards, cx);
    this.settleLifts(cards, cx);
    if (cards) noteBlockNews(this, cards, cx);
    settleLead(this, cx);
    dropKeptByOwner(this, cards);
    for (const entry of [...this.reportsWaiting]) {
      const target = isOnHold(this, entry) ? null : readyTarget(this, entry, cards, cx);
      if (!target) continue;
      const bundle = ready.get(target.address) ?? { target, entries: [] };
      if (bundle.entries.length < BUNDLE_MAX && sameSend(bundle.entries[0], entry)) bundle.entries.push(entry);
      ready.set(target.address, bundle);
    }
    for (const { target, entries } of ready.values()) sendBundle(this, entries, target, cx);
    keepWaiting(this, this.areReportsChanged);
    this.areReportsChanged = false;
    restOrKeep(this);
    forgetEndedWaits(this, cards);
    publishTold(this);
    this.queueTick(cards, cx);
    this.tellOfRoom();
  },
};
