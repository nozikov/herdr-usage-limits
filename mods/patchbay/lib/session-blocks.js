import { ageWords, oneLine } from "./state-lines.js";

export const isCoordinator = (card) => card.coordinates != null || card.program?.coordinator === true;

const REASON_MAX = 500;
export const reasonWords = (reason) => oneLine(reason, REASON_MAX) ?? "no reason given";
const nameWords = (card) => `"${oneLine(card.name, 80) ?? ""}"`;
export const refOf = (card) => card.address ?? nameWords(card);

const REPO_BEFORE_NUMBER = /^.*#/;
export const bareKey = (key) => String(key ?? "").trim().replace(REPO_BEFORE_NUMBER, "").toLowerCase();
const comesBack = (card) => !card.closed || card.sleeping === true || Boolean(card.stopped);

export function blockedOnTask(cards, { worldId, projectId, key }) {
  const wanted = bareKey(key);
  if (!wanted) return null;
  return (cards ?? []).find((card) => card.parked && comesBack(card) && card.worldId === worldId && card.projectId === projectId && bareKey(card.task) === wanted) ?? null;
}

export function blockedTaskError(card) {
  const place = card.address ? ` (${card.address})` : "";
  return `The owner blocked the session ${nameWords(card)}${place} on this task: ${reasonWords(card.parked.reason)}. Nothing was started. To ask the owner to lift the block: patchbay-unblock ${refOf(card)} --why "<why now>"; then go on in that session.`;
}

export function unblockTarget(cards, worldId, ref) {
  const own = (cards ?? []).filter((card) => card.worldId === worldId && !isCoordinator(card));
  const exact = own.find((card) => card.id === ref || (card.address && card.address === ref));
  const named = own.filter((card) => card.name === ref);
  const blocked = named.filter((card) => card.parked);
  if (!exact && blocked.length > 1) {
    return { error: `Two blocked sessions are named "${ref}"; use the address or the id: ${blocked.map((card) => card.address ?? card.id).join(", ")}.` };
  }
  const card = exact ?? blocked[0] ?? named[0];
  if (!card) return { error: `No session "${ref}" in your world.` };
  return card.parked ? { card } : { error: `${nameWords(card)} is not blocked.` };
}

function whereabouts(card) {
  if (!card.closed) return "live";
  if (card.stopped) return "stopped by itself";
  return card.sleeping ? "asleep" : "closed";
}

function blockLine(card, now) {
  const facts = [whereabouts(card), card.projectId && `project ${card.projectId}`, card.task && `task ${card.task}`, ageWords(card.parked.at, now)].filter(Boolean);
  return `- ${card.address ?? `id ${card.id}`} ${nameWords(card)}, ${facts.join(", ")}: ${reasonWords(card.parked.reason)}`;
}

export function blockedBlock(cards, { worldId, projectId = null, now }) {
  const blocked = cards.filter((card) => card.parked && card.worldId === worldId && (projectId === null || card.projectId === projectId));
  if (!blocked.length) return null;
  return [`Blocked by the owner ${blocked.length} (do not type into them, continue their work or start it anew until the owner lifts the block)`,
    ...blocked.map((card) => blockLine(card, now))];
}
