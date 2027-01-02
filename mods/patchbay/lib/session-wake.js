import { PATCHBAY_MARK } from "./coordinator-texts.js";
import { isCoordinator, reasonWords, refOf } from "./session-blocks.js";
import { mayManage } from "./session-close.js";
import { oneLine } from "./state-lines.js";

export const WAKE_GIVE_UP_MS = 90000;
export const WAKE_ANSWER_BY_MS = 100000;
export const WOKEN_MARK = `${PATCHBAY_MARK} Woken by `;

export const WAKE_SESSION_ERROR = "Only a Patchbay session can wake sessions.";
export const WAKE_OFF_ERROR = "Starting sessions is off in Patchbay settings (Settings \u2192 Starting sessions), and waking one starts its agent. Propose it to the owner instead.";

const named = (name) => `"${oneLine(name, 80) ?? ""}"`;
const nothingSent = (hasText) => (hasText ? " The message was not sent." : "");
const lookAt = (address) => `See hc read ${address}`;

export function wakeText({ card, coordinator }, worldName, message) {
  const text = String(message ?? "").trim();
  if (!text) return "";
  const from = coordinator ? `the coordinator of the world ${named(worldName)}` : `the session ${named(card.name)}`;
  return `${WOKEN_MARK}${from} (${card.address}), who says:\n${text}`;
}

const stateOf = (card) => (card.closed ? "asleep" : `awake at ${card.address}`);
const sameNames = (ref, cards) => `${cards.length} sessions are named "${ref}"; use the id: ${cards.map((card) => `${card.id} (${stateOf(card)})`).join(", ")}.`;

function found(cards, asker, ref) {
  const own = (cards ?? []).filter((card) => card.worldId === asker.worldId && !isCoordinator(card) && (card.closed || card.address));
  const exact = own.find((card) => card.id === ref || (card.address && card.address === ref));
  const same = own.filter((card) => card.name === ref);
  if (!exact && same.length > 1) return { error: sameNames(ref, same) };
  const card = exact ?? same[0];
  return card ? { card } : { error: `No session "${ref}" in your world, awake or asleep. patchbay-state lists the sleeping ones with their ids.` };
}

export function heldBack(card) {
  if (card.star) return `The owner leads ${named(card.name)}: nobody wakes it or types into it unless the owner asks.`;
  if (card.parked) return `The owner blocked ${named(card.name)}: ${reasonWords(card.parked.reason)}. It stays asleep until the owner lifts the block.`;
  return null;
}

export function wakeTarget(cards, asker, ref) {
  const { card, error } = found(cards, asker, ref);
  if (error) return { error };
  if (!mayManage(asker, card)) return { error: `${named(card.name)} was not started by you; only its starter or the world's coordinator can wake it.` };
  const held = heldBack(card);
  if (held) return { error: held };
  if (card.closed && !card.resumable) return { error: `${named(card.name)} cannot be woken: Patchbay does not know its conversation or its folder.` };
  return { card };
}

export function alreadyAwake(card, hasText) {
  const words = `${named(card.name)} is awake already at ${card.address}`;
  return hasText ? { ok: false, error: `${words}. The message was not sent: use patchbay-tell ${card.address} "<text>".` } : { ok: true, text: `${words}.` };
}

export const noFolderError = (card) => `${named(card.name)} was not woken: its folder ${card.dir ?? ""} is gone, and it is never opened anywhere else.`;

export const wokenAnswer = (card, hasText) => ({ ok: true, text: `Woke ${named(card.name)} (${card.address})${hasText ? "; the message is delivered" : ""}.` });

export const dialogAnswer = (card, hasText) => ({ ok: false,
  error: `${named(card.name)} is open at ${card.address} but asks something on its screen (trust, sign-in or a permission); only the owner answers that.${nothingSent(hasText)} ${lookAt(card.address)}.` });

export const closedAnswer = (card, hasText) => ({ ok: false, error: `${named(card.name)} was closed while it was starting.${nothingSent(hasText)}` });

export function unsureAnswer(card) {
  const [place, look] = card.address ? [`is awake at ${card.address}`, lookAt(card.address)] : ["was woken and is closed again", "Look at its conversation"];
  return { ok: false, error: `${named(card.name)} ${place}, but Patchbay could not confirm that the message arrived. ${look} before sending it again.` };
}

export function tooLateAnswer(name, card, hasText) {
  if (!card?.address) return { ok: false, error: `${named(name)} did not open in ${WAKE_GIVE_UP_MS / 1000} s.${nothingSent(hasText)} Check patchbay-state before trying again.` };
  const why = card.state === "working" ? "is busy with a turn" : "did not show its message box: it may be asking for trust or a sign-in";
  return { ok: false, error: `${named(name)} is open at ${refOf(card)} but ${why}.${nothingSent(hasText)} ${lookAt(card.address)}.` };
}
