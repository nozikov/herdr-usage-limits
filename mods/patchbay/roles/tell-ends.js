import { shared } from "herdr";
import { TELL_KEEP_MS, WHY, beingTyped, deliveredText, lateNews, noneToTakeBack, refusalOf, takenBack, unsureNews, unsureText, waitingOf } from "../lib/session-tell.js";
import { STATES } from "../lib/told.js";
import { isOf } from "../lib/owner-asks.js";
import { asksItself } from "../lib/state.js";
import { readsBox } from "../lib/sleep-rules.js";
import { IN_A_DIALOG, isLive, sessionCard, statusOf } from "./answer-wake.js";
import { UNSEEN } from "./box-look.js";
import { sendNews } from "./news-to-lead.js";
import { keepWaiting } from "./reports-kept.js";
import { reportCards } from "./report-place.js";
import { noteEntry, publishTold } from "./told-notes.js";
import { isMoving, isUnopened } from "./update-hold.js";
import { PARK_REQ } from "./shared.js";

export { publishTold } from "./told-notes.js";

export const CANCEL_UNDO_MS = 10000;
const GONE_SETTLE_MS = 60000, JUST_ASKED_MS = 10000;

export function settleTeller(view, key, answer) {
  const settle = view.tellers?.get(key);
  if (!settle) return false;
  view.tellers.delete(key);
  settle(answer);
  return true;
}

function isBeingParked(card) {
  const req = shared(PARK_REQ);
  return req?.kind === "park" && req.id === card.id && req.at > (card.parked?.at ?? 0) && Date.now() - req.at < JUST_ASKED_MS;
}

export function refusedFor(view, { coordinator }, card) {
  if (coordinator && view.config?.coordinator?.typeInto !== true) return WHY.off;
  if (card.star) return WHY.star;
  return card.parked || isBeingParked(card) ? WHY.blocked : null;
}

export const asksNow = (card) => statusOf(card) === IN_A_DIALOG || asksItself(card);

function waitsFor(target) {
  if (asksNow(target)) return WHY.asks;
  return statusOf(target) === null && !readsBox(target.program?.key) ? WHY.unseen : null;
}

const newsFor = (view, { worldId, tell }, text) => sendNews(view, { worldId, text, meant: tell.by.coordinator ? null : { id: tell.by.id, name: tell.by.name } });

function endTell(view, entry) {
  view.reportsWaiting = view.reportsWaiting.filter((item) => item !== entry);
  keepWaiting(view);
  publishTold(view);
}

function endUnsent(view, entry, why, card) {
  endTell(view, entry);
  noteEntry(view, entry, STATES.failed, why);
  const about = card ?? entry.to, isLate = why === WHY.day || !settleTeller(view, entry.tell.key, { ok: false, error: refusalOf(why, about) });
  if (isLate) newsFor(view, entry, lateNews(why, about, entry.why));
}

export function endUnsureTell(view, entry, target) {
  endTell(view, entry);
  noteEntry(view, entry, STATES.unsure);
  const about = target ?? entry.to;
  if (!settleTeller(view, entry.tell.key, { ok: false, error: unsureText(about) })) newsFor(view, entry, unsureNews(about));
}

export function endSentTell(view, entry, target) {
  publishTold(view);
  noteEntry(view, entry, STATES.sent);
  settleTeller(view, entry.tell.key, { ok: true, text: deliveredText(target, statusOf(target) === "working") });
}

function keepHeld(view, entry, why, card) {
  settleTeller(view, entry.tell.key, { ok: true, text: waitingOf(why, card) });
  if (entry.why === why) return;
  entry.why = why;
  noteEntry(view, entry, STATES.waits, why);
  publishTold(view);
}

export const heldTell = (view, entry, target, look) => keepHeld(view, entry, look === UNSEEN ? WHY.unseen : WHY.draft, target);
export const heldByDisk = (view, entry, target) => keepHeld(view, entry, WHY.disk, target);
export const noteRefusedByHerdr = (view, entry, target) => keepHeld(view, entry, waitsFor(target) ?? WHY.unseen, target);

export function isRefusedAtTheLast(view, entry, target) {
  if (!view.reportsWaiting.includes(entry)) return true;
  const card = sessionCard(reportCards(view), entry.to);
  return entry.cancelledAt !== undefined || !isLive(card) || card.address !== target.address || Boolean(refusedFor(view, entry.tell.by, card) ?? waitsFor(card));
}

function readyCut(view, entry, { card, target }) {
  if (target) return view.reportsSending.has(target.address) ? null : target;
  if (isGoneForGood(entry)) endUnsureTell(view, entry, card);
  return null;
}

function isGoneForGood(entry) {
  entry.goneAt ??= Date.now();
  return Date.now() - entry.goneAt >= GONE_SETTLE_MS;
}

function reasonToEnd(view, entry, card) {
  if (entry.cancelledAt) return Date.now() - entry.cancelledAt >= CANCEL_UNDO_MS ? WHY.cancelled : null;
  const why = card ? refusedFor(view, entry.tell.by, card) : null;
  if (why) return why;
  return Date.now() - entry.at >= TELL_KEEP_MS ? WHY.day : null;
}

function goneTarget(view, entry, card) {
  if (isGoneForGood(entry)) endUnsent(view, entry, card?.resumable ? WHY.asleep : WHY.closed, card);
  return null;
}

function freeTarget(view, entry, target) {
  entry.goneAt = undefined;
  entry.to.address = target.address;
  if (view.reportsSending.has(target.address)) return null;
  const waits = waitsFor(target);
  if (waits) keepHeld(view, entry, waits, target);
  return waits ? null : target;
}

const isOnTheMove = (card) => isMoving(card?.id) || isUnopened(card?.id);

export function readyTell(view, entry, cards) {
  if (!cards || !view.config) return null;
  const card = sessionCard(cards, entry.to), target = isLive(card) ? card : null;
  if (isOnTheMove(card)) return null;
  if (entry.out) return readyCut(view, entry, { card, target });
  const why = reasonToEnd(view, entry, card);
  if (why) endUnsent(view, entry, why, card);
  if (why || entry.cancelledAt) return null;
  return target ? freeTarget(view, entry, target) : goneTarget(view, entry, card);
}

const heldBy = (view, key) => view.reportsWaiting.find((entry) => entry.tell?.key === key);

export function pressOnTold(view, { action, id }) {
  const entry = heldBy(view, id);
  if (!entry) return;
  entry.cancelledAt = action === "untell" ? Date.now() : undefined;
  keepWaiting(view, true);
  publishTold(view);
}

export const toldBy = (view, teller, card) => view.reportsWaiting.filter((entry) => isOf(entry.tell?.by, teller) && isOf(entry.to, card));

export function takeBackTold(view, teller, card) {
  const mine = toldBy(view, teller, card);
  const typed = mine.filter((entry) => entry.out), left = mine.filter((entry) => !typed.includes(entry));
  for (const entry of left) {
    endTell(view, entry);
    noteEntry(view, entry, STATES.failed, "back");
  }
  if (left.length) return { ok: true, text: takenBack(card) };
  return typed.length ? { ok: false, error: beingTyped(card) } : { ok: false, error: noneToTakeBack(card) };
}
