import { coordinatedWorld } from "./coordinator.js";
import { projectForCwd } from "./config.js";
import { finishedUnread } from "./unread.js";
import { oneLine, sessionLines } from "./state-lines.js";
import { asleepLines, restedWords } from "./asleep-lines.js";
import { blockedBlock } from "./session-blocks.js";
import { queueLines } from "./queue-lines.js";

export const SUMMARY_LIMIT = 8000;
const COLUMNS = ["todo", "doing", "mine", "review"];
const COLUMN_LABELS = { todo: "To do", doing: "In progress", mine: "Owner's MRs in review", review: "MRs for the owner to review" };
const CUT_TASKS = 3;
const CUT_IDEAS = 3;
const CUT_CLOSED = 5;
const IDEA_TEXT_SHOWN = 300;
const HIDDEN_LABELS = { blocked: "[blocked]", old: "[old]", rest: "[parent]" };
const FOOTER = "More: patchbay-state --project <id> shows one project in full, patchbay-state --tasks every task.";

const nameOf = (x) => x?.name || x?.id || "";
const cutName = (text, max) => oneLine(text, max) ?? "";
const worldById = (config, id) => (config?.worlds ?? []).find((w) => w.id === id);
const newerFirst = (a, b) => (b.since ?? 0) - (a.since ?? 0);

const orderOf = (card) => {
  if (card.state === "waiting") return 0;
  if (card.parked) return 3;
  if (finishedUnread(card)) return 1;
  if (card.state === "working") return 2;
  return 4;
};

const sortLive = (cards) => [...cards].sort((a, b) => orderOf(a) - orderOf(b) || newerFirst(a, b));

export function askerOf(config, cards, { terminal, cwd }) {
  const live = (cards ?? []).filter((c) => !c.closed);
  const card = terminal ? live.find((c) => c.address === terminal) : null;
  if (card) {
    const worldId = card.coordinates ?? card.worldId;
    if (!worldById(config, worldId)) return { error: "This session is in no world of Patchbay." };
    return { worldId, coordinator: card.coordinates != null || card.program?.coordinator === true, card };
  }
  const led = coordinatedWorld(config, {}, cwd);
  if (led) return { worldId: led, coordinator: true, card: null };
  const place = projectForCwd(config, cwd);
  if (place?.worldId) return { worldId: place.worldId, coordinator: false, card: null };
  return { error: "This terminal is not a Patchbay session and its folder is in no project." };
}

function youClause(asker) {
  if (asker.coordinator) return " You are its coordinator.";
  if (asker.card && asker.card.projectId) return ` You are "${asker.card.name}" in project ${asker.card.projectId}.`;
  return "";
}

function headerBlock(world, asker, tasksNull) {
  const first = `World "${nameOf(world)}" (id ${world.id}).${youClause(asker)}`;
  const lines = [first, 'Each live session starts with its terminal address; hc read <address> shows its screen, patchbay-tell <address> "<text>" passes it something it must know.'];
  if (tasksNull) lines.push("Tasks are not shown: Patchbay has no tracker data yet.");
  return lines;
}

function coordinatorBlock(cards, worldId, asker, now) {
  const coordinators = sortLive(cards.filter((c) => !c.closed && c.worldId === worldId
    && (c.coordinates != null || c.program?.coordinator === true)));
  const stopped = cards.filter((c) => c.stopped && c.worldId === worldId && c.coordinates != null);
  if (!coordinators.length) return stopped.length ? ["Coordinator", ...stoppedLines(stopped)] : null;
  const title = coordinators.length >= 2 ? "Coordinators" : "Coordinator";
  return [title, ...coordinators.flatMap((c) => sessionLines(c, { project: null, now, you: c === asker.card, cards }))];
}

function namesLine(label, cards, cut) {
  const shown = cut ? cards.slice(0, CUT_CLOSED) : cards;
  const names = shown.map((c) => `"${cutName(c.name, 60)}"`).join("; ");
  const more = cut && cards.length > shown.length ? `; ${cards.length - shown.length} more` : "";
  return `  ${label} ${cards.length}: ${names}${more}`;
}

const STOPPED_LABEL = "Stopped by themselves (the agent ended outside Patchbay; opening one, or patchbay-wake, continues its conversation)";
const two = (n) => String(n).padStart(2, "0");

function localTime(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

const stoppedName = (c) => `    "${cutName(c.name, 60)}" stopped at ${localTime(c.stopped.at)}${c.stopped.cut ? ", in the middle of its work" : ""}; ${restedWords(c)}`;
const stoppedLines = (cards) => [`  ${STOPPED_LABEL} ${cards.length}:`, ...cards.map(stoppedName)];

const cardName = (c) => `${c.key} ${cutName(c.title, 80)}`;

function taskColumnLine(col, cards, cut) {
  const shown = cards.filter((c) => !c.hidden);
  if (cut) {
    if (!shown.length) return null;
    const kept = shown.slice(0, CUT_TASKS);
    const names = kept.map(cardName).join("; ");
    const more = shown.length > kept.length ? `; ${shown.length - kept.length} more` : "";
    return `  ${COLUMN_LABELS[col]} ${shown.length}: ${names}${more}`;
  }
  const hidden = cards.filter((c) => c.hidden);
  const names = [...shown.map(cardName), ...hidden.map((c) => `${cardName(c)} ${HIDDEN_LABELS[c.hidden]}`)].join("; ");
  const head = hidden.length ? `${COLUMN_LABELS[col]} ${shown.length}, hidden ${hidden.length}` : `${COLUMN_LABELS[col]} ${shown.length}`;
  return `  ${head}: ${names}`;
}

const ideaInFull = ({ title, body }) => `    ${oneLine(title)}${body ? `: ${cutName(body, IDEA_TEXT_SHOWN)}` : ""}`;

function ideasLines(ideas, cut) {
  if (!cut) return [`  Ideas ${ideas.length}:`, ...ideas.map(ideaInFull)];
  const shown = ideas.slice(0, CUT_IDEAS);
  const names = shown.map((i) => cutName(i.title, 80)).join("; ");
  const more = ideas.length > shown.length ? `; ${ideas.length - shown.length} more` : "";
  return [`  Ideas ${ideas.length}: ${names}${more}`];
}

function taskLinesOf(tasks, worldId, projectId, cut) {
  const lines = [];
  for (const col of COLUMNS) {
    const column = (tasks?.columns ?? []).find((x) => x.id === col);
    const cards = (column?.cards ?? []).filter((c) => (projectId == null ? c.projectId == null && c.worldId === worldId : c.projectId === projectId));
    if (!cards.length) continue;
    const line = taskColumnLine(col, cards, cut);
    if (line) lines.push(line);
  }
  return lines;
}

function projectBlock(project, ctx, cut) {
  const { cards, tasks, ideas, worldId, asker, now } = ctx;
  const live = sortLive(cards.filter((c) => !c.closed && c.worldId === worldId && c.projectId === project.id));
  const gone = cards.filter((c) => c.closed && c.worldId === worldId && c.projectId === project.id).sort(newerFirst);
  const stopped = gone.filter((c) => c.stopped);
  const sleeps = (c) => c.slept === true || c.sleeping === true;
  const asleep = gone.filter((c) => sleeps(c) && !c.stopped);
  const closed = gone.filter((c) => !sleeps(c) && !c.stopped);
  const stoppedCount = stopped.length ? `, ${stopped.length} stopped by themselves` : "";
  const asleepCount = asleep.length ? `, ${asleep.length} asleep` : "";
  const lines = [`Project "${nameOf(project)}" (id ${project.id}): ${live.length} live${stoppedCount}${asleepCount}, ${closed.length} closed`];
  for (const c of live) lines.push(...sessionLines(c, { project, now, you: c === asker.card, cards }));
  if (stopped.length) lines.push(...stoppedLines(stopped));
  if (asleep.length) lines.push(...asleepLines(asleep, { now, cut }));
  if (closed.length) lines.push(namesLine("Closed", closed, cut));
  lines.push(...taskLinesOf(tasks, worldId, project.id, cut));
  const projectIdeas = (ideas ?? []).filter((i) => i.projectId === project.id).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  if (projectIdeas.length) lines.push(...ideasLines(projectIdeas, cut));
  return lines;
}

function projectTaskBlock(project, tasks) {
  const lines = [`Project "${nameOf(project)}" (id ${project.id})`];
  lines.push(...taskLinesOf(tasks, null, project.id, false));
  return lines;
}

function notInProjectBlock(cards, worldId, asker, now) {
  const odd = sortLive(cards.filter((c) => !c.closed && c.worldId === worldId && c.projectId == null
    && c.coordinates == null && c.program?.coordinator !== true));
  const stopped = cards.filter((c) => c.stopped && c.worldId === worldId && c.projectId == null && c.coordinates == null);
  if (!odd.length && !stopped.length) return null;
  return ["Not in a project", ...(stopped.length ? stoppedLines(stopped) : []), ...odd.flatMap((c) => sessionLines(c, { project: null, now, you: c === asker.card, cards }))];
}

function notTiedBlock(tasks, worldId, cut) {
  const lines = taskLinesOf(tasks, worldId, null, cut);
  return lines.length ? ["Tasks not tied to a project", ...lines] : null;
}

function cutAt(lines, limit) {
  const tail = `… cut at ${limit} characters: patchbay-state --project <id> shows one project in full.`;
  const kept = [];
  let length = 0;
  for (const line of lines) {
    const add = kept.length ? line.length + 1 : line.length;
    if (length + add + 1 + tail.length > limit) break;
    kept.push(line);
    length += add;
  }
  return kept.length ? `${kept.join("\n")}\n${tail}` : tail;
}

const append = (lines, block) => {
  if (!block?.length) return;
  if (lines.length) lines.push("");
  lines.push(...block);
};

export function projectInWorld(world, wanted) {
  return (world?.projects ?? []).find((p) => p.id === wanted)
    ?? (world?.projects ?? []).find((p) => nameOf(p).toLowerCase() === String(wanted).toLowerCase()) ?? null;
}

export function noProjectError(world, wanted) {
  return `No project "${wanted}" in world "${nameOf(world)}". Its projects: ${(world?.projects ?? []).map((p) => p.id).join(", ")}.`;
}

function projectSummary(header, project, world, ctx) {
  const target = projectInWorld(world, project);
  if (!target) return { ok: false, error: noProjectError(world, project) };
  const lines = [...header];
  append(lines, blockedBlock(ctx.cards, { worldId: world.id, projectId: target.id, now: ctx.now }));
  append(lines, queueLines(ctx.queue, { projectId: target.id, now: ctx.now }));
  append(lines, projectBlock(target, ctx, false));
  return { ok: true, text: lines.join("\n") };
}

function allTasksSummary(header, world, tasks) {
  const lines = [...header];
  for (const p of world.projects) append(lines, projectTaskBlock(p, tasks));
  append(lines, notTiedBlock(tasks, world.id, false));
  return { ok: true, text: lines.join("\n") };
}

const nothing = () => null;
const SILENT = { asksOf: nothing, missedOf: nothing, queueOf: nothing };

export function stateSummary({ config, cards, tasks, ideas, asker, project = null, allTasks = false, now, limit = SUMMARY_LIMIT, ...sources }) {
  const { asksOf, missedOf, queueOf } = { ...SILENT, ...sources };
  const allCards = cards ?? [];
  const who = askerOf(config, allCards, asker ?? {});
  if (who.error) return { ok: false, error: who.error };
  const world = worldById(config, who.worldId);
  if (!world) return { ok: false, error: "This session is in no world of Patchbay." };
  const header = headerBlock(world, who, tasks === null);
  const ctx = { cards: allCards, tasks, ideas, worldId: world.id, asker: who, now, queue: queueOf(world.id) };
  if (who.coordinator) append(header, asksOf(world.id));
  append(header, missedOf(world.id, who));
  if (project != null) return projectSummary(header, project, world, ctx);
  if (allTasks) return allTasksSummary(header, world, tasks);
  const lines = [...header];
  append(lines, blockedBlock(ctx.cards, { worldId: world.id, now }));
  append(lines, queueLines(ctx.queue, { now }));
  append(lines, coordinatorBlock(ctx.cards, world.id, ctx.asker, now));
  for (const p of world.projects) append(lines, projectBlock(p, ctx, true));
  append(lines, notInProjectBlock(ctx.cards, world.id, ctx.asker, now));
  append(lines, notTiedBlock(tasks, world.id, true));
  append(lines, [FOOTER]);
  const text = lines.join("\n");
  return { ok: true, text: text.length > limit ? cutAt(lines, limit) : text };
}
