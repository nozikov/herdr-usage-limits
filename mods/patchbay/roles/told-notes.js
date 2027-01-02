import { setShared, shared } from "herdr";
import { saidIn } from "../lib/session-tell.js";
import { serializeTold, toldIn, withTold } from "../lib/told.js";
import { wordsOnNeed } from "../lib/words-on-need.js";
import { readTold, writeTold } from "../io.js";
import { saveInTurn } from "./save-in-turn.js";
import { mayRun } from "./queue-lease.js";
import { TOLD } from "./shared.js";

const TELLERS_KEPT = 20, SAID_SHOWN = 600;

const wordsNow = (view) => wordsOnNeed(view.config?.language, "told");

function tellChanged(view, tellerId) {
  const now = shared(TOLD), { [tellerId]: last, ...others } = now?.changed ?? {};
  const kept = Object.entries(others).slice(1 - TELLERS_KEPT);
  setShared(TOLD, { words: wordsNow(view), waiting: now?.waiting ?? [], changed: { ...Object.fromEntries(kept), [tellerId]: Math.max(Date.now(), (last ?? 0) + 1) } });
}

export async function noteTold(view, { key, by, to, text, at }, state, why) {
  const record = { key, to, text, at, state, changedAt: Date.now(), ...(why ? { why } : {}) };
  await saveInTurn(view, `told ${by.id}`, async () => writeTold(by.id, serializeTold(withTold(toldIn(await readTold(by.id)), record))));
  tellChanged(view, by.id);
}

export const noteEntry = (view, entry, state, why) => noteTold(view, { ...entry.tell, to: entry.to, text: saidIn(entry.text), at: entry.at }, state, why)
  .catch((e) => console.log(`patchbay: a passed message was not noted: ${e?.message ?? e}`));

const isShown = (entry) => entry.tell && !entry.out && (entry.why || entry.cancelledAt);
const shownIn = ({ tell, to, text, why, cancelledAt, at }) => ({ key: tell.key, to: to.id, address: to.address ?? null, by: tell.by.coordinator ? null : tell.by.name, text: saidIn(text).slice(0, SAID_SHOWN), why, at, ...(cancelledAt ? { cancelled: true } : {}) });

export function publishTold(view) {
  if (!view.areReportsRead) return;
  const waiting = view.reportsWaiting.filter(isShown).map(shownIn), words = wordsNow(view), now = JSON.stringify([waiting, words]);
  if (now === (view.toldShown ?? null) || !mayRun(view)) return;
  view.toldShown = now;
  const was = shared(TOLD);
  const isSaidAnew = was && JSON.stringify(was.words) !== JSON.stringify(words);
  if (waiting.length || was?.waiting?.length || isSaidAnew) setShared(TOLD, { words, changed: was?.changed ?? {}, waiting });
}
