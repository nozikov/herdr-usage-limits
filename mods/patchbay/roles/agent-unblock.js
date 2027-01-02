import { shared } from "herdr";
import { askerOf } from "../lib/state-summary.js";
import { unblockTarget } from "../lib/session-blocks.js";
import { LIFT_COORDINATOR_ERROR, WHY_MAX, keptRefusal, ledError, liftAsked, liftAskedAlready, liftRequest, liftTakenBack, longWhyError, noLiftToTakeBack, noWhyError, openLift } from "../lib/block-asks.js";
import { putAsk, withdrawAsk } from "../lib/owner-asks.js";
import { ASKS_NOT_READ } from "../lib/owner-ask-request.js";
import { staleBoot } from "../lib/jump.js";
import { t } from "../lib/i18n.js";
import { writeAnswer } from "../io.js";
import { NOT_LISTED, ANSWER_LATER } from "./agent-asks.js";
import { SESSIONS_BOARD } from "./shared.js";

const refused = (error) => ({ ok: false, error });

function asked(view, ask) {
  const board = shared(SESSIONS_BOARD), config = view.config;
  if (!config || !Array.isArray(board?.cards) || staleBoot(board, view.keysStart)) return { error: NOT_LISTED };
  const who = askerOf(config, board.cards, ask);
  if (who.error || !who.card || !who.coordinator) return { error: LIFT_COORDINATOR_ERROR };
  return { worldId: who.worldId, ...unblockTarget(board.cards, who.worldId, ask.args?.session) };
}

async function takeBack(view, { worldId, card }) {
  const open = openLift(view.ownerAsks, worldId, card);
  if (!open) return refused(noLiftToTakeBack(card));
  const r = await view.editOwnerAsks((doc) => withdrawAsk(doc, worldId, open.id));
  return r.error ? refused(r.error) : { ok: true, text: liftTakenBack(card) };
}

async function put(view, { worldId, card, why }) {
  const world = view.config.worlds.find((item) => item.id === worldId), project = world.projects.find((item) => item.id === card.projectId);
  const request = liftRequest(card, { title: t(view.config.language, "asks.lift", { name: card.name }), why, project: project?.name || project?.id });
  const r = await view.editOwnerAsks((doc) => putAsk(doc, worldId, request, Date.now()));
  if (r.error) return refused(r.error);
  return { ok: true, text: r.already ? liftAskedAlready(card) : liftAsked(card) };
}

function whyRefused({ doc, worldId, card, why }) {
  if (card.star) return ledError(card);
  if (!why) return noWhyError(card);
  return why.length > WHY_MAX ? longWhyError : keptRefusal(doc, worldId, { card, why }, Date.now());
}

export const agentUnblockMethods = {
  async unblockResult(ask, cx) {
    const { worldId, card, error } = asked(this, ask);
    if (error) return refused(error);
    await this.ownerAsksInTime(cx);
    if (!this.ownerAsks) return refused(ASKS_NOT_READ);
    if (ask.args?.cancel === true) return takeBack(this, { worldId, card });
    const why = String(ask.args?.why ?? "").trim();
    const refusal = whyRefused({ doc: this.ownerAsks, worldId, card, why });
    return refusal ? refused(refusal) : put(this, { worldId, card, why });
  },

  unblockAnswer(ask, cx, name) {
    cx.spawn(async (cx) => { await writeAnswer(name, await this.unblockResult(ask, cx)); });
    return ANSWER_LATER;
  },
};
