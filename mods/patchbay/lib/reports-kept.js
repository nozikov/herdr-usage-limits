import { isObj } from "./record-base.js";
import { sentAgain } from "./coordinator-texts.js";
import { oneLine } from "./state-lines.js";

export const KEPT_MAX_MS = 7 * 86400000;
export const HC_SEND_ENDS_MS = 35000;

const isReport = (entry) => isObj(entry) && typeof entry.text === "string" && typeof entry.worldId === "string" && Number.isFinite(entry.at);
export const outlivesHerdr = (entry) => isReport(entry) && !entry.wake && !entry.queued && !entry.blockOf && (!entry.ask || Boolean(entry.out ?? entry.marking));

export const withoutRun = ({ sending: _now, draft: _seen, published: _told, ...entry }) => entry;
function onPaper({ out, marking, diskAt: _since, diskTriedAt: _last, ...entry }) {
  const mark = out ?? marking;
  return { ...withoutRun(entry), ...(mark ? { out: { at: mark.at, typed: mark.typed } } : {}) };
}
export const serializeKept = (entries) => `${JSON.stringify({ version: 1, reports: entries.filter(outlivesHerdr).map(onPaper) })}\n`;

export function parseKept(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return []; }
  return Array.isArray(raw?.reports) ? raw.reports.filter(outlivesHerdr) : [];
}

export const returned = (entry) => ({ ...entry, published: true, ...(outlivesHerdr(entry) ? { restored: true } : {}) });

const isSameText = (a, b) => a === b || a === sentAgain(b) || b === sentAgain(a);
const isSame = (a) => (b) => a.at === b.at && a.cardId === b.cardId && isSameText(a.text, b.text) && a.blockOf === b.blockOf && a.ask?.id === b.ask?.id;
export function keptAs(text, entry) {
  const own = parseKept(text ?? "").find(isSame(entry));
  if (!own) return "absent";
  return own.out?.at === (entry.out ?? entry.marking)?.at ? "marked" : "unmarked";
}
const isNews = (entry, known) => !known || Boolean(entry.out && !known.out && known.marking?.at !== entry.out.at);

export const unknownTo = (waiting, entries) => entries.filter((entry) => !waiting.some(isSame(entry)));

export function withDisk(waiting, fromDisk, gone = []) {
  const news = unknownTo(gone, fromDisk).filter((entry) => isNews(entry, waiting.find(isSame(entry))));
  if (!news.length) return waiting;
  const merged = waiting.map((entry) => { const own = news.find(isSame(entry)); return own ? Object.assign(entry, { out: own.out }) : entry; });
  return [...unknownTo(waiting, news), ...merged];
}

export const isPastKeeping = (entry, now) => entry.restored === true && !entry.out && now - entry.at >= KEPT_MAX_MS;
export const mayStillBeTyped = (entry, now) => Boolean(entry.out && entry.published && entry.restored) && Math.abs(now - entry.out.at) < HC_SEND_ENDS_MS;

const UNDELIVERED_HEAD = "Reports that have found nobody to go to for ten minutes; each still goes by itself once its coordinator is open:";
const SHOWN_CHARS = 400;

export function undeliveredLines(waiting, { worldId, asker }) {
  const mine = (waiting ?? []).filter((entry) => entry.undelivered && entry.worldId === worldId && (asker.coordinator || (entry.meant && entry.meant.id === asker.card?.id)));
  return mine.length ? [UNDELIVERED_HEAD, ...mine.map((entry) => `  ${oneLine(entry.text, SHOWN_CHARS)}`)] : null;
}
