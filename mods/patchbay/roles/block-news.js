import { shared, setShared } from "herdr";
import { blockNews, blockedText, liftedText, withAsked } from "../lib/block-news.js";
import { REPORT_KEEP_MS } from "../lib/coordinator-report.js";
import { BLOCKS_KNOWN } from "./shared.js";
import { mayRun } from "./queue-lease.js";
import { keepCard } from "./report-cards.js";

const knownBlocks = () => shared(BLOCKS_KNOWN) ?? {};

export function forgetBlock(id) {
  const { [id]: gone, ...rest } = knownBlocks();
  if (gone) setShared(BLOCKS_KNOWN, rest);
}

export function noteAsked(view, card, asked) {
  view.blocksKnown = withAsked(knownBlocks(), card, asked);
  setShared(BLOCKS_KNOWN, view.blocksKnown);
}
export const askedAbout = (id) => knownBlocks()[id]?.asked ?? null;

const projectNameOf = (config, card) => {
  const project = (config.worlds ?? []).flatMap((world) => world.projects).find((item) => item.id === card.projectId);
  return project?.name || project?.id || null;
};

function undoes(untold, news) {
  return untold.lifted ? !news.lifted && untold.reason === news.reason : news.lifted;
}

function queueNews(view, news, cx) {
  const { card, reason, lifted, gone } = news, projectName = projectNameOf(view.config, card);
  const untold = view.reportsWaiting.find((entry) => entry.blockOf === card.id && !entry.sending);
  view.reportsWaiting = view.reportsWaiting.filter((entry) => entry !== untold);
  if (untold && !untold.doubt && !news.asked && undoes(untold, news)) return;
  const text = lifted ? liftedText(news, projectName) : blockedText(card, reason, projectName);
  keepCard(cx, { config: view.config, text, card, kind: lifted ? "unblocked" : "blocked", more: { reason, gone: gone || null, asked: news.asked } });
  view.reportsWaiting.push({ worldId: card.worldId, cardId: card.id, blockOf: card.id, ...(news.asked ? { asked: news.asked } : {}), lifted, reason, text, at: Date.now(), until: Date.now() + REPORT_KEEP_MS });
}

export function noteBlockNews(view, cards, cx) {
  const now = Date.now();
  view.blocksKnown ??= knownBlocks();
  if (blockNews(view.blocksKnown, cards, now).known === view.blocksKnown || !mayRun(view)) return;
  const fresh = knownBlocks();
  const { known, news } = blockNews(fresh, cards, now);
  if (known !== fresh) setShared(BLOCKS_KNOWN, known);
  view.blocksKnown = known;
  for (const item of news) queueNews(view, item, cx);
}
