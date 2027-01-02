import { home, notify } from "herdr";
import { coordinatorFiles, coordinatorFolder, ROLE_FILE } from "../lib/coordinator.js";
import { ASK } from "../lib/access.js";
import { permitsFor } from "../lib/coordinator-permits.js";
import { t } from "../lib/i18n.js";
import { asksByItsList, writeCoordinatorFiles } from "../io.js";

const LEAVE_NOTES = { path: "", text: "" };

const roleNews = (view) => (view.roleNews ??= new Set());

export async function refreshRole(view, run) {
  const { config } = view;
  const world = config?.worlds?.find((w) => w.id === run.worldId);
  if (!world) return null;
  const folder = coordinatorFolder(home(), world.id);
  const access = await asksByItsList(folder) ? ASK : config.access;
  const files = coordinatorFiles(world.name || world.id, config.coordinator, config.sessionStarts, permitsFor(access, world, folder, home()));
  const written = await writeCoordinatorFiles(folder, files, LEAVE_NOTES);
  if (written.changed?.includes(ROLE_FILE)) roleNews(view).add(run.sessionId);
  run.roleChanged = roleNews(view).has(run.sessionId);
  run.roleError = written.ok ? null : written.error;
  run.ownFiles = written.kept ?? null;
  return null;
}

export function settleRole(view, run) {
  if (!run.cleared) return;
  roleNews(view).delete(run.sessionId);
  const say = (key, params) => t(view.config?.language, key, params);
  if (run.ownFiles) notify({ title: say("coordinator.settingsKept", { files: run.ownFiles.join(", ") }), level: "info" });
  if (!run.roleError) return;
  notify({ title: say("cleanSlate.oldRole", { world: run.world }), body: say("cleanSlate.oldRole.body", { error: run.roleError }), level: "warning" });
}
