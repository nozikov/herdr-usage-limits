import { PATCHBAY_MARK } from "./coordinator-texts.js";
import { dismissedAsks, isAbout, isLift, openAsks, sameWords } from "./owner-asks.js";
import { oneLine, ageWords } from "./state-lines.js";

export const WHY_MAX = 1000;
export const KEPT_QUIET_MS = 3600000;

const named = (card) => `"${oneLine(card.name, 80) ?? ""}"${card.address ? ` (${card.address})` : ""}`;
const refOf = (card) => card.address ?? card.id;

export const LIFT_COORDINATOR_ERROR = "Only the coordinator of the session's world can ask the owner to lift a block.";
export const liftAsked = (card) => `The owner is asked to lift the block on ${named(card)}. It stays blocked until they press the button. Their answer comes to you as a message; do not wait for it.`;
export const liftAskedAlready = (card) => `The owner is asked about ${named(card)} already; nothing was added.`;
export const noWhyError = (card) => `Say why the block should go now: patchbay-unblock ${refOf(card)} --why "<text>". The owner sees these words. Nothing was asked.`;
export const longWhyError = `The reason is longer than ${WHY_MAX} characters. Nothing was asked.`;
export const ledError = (card) => `The owner leads ${named(card)}: nobody asks about its block. Nothing was asked.`;
export const liftTakenBack = (card) => `Your request about ${named(card)} is off the owner's list; the session stays blocked.`;
export const noLiftToTakeBack = (card) => `No request of yours about ${named(card)} is on the owner's list.`;

const keptError = (card, age) => `The owner kept the block on ${named(card)} ${age === "now" ? "just now" : `${age} ago`}. Nothing was asked. Ask again only when something has changed, and say what.`;

export const keptText = (session) => `${PATCHBAY_MARK} The owner keeps the block on ${named(session)}. Leave it alone.`;
export const liftedAskedText = (card) => `${PATCHBAY_MARK} The owner lifted the block on ${named(card)}, as you asked.`;
export const liftedAloneText = (card) => `${PATCHBAY_MARK} The owner lifted the block on ${named(card)} without your request; the request is off the list.`;

export const liftRequest = (card, { title, why, project }) => ({ text: title, why, options: [], session: { id: card.id, name: card.name, address: card.address ?? null },
  lift: { parkedAt: card.parked.at, reason: card.parked.reason ?? "", project: project ?? null } });

export const openLift = (doc, worldId, card) => openAsks(doc, worldId).find((ask) => isLift(ask) && isAbout(ask, card)) ?? null;

export function keptRefusal(doc, worldId, { card, why }, now) {
  const kept = dismissedAsks(doc, worldId, now).filter((ask) => isLift(ask) && isAbout(ask, card) && ask.lift.parkedAt === card.parked.at);
  const last = kept.at(-1);
  if (!last || (now - last.dismissedAt >= KEPT_QUIET_MS && !kept.some((ask) => sameWords(ask.why, why)))) return null;
  return keptError(card, ageWords(last.dismissedAt, now));
}

export const isSameBlock = (ask, card) => card?.parked?.at === ask.lift.parkedAt;

export function endedLifts(doc, cards) {
  const cardOf = (ask) => cards.find((card) => isAbout(ask, card));
  return Object.entries(doc.worlds).flatMap(([worldId, { open }]) => open.filter((ask) => isLift(ask) && !isSameBlock(ask, cardOf(ask))).map((ask) => ({ worldId, ask })));
}

export const hasLifts = (doc) => Object.values(doc.worlds).some(({ open }) => open.some(isLift));
