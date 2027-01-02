import { PATCHBAY_MARK } from "./coordinator-texts.js";
import { isCoordinator, reasonWords } from "./session-blocks.js";
import { mayManage } from "./session-close.js";
import { oneLine } from "./state-lines.js";

export const TELL_MAX = 20000;
export const TELL_KEEP_MS = 24 * 3600 * 1000;
export const TOLD_MARK = `${PATCHBAY_MARK} Message from `;
export const WHY = Object.freeze({ off: "off", star: "star", blocked: "blocked", asks: "asks", asleep: "asleep", closed: "closed", draft: "draft", unseen: "unseen", disk: "disk", day: "day", cancelled: "cancelled" });

const named = (name) => `"${oneLine(name, 80) ?? ""}"`;
const at = (card) => (card.address ? `${named(card.name)} (${card.address})` : named(card.name));

export const TELL_SESSION_ERROR = "Only a Patchbay session can write to sessions, and this terminal is not one.";
export const TELL_EMPTY_ERROR = "The message is empty. Nothing was sent.";
export const TELL_LONG_ERROR = `The message is longer than ${TELL_MAX} characters. Nothing was sent.`;

export function tellText({ card, coordinator }, worldName, message) {
  const from = coordinator ? `the coordinator of the world ${named(worldName)}` : `the session ${named(card.name)}`;
  return `${TOLD_MARK}${from} (${card.address}), not from the owner:\n${String(message).trim()}`;
}
export const saidIn = (text) => text.slice(text.indexOf("\n") + 1);

function found(cards, asker, ref) {
  const own = (cards ?? []).filter((card) => card.worldId === asker.worldId && !isCoordinator(card) && card.id !== asker.id);
  const exact = own.find((card) => card.id === ref || (card.address && card.address === ref));
  const same = own.filter((card) => card.name === ref), live = same.filter((card) => !card.closed);
  const fits = live.length ? live : same;
  if (!exact && fits.length > 1) return { error: `${fits.length} sessions are named "${ref}"; use the address or the id: ${fits.map((card) => card.address ?? card.id).join(", ")}. Nothing was sent.` };
  const card = exact ?? fits[0];
  return card ? { card } : { error: `No session "${ref}" in your world. Nothing was sent. patchbay-state lists yours.` };
}

export function tellTarget(cards, asker, ref) {
  const { card, error } = found(cards, asker, ref);
  if (error) return { error };
  return mayManage(asker, card) ? { card } : { error: `${named(card.name)} was not started by you; only its starter or the world's coordinator can write to it. Nothing was sent.` };
}

const REFUSALS = {
  [WHY.off]: () => "Writing to sessions is off in Patchbay settings (Settings \u2192 Coordinator). Nothing was sent. Tell the owner which session must know and what.",
  [WHY.star]: (card) => `The owner leads ${at(card)}: nobody types into it. Nothing was sent. Tell the owner here what it must know.`,
  [WHY.blocked]: (card) => `The owner blocked ${at(card)}: ${reasonWords(card.parked?.reason)}. Nothing was sent. Only the owner lifts the block; to ask for it: patchbay-unblock ${card.address ?? card.id} --why "<why now>".`,
  [WHY.asks]: (card) => `${at(card)} asks something on its screen; only the owner answers that. Nothing was sent. Send it again after the answer.`,
  [WHY.asleep]: (card) => `${named(card.name)} is asleep. Nothing was sent. To wake it with this message: patchbay-wake ${card.id} "<text>".`,
  [WHY.closed]: (card) => `${named(card.name)} is closed and cannot be woken. Nothing was sent.`,
  [WHY.cancelled]: (card) => `The owner cancelled your message to ${at(card)}. Do not send it again unless the owner asks.`,
};
export const refusalOf = (why, card) => REFUSALS[why](card);

const takeBack = (card) => `To take it back: patchbay-tell ${card.address ?? card.id} --cancel.`;
const WAITS = {
  [WHY.draft]: (card) => `Waiting: the owner has unfinished text in the input box of ${at(card)}. Your message goes by itself after that; do not send it again. ${takeBack(card)}`,
  [WHY.asks]: (card) => `Waiting: ${at(card)} asks something on its screen, and only the owner answers that. Your message goes by itself after that; do not send it again. ${takeBack(card)}`,
  [WHY.unseen]: (card) => `Waiting: Patchbay cannot see the input box of ${at(card)}. Your message goes by itself when it can; do not send it again. ${takeBack(card)}`,
  [WHY.disk]: (card) => `Waiting: the disk does not take Patchbay's note that your message to ${at(card)} goes, and without it the message could go twice. It goes by itself when the disk takes it; do not send it again. ${takeBack(card)}`,
};
export const waitingOf = (why, card) => WAITS[why](card);

export const deliveredText = (card, isMidTurn) => `Delivered to ${at(card)}.${isMidTurn ? " It is in the middle of a turn and reads the message when it can." : ""}`;
export const waitsAlready = (card) => `This message to ${at(card)} is waiting already; nothing was added.`;
export const takenBack = (card) => `Your message to ${at(card)} is taken back; it was not sent.`;
export const noneToTakeBack = (card) => `No message of yours to ${at(card)} is waiting.`;
export const beingTyped = (card) => `Your message to ${at(card)} is being typed right now and cannot be taken back.`;
export const unsureText = (card) => `Patchbay could not confirm that the message reached ${at(card)}. See hc read ${card.address ?? card.id} before sending it again.`;

const STAYED = {
  [WHY.draft]: "the owner's unfinished text stayed in its input box",
  [WHY.asks]: "the question on its screen stayed unanswered",
  [WHY.unseen]: "Patchbay could not see its input box",
  [WHY.disk]: "the disk did not take Patchbay's notes",
};
const LATE = {
  [WHY.off]: () => "writing to sessions was switched off in Patchbay settings meanwhile",
  [WHY.star]: () => "the owner leads the session now",
  [WHY.blocked]: () => "the owner blocked the session meanwhile",
  [WHY.asleep]: () => "the session fell asleep meanwhile",
  [WHY.closed]: () => "the session was closed meanwhile",
  [WHY.day]: (waited) => `it waited for a day, and ${STAYED[waited] ?? STAYED[WHY.unseen]}`,
};

export function lateNews(why, card, waited) {
  if (why === WHY.cancelled) return `${PATCHBAY_MARK} ${refusalOf(why, card)}`;
  return `${PATCHBAY_MARK} Your message to ${at(card)} was not sent: ${LATE[why](waited)}.`;
}
export const unsureNews = (card) => `${PATCHBAY_MARK} ${unsureText(card)}`;
