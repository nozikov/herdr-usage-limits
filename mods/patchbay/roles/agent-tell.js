import { askerOf } from "../lib/state-summary.js";
import { REPORT_KEEP_MS } from "../lib/coordinator-report.js";
import { TELL_EMPTY_ERROR, TELL_LONG_ERROR, TELL_MAX, TELL_SESSION_ERROR, WHY, refusalOf, saidIn, tellTarget, tellText, unsureText, waitsAlready } from "../lib/session-tell.js";
import { STATES } from "../lib/told.js";
import { writeAnswer } from "../io.js";
import { ANSWER_LATER, NOT_LISTED } from "./agent-asks.js";
import { isLive } from "./answer-wake.js";
import { claimLead } from "./report-lead.js";
import { keepWaiting } from "./reports-kept.js";
import { reportCards } from "./report-place.js";
import { asksNow, refusedFor, takeBackTold, toldBy } from "./tell-ends.js";
import { noteTold } from "./told-notes.js";

const TELL_ANSWER_BY_MS = 100000;
const refused = (error) => ({ ok: false, error });

function requestOf(view, ask) {
  const cards = reportCards(view);
  if (!cards) return { error: NOT_LISTED };
  const who = askerOf(view.config, cards, ask);
  if (who.error || !who.card) return { error: TELL_SESSION_ERROR };
  const { card, error } = tellTarget(cards, { ...who.card, worldId: who.worldId }, ask.args?.session);
  return error ? { error } : { who, card };
}

function textRefused(text) {
  if (!text) return TELL_EMPTY_ERROR;
  return text.length > TELL_MAX ? TELL_LONG_ERROR : null;
}

function whyNot(view, by, card) {
  const why = refusedFor(view, by, card);
  if (why) return why;
  if (!isLive(card)) return card.resumable ? WHY.asleep : WHY.closed;
  return asksNow(card) ? WHY.asks : null;
}

const lastAt = (view) => Math.max(0, ...view.reportsWaiting.map((entry) => entry.at));

function entryOf(view, { who, card }, text) {
  const at = Math.max(Date.now(), lastAt(view) + 1), world = view.config.worlds.find((item) => item.id === who.worldId);
  const by = { id: who.card.id, name: who.card.name, address: who.card.address, coordinator: who.coordinator };
  return { worldId: who.worldId, cardId: card.id, to: { id: card.id, name: card.name, address: card.address }, text: tellText(who, world.name || world.id, text),
    tell: { key: `${at}-${card.address ?? card.id}`, by }, at, until: at + REPORT_KEEP_MS };
}

const sameTold = (view, { who, card }, text) => toldBy(view, who.card, card).some((entry) => saidIn(entry.text) === text && !entry.cancelledAt);

function outcome(view, { tell }, card, cx) {
  view.tellers ??= new Map();
  const settled = new Promise((resolve) => { view.tellers.set(tell.key, resolve); });
  return Promise.race([settled, cx.sleep(TELL_ANSWER_BY_MS).then(() => { view.tellers.delete(tell.key); return refused(unsureText(card)); })]);
}

export const agentTellMethods = {
  async tellResult(ask, cx) {
    const { who, card, error } = requestOf(this, ask);
    if (error) return refused(error);
    if (!claimLead(this)) return refused(NOT_LISTED);
    if (!this.areReportsRead) await this.takeReportsFromDisk();
    if (!this.areReportsRead) return refused(NOT_LISTED);
    if (ask.args?.cancel === true) return takeBackTold(this, who.card, card);
    const text = String(ask.args?.text ?? "").trim(), isBad = textRefused(text);
    if (isBad) return refused(isBad);
    const entry = entryOf(this, { who, card }, text), why = whyNot(this, entry.tell.by, card);
    if (why) {
      await noteTold(this, { ...entry.tell, to: entry.to, text: saidIn(entry.text), at: entry.at }, STATES.refused, why).catch(() => {});
      return refused(refusalOf(why, card));
    }
    if (sameTold(this, { who, card }, text)) return { ok: true, text: waitsAlready(card) };
    this.reportsWaiting.push(entry);
    keepWaiting(this);
    const answer = outcome(this, entry, card, cx);
    this.reportsTick(cx);
    return answer;
  },

  tellAnswer(ask, cx, name) {
    cx.spawn(async (cx) => { await writeAnswer(name, await this.tellResult(ask, cx)); });
    return ANSWER_LATER;
  },
};
