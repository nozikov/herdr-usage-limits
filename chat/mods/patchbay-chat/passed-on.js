const PASSED = /^\[Patchbay\] Message from (the coordinator of the world|the session) "(.*?)" \([^)\n]*\), not from the owner:\n([\s\S]*)$/;
const COORDINATOR = "the coordinator of the world";

export function passedOn(text) {
  const found = PASSED.exec(String(text ?? "").trim());
  return found ? { by: found[1] === COORDINATOR ? null : found[2], text: found[3] } : null;
}

const STATES = new Set(["sent", "waits", "refused", "failed", "unsure"]);
const isNote = (one) => typeof one?.key === "string" && typeof one.text === "string" && Number.isFinite(one.at) && STATES.has(one.state) && typeof one.to?.name === "string";

export function toldIn(text) {
  let doc = null;
  try { doc = JSON.parse(text ?? "null"); } catch {}
  return Array.isArray(doc?.told) ? doc.told.filter(isNote).sort((a, b) => a.at - b.at) : [];
}
