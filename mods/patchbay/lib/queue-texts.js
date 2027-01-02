import { PATCHBAY_MARK } from "./coordinator-texts.js";
import { oneLine } from "./state-lines.js";

const ORDINALS = new Map([[1, "st"], [2, "nd"], [3, "rd"]]);
const TEENS = new Set([11, 12, 13]);
const named = (item) => `"${oneLine(item.name, 80) ?? ""}"`;

export const nth = (n) => `${n}${TEENS.has(n % 100) ? "th" : ORDINALS.get(n % 10) ?? "th"}`;
const placeWords = (place) => `${nth(place)} in the queue`;
const startWord = (item) => (item.kind === "wake" ? "woken" : "started");

export const QUEUE_NOT_READ = "Patchbay has not read its queue yet; nothing was started. Try again in a few seconds.";
export const QUEUE_NOT_SAVED = "Patchbay could not save the request; nothing was started. Try again in a few seconds.";
export const PRIORITY_ERROR = "The importance is one of: highest, high, medium, low, lowest.";
export const PROJECT_GONE = "its project is no longer in Patchbay";

const WAIT_FOR_IT = "Do not start it again: Patchbay does it by itself when a place frees and sends you a message then, or when it cannot.";

function whyWaits({ taken, starting, hasRoom, isSettling }) {
  if (isSettling) return "Patchbay has just started and first looks which sessions are at work";
  return hasRoom ? `${starting} others are just being started and it goes after them` : `${taken.length} sessions of this world are at work and there is no free place`;
}
export const queuedText = (item, { place, ...now }) => `${named(item)} is ${placeWords(place)}, importance ${item.priority}: ${whyWaits(now)}. ${WAIT_FOR_IT}`;

export const nameTaken = (item, isOthers) => `${named(item)} is in the queue already, ${isOthers ? "asked for by another session" : "with another task"}. Nothing was changed and this task was not taken: ask for it under another name.`;
export const notInLine = (name) => `No ${named({ name })} waits in the queue of this project.`;
export const NOT_YOURS_TO_CANCEL = "It was asked for by another session; only that one or the world's coordinator can take it out.";
export const cancelled = (item) => `${named(item)} is out of the queue and was not ${startWord(item)}.`;

export const alreadyQueued = (item, place, changed) => `${named(item)} is already ${placeWords(place)}${changed ? `; its importance is now ${item.priority}` : ""}. ${WAIT_FOR_IT}`;
export const alreadyStarting = (item) => `${named(item)} is being started already; nothing was started twice.`;
export const taskQueued = (item, task) => `Task ${oneLine(task, 60)} is already asked for as ${named(item)}, which has not begun yet. Nothing was started. Wait for that one, or leave out --task if this is different work.`;
export const alreadyRuns = (card) => `A session named "${oneLine(card.name, 80)}" is there already at ${card.address}. Nothing was started. To give it more, use patchbay-tell ${card.address} "<text>"; for other work choose another name.`;
export const otherWakeQueued = (item, place) => `${named(item)} is already ${placeWords(place)} to be woken, with another message. This message was not taken: send it when it is awake.`;

export const startedNews = (item, address) => `${PATCHBAY_MARK} ${named(item)} left the queue and is ${startWord(item)}${address ? ` at ${address}` : ""}. Nothing to answer.`;
export const failedNews = (item, reason) => `${PATCHBAY_MARK} ${named(item)} could not be ${startWord(item)}: ${reason} It stays in the queue with this reason and does not start by itself. ${item.kind === "wake"
  ? "Look at it with patchbay-state before waking it again." : "Put the cause right and ask for it again under the same name: it takes the place of this one."}`;

function returnedTask(item) {
  const words = item.kind === "wake" ? item.text : item.args.brief;
  return words ? ` ${item.kind === "wake" ? "The message" : "The brief"} it was to get:\n${words}` : "";
}
const openAt = (item, address) => `${named(item)}${address ? ` at ${address}` : ""}`;
export const heldNews = (item, address) => `${PATCHBAY_MARK} ${named(item)} is open${address ? ` at ${address}` : ""} but has not taken its brief yet: it may be asking for trust or a sign-in, and only the owner answers that. The brief is kept and goes by itself once the agent is ready; if the agent never says its state, it comes back to you. Do not start it again.`;
export const silentNews = (item, address, minutes) => `${PATCHBAY_MARK} ${openAt(item, address)} is open but in ${minutes} minutes did not say what state it is in, so its brief was not typed and Patchbay no longer tries.${address ? ` Look with hc read ${address}; when its box is ready, give it the brief with patchbay-tell ${address} "<text>".` : ""}${returnedTask(item)}`;
export const unsureNews = (item, address) => `${PATCHBAY_MARK} Patchbay could not confirm that ${openAt(item, address)} got its brief, and does not send it twice.${address ? ` See hc read ${address}.` : ""}`;
export const CLOSED_EARLY = "it was closed before it took its brief.";
export const returnedNews = (item, by = "The owner") => `${PATCHBAY_MARK} ${by} took ${named(item)} out of the queue, so it was not ${startWord(item)}. Do not start it again unless the owner asks.${returnedTask(item)}`;
