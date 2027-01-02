import { say } from "./phrases.js";

const MIN = 60000, HOUR_MIN = 60, DAY_HOURS = 24;
export const POSTED_LOST_MS = 8000;

export const isLift = (ask) => Number.isFinite(ask?.lift?.parkedAt);
const SAID = new Set(["answer", "lift", "keep"]);

export const asksOf = (published, worldId) => (worldId && Array.isArray(published?.worlds?.[worldId]) ? published.worlds[worldId] : []);

export function askAge(T, ms) {
  const min = Math.floor(ms / MIN);
  if (min < HOUR_MIN) return say(T, "asks.min", { n: Math.max(1, min) });
  const hours = Math.floor(min / HOUR_MIN);
  return hours < DAY_HOURS ? say(T, "asks.hour", { n: hours }) : say(T, "asks.day", { n: Math.floor(hours / DAY_HOURS) });
}

export function openedAsk(asks, chosen) {
  if (chosen === null) return null;
  return asks.find((a) => a.id === chosen) ?? asks.find((a) => !a.answer) ?? null;
}

export function nextAfter(asks, id) {
  const at = asks.findIndex((a) => a.id === id);
  const rest = [...asks.slice(at + 1), ...asks.slice(0, Math.max(0, at)).reverse()];
  return rest.find((a) => !a.answer)?.id ?? null;
}

export function postedNow(ask, posted, now) {
  if (!posted || (ask.answer?.at ?? 0) >= posted.at || (posted.action === "back" && !ask.answer)) return null;
  return now - posted.at < POSTED_LOST_MS ? posted : { ...posted, lost: true };
}

export function liftUnder(T, { lift, at }, now) {
  return [lift.project, say(T, "asks.blockedFor", { age: askAge(T, now - lift.parkedAt) }), say(T, "asks.asksFor", { age: askAge(T, now - at) })].filter(Boolean).join(" · ");
}

const sending = (T, text) => ({ words: `${T.sending} ${text}`, text });

function postedState(T, { action, lost, text }) {
  if (!SAID.has(action)) return null;
  return lost ? { words: T["side.notSent"], failed: true, text } : sending(T, text);
}

export function askState(T, ask, posted, { busy, asleep = false, held = false }) {
  const mine = posted && postedState(T, posted);
  if (mine) return mine;
  if (!ask.answer) return null;
  const { failed, text } = ask.answer;
  if (failed) return { words: say(T, "asks.failed", { why: failed }), failed: true, text };
  if (ask.answer.held) return { words: ask.answer.held, held: true, text };
  if (held) return { words: T["talks.held"], held, text };
  if (ask.answer.draft) return { words: `${T.waitsDraft} · ${text}`, text };
  if (ask.answer.noRoom) return { words: say(T, "talks.noRoom", { text }), text };
  if (asleep) return { words: say(T, "talks.waking", { text }), text };
  return busy ? { words: say(T, "asks.waits", { text }), text } : sending(T, text);
}
