import { shared } from "herdr";
import { readsBox } from "../lib/sleep-rules.js";
import { busyStarts } from "../lib/coordinator-start.js";
import { ANSWER_TRY_MS } from "../lib/coordinator-report.js";
import { isOf } from "../lib/owner-asks.js";
import { agents } from "./now.js";
import { placedTerminals } from "./placed.js";
import { PENDING } from "./shared.js";
import { canTell } from "./queue-lease.js";
import { postAct } from "./session-acts.js";
import { isPressedHere } from "./herdr-run.js";

export const WAKE_KEEP_MS = 120000;
const WAKE_AGAIN_MS = 35000;
const WAKES_APART_MS = 3000;
const JUST_TOLD_MS = 20000;
const SILENT_READY_MS = 5000;
const RESTS = new Set(["idle", "done"]);
export const IN_A_DIALOG = "blocked";

export const sessionCard = (cards, session) => (cards ?? []).find((card) => card.id === session.id) ?? (cards ?? []).find((card) => isOf(session, card)) ?? null;

export const isLive = (card) => Boolean(card && !card.closed && card.address);

export const isBlockedSince = (card, { ask }) => card?.parked?.at > ask.at;

export function isHeldByBlock(card, entry) {
  entry.byBlock = (Boolean(card?.parked) && !entry.out && !isPressedHere(entry)) || undefined;
  return entry.byBlock === true || isBlockedSince(card, entry);
}

export function statusOf(target) {
  const status = agents().find((item) => item.address === target.address)?.status ?? null;
  return status === "working" && target.rests ? "done" : status;
}

export const isOpening = (card) => (shared(PENDING) ?? []).some((entry) => entry?.parkedFrom === card.id);

export function holdAnswer(entry) {
  Object.assign(entry, { until: Date.now() + ANSWER_TRY_MS, wokenAt: undefined, noRoomSince: undefined, wakeAskedAt: undefined, upBy: undefined, silentAt: undefined });
}

export function giveTimeToStart(entry) {
  entry.upBy ??= Date.now() + WAKE_KEEP_MS;
  entry.until = Math.max(entry.until, entry.upBy);
}

const wokenFor = (view, card) => view.reportsWaiting.find((entry) => entry.to && entry.wokenAt && isOf(entry.to, card));

export function keepPlaceAWhile(view, { to, text, worldId }) {
  if (to && text) view.justTold = [...(view.justTold ?? []), { to, worldId, until: Date.now() + JUST_TOLD_MS }];
}

function beginning(view, worldId) {
  view.justTold = (view.justTold ?? []).filter((entry) => Date.now() < entry.until);
  return view.justTold.filter((entry) => entry.worldId === worldId);
}

function wakingNames(view, cards, worldId) {
  const waking = (view.reportsWaiting ?? []).filter((entry) => entry.to && (entry.wokenAt || entry.granted) && entry.worldId === worldId)
    .concat(beginning(view, worldId)).map((entry) => sessionCard(cards, entry.to)).filter((card) => card && card.state !== "working");
  return [...new Set(waking)].map((card) => `${card.name} (waking up)`);
}

export const takenPlaces = (view, cards, worldId, now = Date.now()) =>
  [...busyStarts({ cards, inFlight: view.queueClaims(), worldId, now }), ...wakingNames(view, cards, worldId)];

const onePerSession = (entries) => entries.filter((entry, i) => entries.findIndex((other) => other.to.id === entry.to.id) === i);

export const answersInLine = (view, worldId) => onePerSession((view.reportsWaiting ?? []).filter((entry) => entry.ask && entry.to && entry.worldId === worldId && entry.noRoomSince !== undefined));

export function answersAhead(view, cards, worldId) {
  const wanting = (view.reportsWaiting ?? []).filter((entry) => {
    if (!entry.ask || !entry.to || entry.worldId !== worldId || entry.wokenAt || entry.granted) return false;
    const card = sessionCard(cards, entry.to);
    return Boolean(card?.resumable) && !isLive(card) && !isHeldByBlock(card, entry);
  });
  return onePerSession(wanting).length;
}

const hasRoom = (view, entry, cards) => takenPlaces(view, cards, entry.worldId).length < view.config.sessionStarts.limit;

function joinWaking(entry, first) {
  Object.assign(entry, { noRoomSince: undefined, wokenAt: first.wokenAt, wakeAskedAt: first.wakeAskedAt, until: first.until });
}

const isTooSoon = (view, entry, now) => now - (entry.wakeAskedAt ?? 0) < WAKE_AGAIN_MS || now - (view.wokeAt ?? 0) < WAKES_APART_MS;

function waitInTurn(view, entry, card, now) {
  const first = wokenFor(view, card);
  if (first) joinWaking(entry, first);
  else entry.until = now + ANSWER_TRY_MS;
}

function takePlace(view, entry, cards, now) {
  if (!entry.granted && !hasRoom(view, entry, cards)) {
    entry.noRoomSince ??= now;
    return false;
  }
  if (!canTell(view)) return false;
  Object.assign(entry, { wokenAt: now, until: now + WAKE_KEEP_MS, noRoomSince: undefined });
  return true;
}

export function wakeFor(view, entry, { card, cards }) {
  const now = Date.now();
  if (!entry.wokenAt) waitInTurn(view, entry, card, now);
  if (isTooSoon(view, entry, now) || isOpening(card)) return;
  if (entry.wokenAt ? !canTell(view) : !takePlace(view, entry, cards, now)) return;
  for (const other of view.reportsWaiting) if (other.wokenAt && other.to && isOf(other.to, card)) other.wakeAskedAt = now;
  view.wokeAt = now;
  postAct("wake", card.id);
}

function isJustStarted({ address, program }) {
  const createdAt = placedTerminals().find((term) => term.address === address)?.created_ms ?? 0;
  return !readsBox(program?.key) && Date.now() - createdAt < SILENT_READY_MS;
}

export function isUp(entry, target, status) {
  if (status === IN_A_DIALOG) return true;
  if (RESTS.has(status)) return !isJustStarted(target);
  if (status !== null) return false;
  entry.silentAt ??= Date.now();
  return Date.now() - entry.silentAt >= SILENT_READY_MS;
}
