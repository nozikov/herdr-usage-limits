import { shared } from "herdr";
import { readOwnerAsks, writeOwnerAsks } from "../io.js";
import { askerOf } from "../lib/state-summary.js";
import { staleBoot } from "../lib/jump.js";
import { TO_SESSION, isLift, parseAsks, serializeAsks, putAsk, changeAsk, withdrawAsk, isOf, openAsks, sharedAsks, askLines } from "../lib/owner-asks.js";
import { askRequest, askedSession, listedText, alreadyText, dismissedText, ASKS_ITSELF, ASK_COORDINATOR_ERROR, ASK_UNSAVED_ERROR, ASK_STARRED_ERROR, TALK_ASKED, answerGoesTo, takenOffText, notYours, ASKS_NOT_READ } from "../lib/owner-ask-request.js";
import { areAsksFresh, lastSaved, tellAsksSaved } from "./asks-fresh.js";
import { languageOf } from "./owner-answers.js";
import { t } from "../lib/i18n.js";
import { wordsOnNeed } from "../lib/words-on-need.js";
import { saveInTurn } from "./save-in-turn.js";
import { SESSIONS_BOARD, OWNER_ASKS } from "./shared.js";
import { NOT_LISTED } from "./agent-asks.js";

const LOAD_WAIT_MS = 1000;
const refused = (error) => ({ ok: false, error });

function asking(view, ask) {
  const board = shared(SESSIONS_BOARD);
  if (!view.ownerAsks || !view.config || !Array.isArray(board?.cards) || staleBoot(board, view.keysStart)) return { error: NOT_LISTED };
  const who = askerOf(view.config, board.cards, ask);
  return who.error ? { error: ASK_COORDINATOR_ERROR } : { ...who, cards: board.cards };
}

const asksToLift = (worlds) => Object.values(worlds).some((asks) => asks.some(isLift));
const refOf = ({ id, name, address }) => ({ id, name, address: address ?? null });
const askNow = (view, worldId, id) => openAsks(view.ownerAsks, worldId).find((ask) => ask.id === id);

function questionAsker(view, ask) {
  const who = asking(view, ask);
  if (who.error || who.coordinator) return who;
  if (who.card?.talk && who.card.star) return { error: ASK_STARRED_ERROR };
  return who.card?.talk ? { ...who, own: refOf(who.card) } : { error: ASK_COORDINATOR_ERROR };
}

function mayTouch(view, { worldId, own }, id) {
  return !own || openAsks(view.ownerAsks, worldId).some((ask) => ask.id === id && ask.own === true && isOf(ask.session, own));
}

function aimed({ session, card, own }, direct) {
  if (own) return { session, to: TO_SESSION, own: true };
  return { session: session ?? null, ...(direct && card?.coordinates == null ? { to: TO_SESSION } : {}) };
}

async function put(view, about, { ask, direct }) {
  const { worldId, card, own } = about;
  const r = await view.editOwnerAsks((doc) => putAsk(doc, worldId, { ...ask, ...aimed(about, direct) }, Date.now()));
  if (r.error) return refused(r.error);
  if (r.dismissedAt) return { ok: true, text: dismissedText(r.id) };
  const text = r.already ? alreadyText(r.id) : listedText(r.id, openAsks(view.ownerAsks, worldId).length);
  if (own) return { ok: true, text: `${text}${TALK_ASKED}` };
  return { ok: true, text: `${text}${answerGoesTo(askNow(view, worldId, r.id))}${card?.state === "waiting" ? ASKS_ITSELF : ""}` };
}

async function change(view, about, { id, change: fields, direct }) {
  const { worldId, session } = about;
  const r = await view.editOwnerAsks((doc) => changeAsk(doc, worldId, id, { ...fields, ...(session ? aimed(about, direct) : {}) }));
  return r.error ? refused(r.error) : { ok: true, text: `${id} is changed.${answerGoesTo(askNow(view, worldId, id))}` };
}

async function done(view, { worldId }, { id }) {
  const r = await view.editOwnerAsks((doc) => withdrawAsk(doc, worldId, id));
  return r.error ? refused(r.error) : { ok: true, text: takenOffText(id, openAsks(view.ownerAsks, worldId).length, r.lost) };
}

const readInTurn = (view) => saveInTurn(view, "asksWriting", () => readOwnerAsks().catch(() => undefined));
const saveLatest = (view) => saveInTurn(view, "asksWriting", () => writeOwnerAsks(serializeAsks(view.ownerAsks)));

const ACTIONS = { put, change, done };

const liftInWords = (language) => (ask) => (isLift(ask) ? { ...ask, text: t(language, "asks.lift", { name: ask.session.name }) } : ask);
const liftsInWords = (worlds, language) => Object.fromEntries(Object.entries(worlds).map(([worldId, asks]) => [worldId, asks.map(liftInWords(language))]));

export const ownerAsksMethods = {
  async loadOwnerAsks() {
    const isKnown = () => Boolean(this.ownerAsks) && areAsksFresh(this);
    if (isKnown()) return;
    const saved = lastSaved(), text = await readInTurn(this);
    if (text === undefined || isKnown()) return;
    const isFirst = !this.ownerAsks;
    this.ownerAsks = parseAsks(text);
    this.asksSavedSeen = saved;
    if (!isFirst && !this.leadsReports) return;
    if (this.published) delete this.published[OWNER_ASKS];
    this.publishOwnerAsks();
  },

  async ownerAsksInTime(cx) {
    if (!this.ownerAsks || !areAsksFresh(this)) await Promise.race([this.loadOwnerAsks(), cx.sleep(LOAD_WAIT_MS)]);
  },

  publishOwnerAsks() {
    const worlds = liftsInWords(this.asksWithRoom(sharedAsks(this.ownerAsks)), this.config?.language);
    this.asksSaidIn = languageOf(this);
    if (!Object.keys(worlds).length && !shared(OWNER_ASKS)) return;
    (this.published ??= {})[OWNER_ASKS] ??= JSON.stringify(shared(OWNER_ASKS));
    this.share(OWNER_ASKS, { worlds, ...(asksToLift(worlds) ? { words: wordsOnNeed(this.config?.language, "asks") } : {}) });
  },

  async editOwnerAsks(edit) {
    if (!areAsksFresh(this)) await this.loadOwnerAsks();
    if (!areAsksFresh(this)) return { error: ASK_UNSAVED_ERROR };
    const was = this.ownerAsks, r = edit(was);
    const next = r.worlds ? r : r.doc ?? was;
    if (r.error || next === was) return r;
    this.ownerAsks = next;
    const saved = await saveLatest(this);
    if (!saved && this.ownerAsks === next) this.ownerAsks = was;
    if (saved) tellAsksSaved(this);
    this.publishOwnerAsks();
    return saved ? r : { error: ASK_UNSAVED_ERROR };
  },

  async questionAnswer(ask, cx) {
    await this.ownerAsksInTime(cx);
    const who = questionAsker(this, ask);
    if (who.error) return refused(who.error);
    const request = askRequest(ask.args);
    if (request.error) return refused(request.error);
    if (request.id && !mayTouch(this, who, request.id)) return refused(notYours(request.id));
    const about = who.own ? { session: who.own } : askedSession(who.cards, who.worldId, request.session);
    return about.error ? refused(about.error) : ACTIONS[request.action](this, { ...who, ...about }, request);
  },

  ownerAskLines(worldId, now) {
    return this.ownerAsks ? askLines(this.ownerAsks, worldId, now) : [ASKS_NOT_READ];
  },
};
