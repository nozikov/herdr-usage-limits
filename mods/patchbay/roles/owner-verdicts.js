import { setShared, shared } from "herdr";
import { answerAsk, dismissAsk, isAbout, isLift, openAsks, takeBack, withdrawAsk } from "../lib/owner-asks.js";
import { ASK_LIMITS } from "../lib/owner-ask-request.js";
import { ASKED } from "../lib/block-news.js";
import { endedLifts, hasLifts, isSameBlock, keptText } from "../lib/block-asks.js";
import { askedAbout, noteAsked } from "./block-news.js";
import { keepCard } from "./report-cards.js";
import { reportCards } from "./report-place.js";
import { sendNews } from "./news-to-lead.js";
import { mayRun } from "./queue-lease.js";
import { areAsksFresh } from "./asks-fresh.js";
import { notePressed } from "./herdr-run.js";
import { pressOnTold } from "./tell-ends.js";
import { postAct } from "./session-acts.js";
import { OWNER_VERDICTS } from "./shared.js";

const VERDICT_KEPT_MS = 10000;
const LIFT_POLL_MS = 250, LIFT_WAIT_MS = 8000, GONE_SETTLE_MS = 5000;

const pressedNow = () => (Array.isArray(shared(OWNER_VERDICTS)) ? shared(OWNER_VERDICTS) : []);
const isFresh = ({ at }) => Math.abs(Date.now() - at) < VERDICT_KEPT_MS;
const askNow = (view, { world, id }) => openAsks(view.ownerAsks, world).find((ask) => ask.id === id) ?? null;
const cardAsked = (view, ask) => reportCards(view)?.find((card) => isAbout(ask, card)) ?? null;
const isStillBlocked = (view, ask) => { const card = cardAsked(view, ask); return !card || isSameBlock(ask, card); };

const ON_QUESTION = {
  answer(view, { key, world, id, text }) {
    const at = Date.now();
    if (!view.pressedBefore.has(key)) notePressed(world, { id, at });
    return view.editOwnerAsks((doc) => answerAsk(doc, world, id, String(text ?? "").slice(0, ASK_LIMITS.answer), at));
  },
  dismiss: (view, { world, id }) => view.editOwnerAsks((doc) => dismissAsk(doc, world, id, Date.now())),
  back: (view, { world, id }) => view.editOwnerAsks((doc) => takeBack(doc, world, id)),
};

async function lift(view, press, ask, cx) {
  const card = cardAsked(view, ask);
  if (!card || !isSameBlock(ask, card) || view.pressedBefore.has(press.key)) return;
  noteAsked(view, card, ASKED.lifted);
  postAct("unpark", card.id, { upTo: ask.lift.parkedAt });
  for (let waited = 0; waited < LIFT_WAIT_MS && isStillBlocked(view, ask); waited += LIFT_POLL_MS) await cx.sleep(LIFT_POLL_MS);
}

async function keep(view, { world, id }, ask, cx) {
  const saved = await view.editOwnerAsks((doc) => dismissAsk(doc, world, id, Date.now()));
  if (saved.error) return;
  const text = keptText(ask.session), card = cardAsked(view, ask);
  if (card) keepCard(cx, { config: view.config, text, card, kind: "kept" });
  sendNews(view, { worldId: world, text });
}

const ON_LIFT = { lift, keep, dismiss: keep };

async function obey(view, press, cx) {
  if (isForLeader(press)) { pressOnTold(view, press); return; }
  await view.loadOwnerAsks();
  const ask = askNow(view, press);
  if (!ask) return;
  const acts = isLift(ask) ? ON_LIFT : ON_QUESTION;
  if (Object.hasOwn(acts, press.action)) await acts[press.action](view, press, ask, cx);
}

const ON_TOLD = new Set(["untell", "retell"]);
const isForLeader = (press) => ON_TOLD.has(press.action);

function takePresses(view) {
  const presses = pressedNow(), left = mayRun(view) ? [] : presses.filter(isForLeader);
  if (presses.length === left.length || !reportCards(view)) return [];
  setShared(OWNER_VERDICTS, left);
  return presses.filter((press) => !left.includes(press) && isFresh(press));
}

const hasAsks = (view) => view.reportsWaiting.some((entry) => entry.tell) || Object.values(view.ownerAsks?.worlds ?? {}).some(({ open }) => open.length > 0);

function isGoneForGood(view, { ask }) {
  const now = Date.now(), seen = (view.liftsGone ??= new Map());
  if (!seen.has(ask.id)) seen.set(ask.id, now);
  return askedAbout(ask.session.id) === ASKED.lifted || now - seen.get(ask.id) >= GONE_SETTLE_MS;
}

function noteLiftedAlone(view, worldId, ask, cards) {
  const card = cards.find((item) => isAbout(ask, item)), told = (view.liftsTold ??= new Set()), lifted = `${worldId}/${ask.id}/${ask.at}`;
  if (told.has(lifted)) return;
  told.add(lifted);
  if (card && !card.parked && askedAbout(card.id) !== ASKED.lifted) noteAsked(view, { ...card, parked: { at: ask.lift.parkedAt, reason: ask.lift.reason } }, ASKED.alone);
}

export const ownerVerdictsMethods = {
  initVerdicts() {
    this.pressedBefore = new Set(pressedNow().map((press) => press.key));
  },

  verdictsTick(cx) {
    if (!this.isRedrawn && !hasAsks(this)) return;
    this.isRedrawn = false;
    if (!pressedNow().length) return;
    if (!this.ownerAsks) { cx.spawn(() => this.loadOwnerAsks()); return; }
    const presses = takePresses(this);
    if (!presses.length) return;
    cx.spawn(async (cx) => {
      for (const press of presses) await obey(this, press, cx);
      this.reportsTick(cx);
    });
  },

  settleLifts(cards, cx) {
    if (!cards || !this.ownerAsks || !hasLifts(this.ownerAsks)) { this.liftsGone = undefined; return; }
    if (!mayRun(this)) return;
    if (!areAsksFresh(this)) { cx.spawn(() => this.loadOwnerAsks()); return; }
    const ended = endedLifts(this.ownerAsks, cards);
    for (const id of this.liftsGone?.keys() ?? []) if (!ended.some(({ ask }) => ask.id === id)) this.liftsGone.delete(id);
    for (const { worldId, ask } of ended.filter((item) => isGoneForGood(this, item))) {
      noteLiftedAlone(this, worldId, ask, cards);
      cx.spawn(() => this.editOwnerAsks((doc) => { const r = withdrawAsk(doc, worldId, ask.id); return r.error ? doc : r; }));
    }
  },
};
