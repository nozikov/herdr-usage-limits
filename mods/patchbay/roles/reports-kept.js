import { setShared, shared } from "herdr";
import { hold } from "../lib/hold.js";
import { REPORT_KEEP_MS } from "../lib/coordinator-report.js";
import { keptAs, outlivesHerdr, parseKept, returned, serializeKept, unknownTo, withDisk, withoutRun } from "../lib/reports-kept.js";
import { herdrRun } from "./herdr-run.js";
import { readReportsKept, writeReportsKept } from "../io.js";
import { isRunner, mayRun } from "./queue-lease.js";
import { REPORTS_WAITING } from "./shared.js";

const FILE_CALL_LOST_MS = 10000;
const NOT_KNOWN = undefined;
const isOnDisk = (view, text) => text === (view.reportsOnDisk === null ? serializeKept([]) : view.reportsOnDisk);

const ofThisRun = (entry) => (entry.marking && entry.marking.run !== herdrRun() ? { ...entry, out: entry.marking, marking: undefined } : entry);
const fromReload = (entry, now) => ({ ...returned(ofThisRun(entry)), ...(entry.wake?.item ? { wake: { ...entry.wake, at: now } } : {}), until: now + REPORT_KEEP_MS });
const sharedNow = () => (shared(REPORTS_WAITING) ?? []).map((entry) => fromReload(entry, Date.now()));

async function write(view, text, writing) {
  const isWritten = await writeReportsKept(text).catch(() => false);
  if (isWritten) view.reportsOnDisk = text;
  writing.free();
}

export async function writeDown(view) {
  while (view.areReportsRead && isRunner(view)) {
    const text = serializeKept(view.reportsKept);
    if (isOnDisk(view, text)) return;
    const writing = hold(view, "write reports", FILE_CALL_LOST_MS);
    if (!writing) { await view.reportsWriting; continue; }
    view.reportsWriting = write(view, text, writing);
    await view.reportsWriting;
    if (view.reportsOnDisk !== text) return;
  }
}

export const isAllOnDisk = (view) => view.areReportsRead && isOnDisk(view, serializeKept(view.reportsKept ?? []));

export function keepWaiting(view, evenIfSame = false) {
  if (!view.leadsReports || !isRunner(view)) return Promise.resolve();
  const kept = view.reportsKept ?? [], waiting = view.reportsWaiting.filter((entry) => !entry.ask || entry.out || entry.marking);
  if (evenIfSame || kept.length !== waiting.length || kept.some((entry, i) => entry !== waiting[i])) {
    view.reportsKept = waiting;
    for (const entry of waiting) entry.published = true;
    setShared(REPORTS_WAITING, waiting.map(withoutRun));
  }
  return writeDown(view);
}

const DISK_WAIT_MS = 600000, DISK_AGAIN_MS = 10000;

const isMarkOnDisk = (view, entry) => view.areReportsRead && keptAs(view.reportsOnDisk, entry) === "marked";

export const isDiskTriedJustNow = (view, entry) => Boolean(entry.marking) && Date.now() - entry.diskTriedAt < DISK_AGAIN_MS && !isMarkOnDisk(view, entry);

export function markOf(entries, typed) {
  const [{ marking }] = entries;
  const isSame = marking?.typed === typed && entries.every((entry) => entry.marking?.at === marking.at);
  return { at: isSame ? marking.at : Date.now(), typed };
}

export function unmark(view, entries) {
  if (!entries.some((entry) => entry.marking)) return;
  for (const entry of entries) entry.marking = undefined;
  keepWaiting(view, true);
}

function mayGoUnmarked(view, entry) {
  if (entry.tell) return false;
  if (!view.areReportsRead || (!entry.ask && keptAs(view.reportsOnDisk, entry) === "absent")) return true;
  entry.diskAt ??= Date.now();
  return Date.now() - entry.diskAt >= DISK_WAIT_MS;
}

function isMarked(view, entry) {
  if (!outlivesHerdr(entry) || !isRunner(view)) return true;
  if (!isMarkOnDisk(view, entry) && !mayGoUnmarked(view, entry)) return false;
  entry.diskAt = undefined;
  return true;
}

export const areMarked = (view, entries) => entries.map((entry) => isMarked(view, entry)).every(Boolean);

export function waitForDisk(view, entries) {
  const now = Date.now();
  for (const entry of entries) Object.assign(entry, { out: undefined, marking: { ...entry.out, run: herdrRun() }, diskAt: entry.diskAt ?? now, diskTriedAt: now, until: now + REPORT_KEEP_MS });
  keepWaiting(view, true);
}

export function takeKept(view) {
  view.reportsWaiting = sharedNow();
  view.reportsKept = [...view.reportsWaiting];
  view.reportsTakenAt = Date.now();
  view.areReportsRead = false;
  view.reportsOnDisk = NOT_KNOWN;
}

export function takeShared(view) {
  view.reportsWaiting = [...unknownTo(view.reportsWaiting, sharedNow()), ...view.reportsWaiting];
  view.reportsOnDisk = NOT_KNOWN;
}

export async function takeFromDisk(view) {
  if (view.areReportsRead || !mayRun(view)) return;
  const reading = hold(view, "read reports", FILE_CALL_LOST_MS);
  if (!reading) return;
  const text = await readReportsKept().catch(() => undefined);
  const isOurs = reading.held();
  reading.free();
  if (text === undefined || !isOurs || !mayRun(view)) return;
  view.reportsWaiting = withDisk(view.reportsWaiting, parseKept(text).map((entry) => fromReload(entry, Date.now())), view.reportsGone);
  view.reportsGone = undefined;
  view.reportsTakenAt = Date.now();
  view.reportsOnDisk = text;
  view.areReportsRead = true;
}
