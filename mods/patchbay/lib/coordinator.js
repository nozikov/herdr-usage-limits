import { coordinatorRole } from "./coordinator-role.js";
import { NOTES_INDEX, WORLD_NOTES } from "./notebook.js";
import { newConversationOf } from "./models.js";

export const COORDINATORS_UNDER_HOME = ".herdr/coordinators";
export const ROLE_FILE = "AGENTS.md";
export const NOTES_START = "# Notebook\n";

export function coordinatorFolder(home, worldId) {
  return `${home.replace(/\/+$/, "")}/${COORDINATORS_UNDER_HOME}/${worldId}`;
}

export function coordinatorFiles(worldName, co, starts, permits = {}) {
  return { [ROLE_FILE]: coordinatorRole(worldName, co, starts), "CLAUDE.md": `@AGENTS.md\n@${WORLD_NOTES}\n@${NOTES_INDEX}\n`, ...permits };
}

export function coordinatedWorld(config, record, cwd) {
  const worlds = config.worlds;
  if (worlds.some((w) => w.id === record?.coordinates)) return record.coordinates;
  const id = typeof cwd === "string" ? cwd.match(/\/\.herdr\/coordinators\/([^/]+)(?:\/|$)/)?.[1] : null;
  return worlds.some((w) => w.id === id) ? id : null;
}

export function coordinatorsOf(sessions, worldId) {
  return (sessions ?? [])
    .filter((s) => s?.tab && s.coordinates === worldId)
    .sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0));
}

export function startedOf(sessions, worldId) {
  return (sessions ?? [])
    .filter((s) => s && !s.closed && s.startedBy === worldId && s.coordinates == null && s.program?.coordinator !== true)
    .map((s) => ({ id: s.id, name: s.name, state: s.state, program: s.program ?? null }));
}

export function cleanSlateOffered(session) {
  return Boolean(session && !session.closed && (session.coordinates != null || session.program?.coordinator === true) && newConversationOf(session.agent));
}
