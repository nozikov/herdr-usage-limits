import { passedOn } from "./passed-on.js";
import { Conversation, inShifts } from "./conversation.js";
import { readReply } from "./log-reply.js";
import { onlyReports } from "./letters.js";

export const offOf = (id) => Number(/\d+$/.exec(String(id ?? ""))?.[0] ?? Number.NaN);
export const ownWords = (x) => x.kind === "user" && !x.from && !onlyReports(x.text) && !passedOn(x.text);
export const isSaid = (x) => ((x.kind === "user" && !x.from) || x.kind === "agent" || x.kind === "sent") && Boolean(x.text);

function saidIn(conv, record) {
  conv.feedOne(record);
  return conv.items.splice(0).filter(isSaid).map(({ kind, note, id, text, at }) => ({ kind, ...(note ? { note } : {}), id, text, at }));
}

export async function readTexts(kind, stdout, pause, clock) {
  const { state, records, to } = readReply(stdout);
  if (state !== "read") return null;
  const conv = new Conversation(kind), items = [];
  await inShifts(records, (record) => items.push(...saidIn(conv, record)), pause, clock);
  return { items, end: to };
}

export function wholeOf(texts, loaded, start, far = null) {
  const here = (loaded ?? []).filter(isSaid);
  if (!start || !texts) return here;
  const unread = (from, to) => texts.items.filter((x) => offOf(x.id) >= from && offOf(x.id) < to);
  if (!far) return [...unread(0, start), ...here];
  return [...unread(0, far.tail.start), ...far.conv.items.filter(isSaid), ...unread(far.tail.end, start), ...here];
}

export const coversStart = (texts, start) => !start || Boolean(texts && texts.end >= start);
