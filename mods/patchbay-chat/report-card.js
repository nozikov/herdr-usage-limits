import { quietPictures } from "./pictures.js";

const KINDS = new Set(["report", "done", "stuck", "blocked", "unblocked", "kept"]);
const ASKED = new Set(["lifted", "alone"]);
const STATE_PREFIX = { done: /^done: /i, stuck: /^stuck: /i };
const BLOCKED = /^The owner blocked the session "(.*?)"(?: \((.*?)\))?: (.*)\. Leave it alone: /;
const LIFTED = /^The session "(.*?)"(?: \((.*?)\))? is no longer blocked(: it was unblocked or removed)?\.$/;
const KEPT = /^The owner keeps the block on "(.*?)"(?: \(.*?\))?\. Leave it alone\.$/;
const LIFTED_ASKED = /^The owner lifted the block on "(.*?)"(?: \(.*?\))?(, as you asked| without your request)[.;]/;
const NO_REASON = "no reason given", NO_PROJECT = "no project";
const FOLDED_CHARS = 240;

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const known = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null));
const wordsOr = (v) => (typeof v === "string" && v ? v : null);

function parsed(text) {
  try { return JSON.parse(text); } catch { return null; }
}

export function recordIn(text) {
  const raw = parsed(text);
  if (!isObject(raw) || !KINDS.has(raw.kind) || !isObject(raw.session) || !wordsOr(raw.session.id) || !wordsOr(raw.session.name)) return null;
  const { id, name, address } = raw.session, { project, task, branch, reason, worktree } = raw;
  const world = isObject(raw.world) && wordsOr(raw.world.id) ? { id: raw.world.id, name: wordsOr(raw.world.name) ?? raw.world.id } : null;
  return { kind: raw.kind, session: { id, name, address: wordsOr(address) }, world, project: wordsOr(project), task: wordsOr(task), branch: wordsOr(branch),
    reason: wordsOr(reason), ...known({ word: wordsOr(raw.word), says: wordsOr(raw.says) }), gone: raw.gone === true, ...(ASKED.has(raw.asked) ? { asked: raw.asked } : {}), ...(worktree === false || wordsOr(worktree) ? { worktree } : {}) };
}

const EMPTY = Object.freeze({ state: null, line: null, more: [], world: null, project: null, task: null, branch: null, gone: false, session: null });

function linesOf(text, state) {
  const [line, ...more] = quietPictures(text).replace(STATE_PREFIX[state] ?? "", "").split("\n").map((l) => l.trim()).filter(Boolean);
  return { line: line ?? null, more };
}

function withRecord(letter, record) {
  const { kind, session, reason, ...place } = record;
  const about = { ...EMPTY, ...place, name: session.name, session };
  if (kind === "blocked") return { ...about, state: kind, line: reason };
  if (kind === "unblocked" || kind === "kept") return { ...about, state: kind };
  const state = kind === "report" ? null : kind;
  return { ...about, state, ...linesOf(letter.text, state) };
}

const byName = (name) => ({ name, session: { id: null, address: null, name } });
const partOf = (place, word) => (place ?? "").split(", ").find((part) => part.startsWith(`${word} `))?.slice(word.length + 1) ?? null;
const placeIn = (place) => ({ project: partOf(place, "project"), task: partOf(place, "task") });

function fromNotice(letter) {
  const blocked = BLOCKED.exec(letter.text);
  if (blocked) return { ...EMPTY, ...byName(blocked[1]), ...placeIn(blocked[2]), state: "blocked", line: blocked[3] === NO_REASON ? null : blocked[3] };
  const lifted = LIFTED.exec(letter.text);
  if (lifted) return { ...EMPTY, ...byName(lifted[1]), ...placeIn(lifted[2]), state: "unblocked", gone: Boolean(lifted[3]) };
  const kept = KEPT.exec(letter.text);
  if (kept) return { ...EMPTY, ...byName(kept[1]), state: "kept" };
  const asked = LIFTED_ASKED.exec(letter.text);
  if (asked) return { ...EMPTY, ...byName(asked[1]), state: "unblocked", asked: asked[2].startsWith(",") ? "lifted" : "alone" };
  return { ...EMPTY, name: letter.name, ...linesOf(letter.text) };
}

export function cardOf(letter, record) {
  const again = letter.again === true;
  if (record) return { ...withRecord(letter, record), again, saved: true };
  if (letter.notice) return { ...fromNotice(letter), again };
  return { ...EMPTY, ...byName(letter.name), project: letter.project === NO_PROJECT ? null : letter.project, ...linesOf(letter.text), again };
}

export function worldOf({ world, project }, worlds, ownWorld) {
  const list = worlds ?? [];
  if (world) return { ...list.find((w) => w.id === world.id), name: world.name };
  const holding = list.filter((w) => project && w.projects?.some((p) => p.name === project));
  const own = holding.find((w) => w.id === ownWorld?.id);
  if (own) return { ...own, name: ownWorld.name };
  return holding.length === 1 ? holding[0] : null;
}

export const isBlockState = (state) => state === "blocked" || state === "unblocked" || state === "kept";
export const plainWords = (line) => String(line ?? "").replace(/`|\*\*/g, "");

export function foldedLine({ state, line }) {
  if (isBlockState(state)) return line;
  const words = plainWords(line);
  return words.length <= FOLDED_CHARS ? words : `${words.slice(0, FOLDED_CHARS).replace(/\s+\S*$/, "")}…`;
}
