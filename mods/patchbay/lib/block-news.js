import { PATCHBAY_MARK } from "./coordinator-texts.js";
import { REPORT_KEEP_MS } from "./coordinator-report.js";
import { isCoordinator, reasonWords, refOf } from "./session-blocks.js";
import { oneLine } from "./state-lines.js";
import { liftedAloneText, liftedAskedText } from "./block-asks.js";

export const BLOCK_SETTLE_MS = 5000;

function sessionWords(card, projectName) {
  const place = [card.address, projectName && `project ${projectName}`, card.task && `task ${card.task}`].filter(Boolean).join(", ");
  return `"${oneLine(card.name, 80) ?? ""}"${place ? ` (${place})` : ""}`;
}

export const blockedText = (card, reason, projectName) => `${PATCHBAY_MARK} The owner blocked the session ${sessionWords(card, projectName)}: ${reasonWords(reason)}. Leave it alone: do not type into it, continue its work or start it anew until the owner lifts the block. To ask the owner to lift it: patchbay-unblock ${refOf(card)} --why "<why now>". Nothing to answer.`;

export const unblockedText = (card, projectName, gone = false) => `${PATCHBAY_MARK} The session ${sessionWords(card, projectName)} is no longer blocked${gone ? ": it was unblocked or removed" : ""}.`;

export const ASKED = Object.freeze({ lifted: "lifted", alone: "alone" });
export const withAsked = (known, card, asked) => ({ ...known, [card.id]: { ...(known[card.id] ?? { at: card.parked?.at, reason: card.parked?.reason, card: cardOf(card) }), asked } });

export const liftedText = ({ card, gone, asked }, projectName) => {
  if (gone || !asked) return unblockedText(card, projectName, gone);
  return asked === ASKED.lifted ? liftedAskedText(card) : liftedAloneText(card);
};

const cardOf = ({ id, name, worldId, projectId, task, address, star }) => ({ id, name, worldId, projectId, task, address, ...(star ? { star } : {}) });

function movedFrom(known, card, parkedIds) {
  return Object.keys(known).find((id) => known[id].at === card.parked.at && !parkedIds.has(id)) ?? null;
}

function follow(next, card, parkedIds) {
  const from = next[card.id] ? null : movedFrom(next, card, parkedIds);
  if (from === null) return;
  next[card.id] = next[from];
  delete next[from];
}

function noteBlocked(next, card, now) {
  const { at, reason } = card.parked, was = next[card.id];
  if (was?.at === at) {
    if (was.offAt) next[card.id] = { at, reason, card: was.card };
    return null;
  }
  if (now - at < BLOCK_SETTLE_MS) return null;
  next[card.id] = { at, reason, card: cardOf(card) };
  return now - at < REPORT_KEEP_MS && was?.reason !== reason ? { card, reason, lifted: false } : null;
}

function noteLifted(next, id, card, now) {
  const was = next[id];
  if (!was.offAt) {
    next[id] = { ...was, offAt: now };
    return null;
  }
  if (now - was.offAt < BLOCK_SETTLE_MS) return null;
  delete next[id];
  return { card: card ?? { ...was.card, address: null }, reason: was.reason, lifted: true, gone: !card, ...(was.asked ? { asked: was.asked } : {}) };
}

const sameKnown = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(b).every((id) => a[id] === b[id]);

export function blockNews(known, cards, now) {
  const watched = (cards ?? []).filter((card) => !isCoordinator(card));
  const parked = watched.filter((card) => card.parked);
  const parkedIds = new Set(parked.map((card) => card.id));
  const next = { ...known };
  for (const card of parked) follow(next, card, parkedIds);
  const blocked = parked.map((card) => noteBlocked(next, card, now));
  const lifted = Object.keys(next).filter((id) => !parkedIds.has(id))
    .map((id) => noteLifted(next, id, watched.find((card) => card.id === id), now));
  return { known: sameKnown(known, next) ? known : next, news: [...blocked, ...lifted].filter((item) => item && (item.asked || !item.card.star)) };
}
