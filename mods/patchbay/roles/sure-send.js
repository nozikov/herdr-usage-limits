import { hc } from "herdr";
import { cutShort, squash, traceIn, unsettled } from "../lib/arrival.js";
import { firstArgs } from "../lib/first-message.js";
import { boxWords } from "../lib/sleep-rules.js";
import { fileSize, findLog, readFromByte, screenOf } from "../io.js";

const LOOK_WAITS_MS = [3000, 5000, 10000, 15000, 15000, 20000, 20000];
const ABSENT_IN_A_ROW = 3;
const LOG_END_BYTES = 1048576, OURS_BEGINS = 24;

async function send(address, text) {
  try {
    const r = await hc(firstArgs(address, text));
    return { code: r?.code ?? null, late: unsettled(r) };
  } catch (e) { return { code: 1, late: cutShort(e) }; }
}

export async function logOf({ program, id }) {
  const path = await findLog(program?.key, id).catch(() => null);
  if (!path) return { there: false, text: null };
  const size = await fileSize(path);
  return { there: true, text: size === null ? null : await readFromByte(path, Math.max(0, size - LOG_END_BYTES) + 1) };
}

export const maybeOurs = (box, got, want) => box.includes("[Pasted text") || want.startsWith(got) || got.includes(want.slice(0, OURS_BEGINS));

const boxOf = async (target) => boxWords(target.program?.key, await screenOf(target.address));

async function look(target, out) {
  const box = await boxOf(target);
  const { text: log } = await logOf(target);
  if (log !== null && traceIn(log, out.typed, out.at)) return "sent";
  if (box === null || log === null) return "unsure";
  const got = squash(box), want = squash(out.typed);
  if (got === want) return "stuck";
  return got && maybeOurs(box, got, want) ? "unsure" : "absent";
}

export async function settle(target, out, cx, lookAt = look) {
  let last = null, times = 0;
  for (const wait of LOOK_WAITS_MS) {
    await cx.sleep(wait);
    const now = await lookAt(target, out);
    times = now === last ? times + 1 : 1;
    last = now;
    if (now === "sent") return now;
    if (now === "absent" && times >= ABSENT_IN_A_ROW) return now;
    if (now === "stuck" && times > 1) await hc(["keys", target.address, "enter"]).catch(() => null);
  }
  return "unsure";
}

export async function sendSurely(target, out, cx, sentBefore) {
  const r = sentBefore ? { code: null, late: true } : await send(target.address, out.typed);
  if (!r.late) return { code: r.code };
  const end = await settle(target, out, cx);
  if (end === "sent") return { code: 0 };
  return { code: 1, unsure: end === "unsure", absent: end === "absent" };
}

async function stillInBox(target, out) {
  const box = await boxOf(target), got = squash(box);
  return Boolean(got) && maybeOurs(box, got, squash(out.typed));
}

export async function sendOnceMore(target, out, doubt, cx) {
  if (await look(target, doubt) === "sent") return { code: 0 };
  if (await stillInBox(target, doubt)) return { code: 1 };
  return sendSurely(target, out, cx, false);
}
