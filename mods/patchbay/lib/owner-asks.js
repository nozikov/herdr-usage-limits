import { ageWords, oneLine } from "./state-lines.js";

export const ASKS_MAX = 30;
export const DISMISSED_SHOWN_MS = 7 * 24 * 3600 * 1000;
const DISMISSED_KEPT = 20;
const ANSWERED_KEPT = 20;
export const TO_SESSION = "session";

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
export const isLift = (ask) => Number.isFinite(ask?.lift?.parkedAt);
const isAsk = (a) => isObject(a) && typeof a.id === "string" && typeof a.text === "string" && Number.isFinite(a.at) && (a.lift === undefined || (isLift(a) && isObject(a.session)));
const asksIn = (list) => (Array.isArray(list) ? list.filter(isAsk) : []);
const NO_WORLD = Object.freeze({ next: 1, open: [], dismissed: [] });
const answeredIn = (w) => (asksIn(w.answered).length ? { answered: asksIn(w.answered) } : {});
const worldIn = (w) => ({ next: Number.isInteger(w.next) ? w.next : 1, open: asksIn(w.open), dismissed: asksIn(w.dismissed), ...answeredIn(w) });

export function parseAsks(text) {
  let doc = null;
  try { doc = JSON.parse(text ?? "null"); } catch {}
  const worlds = isObject(doc?.worlds) ? doc.worlds : {};
  return { version: 1, worlds: Object.fromEntries(Object.entries(worlds).filter(([, w]) => isObject(w)).map(([id, w]) => [id, worldIn(w)])) };
}

export const serializeAsks = (doc) => `${JSON.stringify(doc, null, 1)}\n`;

const worldOf = (doc, id) => (Object.hasOwn(doc.worlds, id) ? doc.worlds[id] : NO_WORLD);
const withWorld = (doc, id, change) => ({ ...doc, worlds: { ...doc.worlds, [id]: { ...worldOf(doc, id), ...change } } });
export const openAsks = (doc, worldId) => worldOf(doc, worldId).open;
const askOf = (doc, worldId, id) => openAsks(doc, worldId).find((a) => a.id === id) ?? null;

export const dismissedAsks = (doc, worldId, now) => worldOf(doc, worldId).dismissed.filter((a) => shownDays(a.dismissedAt, now));

const shownDays = (at, now) => now - at <= DISMISSED_SHOWN_MS;
export const answeredAsks = (doc, worldId, now) => (worldOf(doc, worldId).answered ?? []).filter((a) => shownDays(a.answeredAt, now));

export const goesToSession = (ask) => ask?.to === TO_SESSION && Boolean(ask.session);
export const isOf = (session, card) => Boolean(session && card) && (session.id === card.id || (card.formerIds ?? []).includes(session.id));
export const isAbout = (ask, card) => isOf(ask?.session, card);
export const asksAbout = (doc, worldId, card) => openAsks(doc, worldId).filter((ask) => isAbout(ask, card));

const plain = (text) => text.toLowerCase().replace(/[\s\p{P}]+/gu, " ").trim();
const sameSession = (a, b) => (a && b ? a.id === b.id || Boolean(a.address && a.address === b.address) : !a && !b);
export const sameWords = (a, b) => plain(a) === plain(b);
const sameAsk = (a, b) => isLift(a) === isLift(b) && (isLift(a) || sameWords(a.text, b.text)) && sameSession(a.session, b.session) && a.to === b.to;

export function putAsk(doc, worldId, ask, at) {
  const world = worldOf(doc, worldId);
  const had = world.open.find((a) => sameAsk(a, ask));
  if (had) return { doc, id: had.id, already: true };
  const refused = isLift(ask) ? null : dismissedAsks(doc, worldId, at).find((a) => sameAsk(a, ask));
  if (refused) return { doc, id: refused.id, dismissedAt: refused.dismissedAt };
  if (world.open.length >= ASKS_MAX) return { doc, error: `The owner's list holds at most ${ASKS_MAX} questions; take off what is settled first.` };
  const id = `q${world.next}`;
  return { id, doc: withWorld(doc, worldId, { next: world.next + 1, open: [...world.open, { id, ...ask, at }] }) };
}

export const isOnItsWay = (ask) => Boolean(ask.answer) && !ask.answer.failed;
const ANSWERED_ERROR = (id) => `The owner has answered ${id} already; the answer is on its way.`;
const LIFT_FIXED_ERROR = "A request to lift a block is not changed: take it back with patchbay-unblock <session> --cancel and ask again.";
const noAsk = (id) => ({ error: `No open question "${id}"; patchbay-state lists them.` });
const replaced = (doc, worldId, id, make) => withWorld(doc, worldId, { open: openAsks(doc, worldId).map((a) => (a.id === id ? make(a) : a)) });
const without = (doc, worldId, id) => openAsks(doc, worldId).filter((a) => a.id !== id);

export function changeAsk(doc, worldId, id, change) {
  const ask = askOf(doc, worldId, id);
  if (!ask) return noAsk(id);
  if (isLift(ask)) return { error: LIFT_FIXED_ERROR };
  if (ask.answer) return { error: ANSWERED_ERROR(id) };
  const { to: _aim, ...unaimed } = ask;
  return { id, doc: replaced(doc, worldId, id, () => ({ ...(change.session ? unaimed : ask), ...change })) };
}

export function withdrawAsk(doc, worldId, id) {
  const ask = askOf(doc, worldId, id);
  if (!ask) return noAsk(id);
  if (isOnItsWay(ask)) return { error: ANSWERED_ERROR(id) };
  return { id, lost: ask.answer?.text ?? null, doc: withWorld(doc, worldId, { open: without(doc, worldId, id) }) };
}

export function dismissAsk(doc, worldId, id, at) {
  const ask = askOf(doc, worldId, id);
  if (!ask) return doc;
  const { answer: _gone, ...kept } = ask;
  return withWorld(doc, worldId, { open: without(doc, worldId, id),
    dismissed: [...worldOf(doc, worldId).dismissed, { ...kept, dismissedAt: at }].slice(-DISMISSED_KEPT) });
}

export function answerAsk(doc, worldId, id, text, at) {
  const words = String(text ?? "").trim();
  const ask = askOf(doc, worldId, id);
  return words && ask && !isLift(ask) ? replaced(doc, worldId, id, (a) => ({ ...a, answer: { text: words, at } })) : doc;
}

export function takeBack(doc, worldId, id) {
  return askOf(doc, worldId, id)?.answer ? replaced(doc, worldId, id, ({ answer: _gone, ...a }) => a) : doc;
}

export function answersToSend(doc) {
  return Object.entries(doc.worlds).flatMap(([worldId, w]) => w.open.filter((open) => open.answer && !open.answer.failed)
    .map((open) => ({ worldId, open, ask: { id: open.id, at: open.answer.at }, ...(goesToSession(open) ? { to: open.session } : {}) }))).sort((a, b) => a.ask.at - b.ask.at);
}

export function answerFailed(doc, worldId, id, { reason, answeredAt }) {
  return askOf(doc, worldId, id)?.answer?.at === answeredAt ? replaced(doc, worldId, id, (a) => ({ ...a, answer: { ...a.answer, failed: reason } })) : doc;
}

export function answerDelivered(doc, worldId, id, answeredAt) {
  const ask = askOf(doc, worldId, id);
  if (ask?.answer?.at !== answeredAt) return doc;
  const { answered = [] } = worldOf(doc, worldId);
  return withWorld(doc, worldId, { open: without(doc, worldId, id), ...(goesToSession(ask) ? { answered: [...answered, { ...ask, answeredAt }].slice(-ANSWERED_KEPT) } : {}) });
}

const isSettledInItsChat = (ask, wroteAt) => goesToSession(ask) && wroteAt > (ask.answer?.at ?? ask.at) && (!ask.answer || Boolean(ask.answer.failed));

export function settledInChat(doc, ownerWroteAt) {
  const worlds = Object.entries(doc.worlds).map(([id, w]) => [id, w, w.open.filter((ask) => !isSettledInItsChat(ask, ownerWroteAt(id, ask)))]);
  return worlds.every(([, w, open]) => open.length === w.open.length) ? doc
    : { ...doc, worlds: Object.fromEntries(worlds.map(([id, w, open]) => [id, open.length === w.open.length ? w : { ...w, open }])) };
}

const nowOf = (ask, card) => ({ ...ask, session: { ...ask.session, id: card.id, address: card.address ?? ask.session.address ?? null } });
const hasMoved = (session, card) => Boolean(card) && (card.id !== session.id || Boolean(card.address && card.address !== session.address));

export function followSessions(doc, cards) {
  const cardOf = (ask) => (ask.session ? (cards ?? []).find((card) => isAbout(ask, card)) : null);
  const moved = (w) => w.open.some((ask) => ask.session && hasMoved(ask.session, cardOf(ask)));
  if (!Object.values(doc.worlds).some(moved)) return doc;
  const followed = (ask) => (ask.session && hasMoved(ask.session, cardOf(ask)) ? nowOf(ask, cardOf(ask)) : ask);
  return { ...doc, worlds: Object.fromEntries(Object.entries(doc.worlds).map(([id, w]) => [id, { ...w, open: w.open.map(followed) }])) };
}

export const namesSessions = (doc) => Object.values(doc.worlds).some((w) => w.open.some((ask) => ask.session));
export const hasSessionAsks = (doc) => Object.values(doc.worlds).some((w) => w.open.some(goesToSession));

export function withoutSessions(doc, { ids, at }) {
  const gone = new Set(ids), left = (w) => w.open.filter((ask) => !(goesToSession(ask) && ask.at < at && gone.has(ask.session.id)));
  const worlds = Object.entries(doc.worlds);
  return worlds.every(([, w]) => left(w).length === w.open.length) ? doc
    : { ...doc, worlds: Object.fromEntries(worlds.map(([id, w]) => [id, { ...w, open: left(w) }])) };
}

export const sharedAsks = (doc) => Object.fromEntries(Object.entries(doc.worlds).filter(([, w]) => w.open.length).map(([id, w]) => [id, w.open]));

export const answerText = (ask) => `[Owner's answer to ${ask.id}${ask.session ? ` / ${ask.session.name}` : ""}] ${ask.text}\n${ask.answer.text}`;

const aboutWords = (ask) => (ask.session ? ` about "${oneLine(ask.session.name, 60)}"${ask.session.address ? ` (${ask.session.address})` : ""}` : "");
const answerGoes = (ask) => (goesToSession(ask) ? "to that session" : "to you");
function answerWords(ask) {
  if (!ask.answer) return goesToSession(ask) ? ", the answer goes straight to that session" : "";
  return isOnItsWay(ask) ? `, answered, the answer is on its way ${answerGoes(ask)}` : `, answered, but the answer did not get through ${answerGoes(ask)} (${ask.answer.failed}): "${oneLine(ask.answer.text, 200)}"`;
}

const liftLine = (ask, now) => `- ${ask.id} asks to lift the block${aboutWords(ask)}, ${ageWords(ask.at, now)}; only the owner's button lifts it`;
const askLine = (ask, now) => (isLift(ask) ? liftLine(ask, now) : `- ${ask.id} "${oneLine(ask.text, 200)}"${aboutWords(ask)}, ${ageWords(ask.at, now)}${answerWords(ask)}`);
const dismissedLine = (ask) => (isLift(ask) ? `- ${ask.id} the owner kept the block${aboutWords(ask)}` : `- ${ask.id} "${oneLine(ask.text, 200)}"${aboutWords(ask)}`);
const answeredLine = (ask) => `- ${ask.id} "${oneLine(ask.text, 200)}"${aboutWords(ask)}: "${oneLine(ask.answer.text, 200)}"`;

export function askLines(doc, worldId, now) {
  const open = openAsks(doc, worldId), dismissed = dismissedAsks(doc, worldId, now);
  const answered = answeredAsks(doc, worldId, now);
  if (!open.length && !dismissed.length && !answered.length) return null;
  return [...(open.length ? [`Questions waiting for the owner ${open.length} (patchbay-ask --done <id> takes one off)`, ...open.map((a) => askLine(a, now))] : []),
    ...(answered.length ? [`Answered by the owner straight to the session (nothing for you to pass on) ${answered.length}`, ...answered.map(answeredLine)] : []),
    ...(dismissed.length ? [`Dismissed by the owner without an answer (do not ask these again) ${dismissed.length}`,
      ...dismissed.map(dismissedLine)] : [])];
}
