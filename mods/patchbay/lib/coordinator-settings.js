import { validModel } from "./models.js";
import { ASK, FULL } from "./access.js";
import { fullAccessFlags, hasLaunch, launchFlags } from "./launch.js";
import { VIEWS } from "./store.js";
import { CHAT_AGENTS } from "./view.js";

export const OWN = "default";
export const LIMIT_MIN = 1;
export const LIMIT_MAX = 20;
export const COORDINATOR_DEFAULTS = Object.freeze({
  agent: "claude", agentChosen: false, model: OWN, effort: OWN, view: "chat", typeInto: true, autoCleanSlate: true, autoUpdate: true,
});

export const PROGRAM_KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;
export const WORD = /^[a-z]+$/;
export const matching = (value, pattern, fallback) => (typeof value === "string" && pattern.test(value) ? value : fallback);
const boolean = (value, fallback) => (typeof value === "boolean" ? value : fallback);

export function clampLimit(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(LIMIT_MAX, Math.max(LIMIT_MIN, Math.trunc(n))) : null;
}

export function parseCoordinator(raw) {
  const co = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const d = COORDINATOR_DEFAULTS;
  return {
    agent: matching(co.agent, PROGRAM_KEY, d.agent),
    agentChosen: PROGRAM_KEY.test(String(co.agent ?? "")),
    model: validModel(co.model) ? co.model : OWN,
    effort: matching(co.effort, WORD, OWN),
    view: VIEWS.includes(co.view) ? co.view : d.view,
    typeInto: co.typeInto === undefined ? d.typeInto : co.typeInto === true,
    autoCleanSlate: boolean(co.autoCleanSlate, d.autoCleanSlate),
    autoUpdate: boolean(co.autoUpdate, d.autoUpdate),
  };
}

export function coordinatorFlags(agent, co = COORDINATOR_DEFAULTS, access = ASK) {
  if (!hasLaunch(agent)) return access === FULL ? fullAccessFlags(agent) : [];
  return launchFlags(agent, { perm: access, model: co.model === OWN ? null : co.model,
    effort: co.effort === OWN ? null : co.effort }, {});
}

export function coordinatorView(agent, co = COORDINATOR_DEFAULTS) {
  return co.view === "chat" && CHAT_AGENTS.includes(agent) ? "chat" : "terminal";
}
