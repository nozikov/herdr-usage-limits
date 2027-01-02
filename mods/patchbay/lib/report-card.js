import { t } from "./i18n.js";
import { sessionWorktree } from "./jump.js";
import { squash } from "./arrival.js";

const HASH_SEEDS = [0xdeadbeef, 0x41c6ce57];
const HASH_STEPS = [2654435761, 1597334677];
const BASE = 36;

function hashOf(text, seed, step) {
  let h = seed;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), step);
    h ^= h >>> 15;
  }
  return (h >>> 0).toString(BASE);
}

export function letterKey(text) {
  const words = squash(text);
  return HASH_SEEDS.map((seed, i) => hashOf(words, seed, HASH_STEPS[i])).join("-");
}

const known = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value != null && value !== ""));

const isWithin = (path, folder) => Boolean(folder) && (path === folder || path.startsWith(`${folder}/`));

function worktreeOf(project, card) {
  if (!project || !card.dir) return null;
  const inFolder = [project.folder, ...(project.repos ?? [])].some((folder) => isWithin(card.dir, folder));
  return inFolder && !sessionWorktree(project, card) ? false : card.dir.replace(/\/+$/, "").split("/").pop();
}

const ASKED_LINE = { lifted: "onNeed.card.liftedAsked", alone: "onNeed.card.liftedAlone" };

function saysOnCard(language, kind, asked) {
  if (kind === "kept") return { word: t(language, "onNeed.card.kept"), says: t(language, "onNeed.card.keptLine") };
  return ASKED_LINE[asked] ? { says: t(language, ASKED_LINE[asked]) } : {};
}

export function cardRecord(config, card, kind, more = {}) {
  const world = (config?.worlds ?? []).find((item) => item.id === card.worldId);
  const project = world?.projects.find((item) => item.id === card.projectId);
  return { kind, session: known({ id: card.id, address: card.address, name: card.name }),
    ...known({ world: world && { id: world.id, name: world.name || world.id }, project: project && (project.name || project.id),
      task: card.task, branch: card.branch, worktree: worktreeOf(project, card), ...more, ...saysOnCard(config?.language, kind, more.asked) }) };
}
