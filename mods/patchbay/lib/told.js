const KEPT = 100, TEXT_KEPT = 4000;
export const STATES = Object.freeze({ sent: "sent", waits: "waits", refused: "refused", failed: "failed", unsure: "unsure" });

export function toldIn(text) {
  let doc = null;
  try { doc = JSON.parse(text ?? "null"); } catch {}
  return Array.isArray(doc?.told) ? doc.told.filter((one) => typeof one?.key === "string" && typeof one.text === "string" && Number.isFinite(one.at)) : [];
}

const shortened = (text) => (text.length > TEXT_KEPT ? `${text.slice(0, TEXT_KEPT)}…` : text);

export function withTold(list, record) {
  const at = list.findIndex((one) => one.key === record.key);
  if (at < 0) return [...list, { ...record, text: shortened(record.text) }].slice(-KEPT);
  const { text: _same, at: _first, ...news } = record;
  const { why: _old, ...was } = list[at];
  return list.with(at, { ...was, ...news });
}

export const serializeTold = (told) => `${JSON.stringify({ version: 1, told })}\n`;
