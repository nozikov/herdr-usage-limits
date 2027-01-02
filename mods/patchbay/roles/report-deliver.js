import { setShared } from "herdr";
import { readsBox } from "../lib/sleep-rules.js";
import { REPORT_KEEP_MS, bundleText } from "../lib/coordinator-report.js";
import { sentAgain } from "../lib/coordinator-texts.js";
import { sendSurely, sendOnceMore } from "./sure-send.js";
import { noteSeen, noteUnseen } from "./report-unseen.js";
import { noteMissed } from "./reports-missed.js";
import { areMarked, keepWaiting, markOf, unmark, waitForDisk } from "./reports-kept.js";
import { boxForReports } from "./report-box.js";
import { FREE, UNSEEN } from "./box-look.js";
import { IN_A_DIALOG, giveTimeToStart, keepPlaceAWhile, statusOf } from "./answer-wake.js";
import { isPressedHere } from "./herdr-run.js";
import { endUnsureWake, endWoken } from "./agent-wake.js";
import { endSentTell, endUnsureTell, heldByDisk, heldTell, isRefusedAtTheLast, noteRefusedByHerdr } from "./tell-ends.js";
import { postAct } from "./session-acts.js";
import { REPORTS_SENDING, SEND_LOST_MS } from "./shared.js";
import { isRunner } from "./queue-lease.js";

const tellSending = (view) => setShared(REPORTS_SENDING, Object.fromEntries([...view.reportsSending].map(([address, { at }]) => [address, at])));

export function lettingGoOfLost(view, now) {
  for (const [address, run] of view.reportsSending) {
    if (now - run.at < SEND_LOST_MS) continue;
    view.reportsSending.delete(address);
    tellSending(view);
    for (const entry of run.entries) Object.assign(entry, { sending: false, until: now + REPORT_KEEP_MS });
  }
}

export function removeReports(view, entries) {
  if (!view.areReportsRead) view.reportsGone = [...view.reportsGone ?? [], ...entries];
  view.reportsWaiting = view.reportsWaiting.filter((item) => !entries.includes(item));
}

export function giveUp(view, entry, target) {
  removeReports(view, [entry]);
  if (entry.queued && !entry.doubt) return;
  if (entry.queued) view.queueTold(entry);
  if (entry.ask) view.answerExpired(entry, target);
  else noteMissed(entry, target);
}

function endUnknown(view, entries, { target, out, cx }) {
  for (const entry of entries) {
    if (entry.wake) endUnsureWake(view, entry, target, cx);
    else if (entry.tell) endUnsureTell(view, entry, target);
    else if (entry.ask || entry.doubt) giveUp(view, entry, target);
    else Object.assign(entry, { doubt: out, text: sentAgain(entry.text), until: Date.now() + REPORT_KEEP_MS });
  }
}

const WRITE_WAIT_MS = 3000;
export const keptSoon = (view, cx) => Promise.race([keepWaiting(view, true), cx.sleep(WRITE_WAIT_MS)]);
const isLookedAtFirst = ([entry], target) => !entry.out && readsBox(target.program?.key) && statusOf(target) !== IN_A_DIALOG;

function waitLonger(entry, look) {
  const isHeldByDraft = look !== UNSEEN && !entry.wake;
  Object.assign(entry, { sending: false, draft: isHeldByDraft || undefined });
  if (entry.to && !isHeldByDraft) giveTimeToStart(entry);
  else entry.until = Date.now() + REPORT_KEEP_MS;
}

async function mayType(view, run, target, cx, asksAgain = false) {
  const look = await boxForReports(view, target, cx, asksAgain).catch(() => UNSEEN);
  if (view.reportsSending.get(target.address) !== run) return false;
  if (look === FREE) { noteSeen(target); return true; }
  noteUnseen(view, target, look);
  view.reportsSending.delete(target.address);
  tellSending(view);
  for (const entry of run.entries) {
    waitLonger(entry, look);
    if (entry.tell) heldTell(view, entry, target, look);
  }
  return false;
}

async function sendWhole(entries, { target, out, before }, cx) {
  const { doubt } = entries[0];
  if (!out.typed) return { code: 0 };
  return doubt && !before ? sendOnceMore(target, out, doubt, cx) : sendSurely(target, out, cx, Boolean(before));
}

function liftBlock(view, target, entries) {
  const answeredAt = Math.max(...entries.filter((entry) => entry.to && entry.ask && isPressedHere(entry)).map((entry) => entry.ask.at));
  if (target.parked && Number.isFinite(answeredAt)) postAct("unpark", target.id, { upTo: answeredAt });
}

async function tellQueue(view, entries) {
  for (const entry of entries) if (entry.queued) await view.queueTold(entry);
}

async function afterSent(view, entries, target, cx) {
  for (const entry of entries) keepPlaceAWhile(view, entry);
  removeReports(view, entries);
  keepWaiting(view);
  await view.answersSent(entries);
  liftBlock(view, target, entries);
  for (const entry of entries) {
    if (entry.wake) endWoken(view, entry, target, cx);
    if (entry.tell) endSentTell(view, entry, target);
  }
  await tellQueue(view, entries);
}

async function notedBeforeTyping(view, run, target, cx) {
  const { entries } = run, before = entries[0].out ?? null, isLookedAt = isLookedAtFirst(entries, target);
  if (isLookedAt && !await mayType(view, run, target, cx)) { unmark(view, entries); return null; }
  const out = before ?? markOf(entries, bundleText(entries));
  for (const entry of entries) Object.assign(entry, { out, marking: undefined, draft: undefined });
  await keptSoon(view, cx);
  if (!before && !areMarked(view, entries)) { holdForDisk(view, run, target); return null; }
  if (!isLookedAt || await mayType(view, run, target, cx, true)) return { out, before };
  for (const entry of entries) entry.out = undefined;
  keepWaiting(view, true);
  return null;
}

function holdForDisk(view, run, target) {
  waitForDisk(view, run.entries);
  leaveAlone(view, run, target);
  for (const entry of run.entries) if (entry.tell) heldByDisk(view, entry, target);
}

function leaveAlone(view, run, target) {
  if (view.reportsSending.get(target.address) === run) view.reportsSending.delete(target.address);
  tellSending(view);
  for (const entry of run.entries) entry.sending = false;
}

function leaveToLeader(view, run, target) {
  leaveAlone(view, run, target);
  view.reportsWaiting = view.reportsWaiting.filter((item) => !run.entries.includes(item));
}

function stoppedAtTheLast(view, run, target) {
  const [entry] = run.entries;
  if (!entry.tell || !isRefusedAtTheLast(view, entry, target)) return false;
  entry.out = undefined;
  leaveAlone(view, run, target);
  keepWaiting(view, true);
  return true;
}

async function settleSending(view, entries, sending, cx) {
  const { target, out, result } = sending, isTell = Boolean(entries[0].tell);
  if (result.unsure || (result.absent && isTell)) endUnknown(view, entries, { target, out, cx });
  else if (result.code !== 0 && isTell) noteRefusedByHerdr(view, entries[0], target);
  if (result.code === 0) await afterSent(view, entries, target, cx);
  else keepWaiting(view, true);
}

async function deliverBundle(view, run, target, cx) {
  const { entries } = run, noted = await notedBeforeTyping(view, run, target, cx);
  if (!noted) return false;
  if (!isRunner(view)) { leaveToLeader(view, run, target); return false; }
  const { out, before } = noted;
  if (!before && stoppedAtTheLast(view, run, target)) return false;
  const result = await sendWhole(entries, { target, out, before }, cx).catch(() => ({ code: null, unsure: true }));
  const sent = result.code === 0, current = view.reportsSending.get(target.address);
  if (current !== run && !sent) return false;
  if (current?.entries[0] === entries[0]) { view.reportsSending.delete(target.address); tellSending(view); }
  for (const entry of entries) Object.assign(entry, { sending: false, code: result.code, unsure: result.unsure === true, out: undefined });
  await settleSending(view, entries, { target, out, result }, cx);
  return sent;
}

export function sendBundle(view, entries, target, cx) {
  const run = { at: Date.now(), entries };
  view.reportsSending.set(target.address, run);
  tellSending(view);
  for (const entry of entries) Object.assign(entry, { sending: true, triedAt: run.at });
  return new Promise((resolve) => {
    cx.spawn(async (cx) => { resolve(await deliverBundle(view, run, target, cx)); });
  });
}
