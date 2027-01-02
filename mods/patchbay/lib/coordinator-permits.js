import { ASK } from "./access.js";
import { ownMemoryFolder } from "./agent-memory.js";
import { NOTES_ARCHIVE } from "./notebook.js";

export const PERMITS_FILE = ".claude/settings.json";
export const CODEX_RULES = ".codex/rules/patchbay.rules";
export const OPENCODE_FILE = "opencode.json";
export const PERMIT_FILES = Object.freeze([PERMITS_FILE, CODEX_RULES, OPENCODE_FILE]);

const COMMANDS = ["state", "start", "wake", "tell", "unblock", "close", "ask", "report", "beside", "idea"];
const HC_ALLOWED = ["read", "get"];
const HC_TYPES = ["send", "keys", "interrupt", "attach", "connect"];
const HC_BEFORE_VERB = "--json";
const APP_TYPES = ["terminal.send_key", "terminal.paste"];
const TYPES_PAST_PATCHBAY = [...HC_TYPES.flatMap((verb) => [`hc ${verb}`, `hc -* ${verb}`]), ...APP_TYPES.map((name) => `herdr-app do ${name}`)];
const GIT_READS = ["status", "log", "show"];
const GIT_DIFFS = ["diff", "diff --stat", "diff HEAD", "diff HEAD --stat", "diff --cached", "diff --cached --stat"];
const ARCHIVE_NOTES = `mv -n notes/* ${NOTES_ARCHIVE}/`;
const MOVES_ELSEWHERE = ["mv *..*", "mv * /*", "mv *~*", "mv *$*"];
const ASKED_ALWAYS = [...MOVES_ELSEWHERE, "git *--output*", "git *--ext-diff*", "git *--no-index*", "*.claude*"];
const ASKED = ["patchbay-secret", "hc kill", "hc server", "git push", "git -C * push", "rm"];

const bash = (command) => `Bash(${command})`;
const withArguments = (command) => [bash(command), bash(`${command} *`)];
const under = (folder) => `/${folder}/**`;
const asJson = (value) => `${JSON.stringify(value, null, 2)}\n`;

const worldFolders = (world) => [...new Set((world.projects ?? []).flatMap((p) => [p.folder, ...(p.repos ?? []), ...(p.worktreeRoots ?? [])])
  .filter((folder) => typeof folder === "string" && folder.startsWith("/")))];

const denied = (folder) => [
  ...TYPES_PAST_PATCHBAY.flatMap(withArguments),
  `Edit(${under(`${folder}/.claude`)})`, `Edit(${under(`${folder}/.codex`)})`, `Edit(/${folder}/${OPENCODE_FILE})`,
];

export function coordinatorPermits(world, folder, home) {
  const folders = worldFolders(world), memory = ownMemoryFolder("claude", home, folder);
  return asJson({ permissions: {
    allow: [
      ...COMMANDS.flatMap((name) => withArguments(`patchbay-${name}`)),
      ...HC_ALLOWED.flatMap((verb) => withArguments(`hc ${verb}`)),
      bash(ARCHIVE_NOTES),
      ...folders.flatMap((f) => GIT_READS.flatMap((verb) => withArguments(`git -C ${f} ${verb}`))),
      ...folders.flatMap((f) => GIT_DIFFS.map((form) => bash(`git -C ${f} ${form}`))),
      ...folders.map((f) => `Read(${under(f)})`),
      `Read(${under(folder)})`,
      `Read(${under(memory)})`,
      `Edit(${under(folder)})`,
    ],
    ask: [...ASKED.flatMap(withArguments), ...ASKED_ALWAYS.map(bash)],
    deny: denied(folder),
    additionalDirectories: folders,
  } });
}

const bansOnly = (folder) => asJson({ permissions: { deny: denied(folder) } });

const INSTEAD = "Use patchbay-tell: Patchbay checks the message first.";
const codexRule = (pattern) => `prefix_rule(pattern=${JSON.stringify(pattern)}, decision="forbidden", justification=${JSON.stringify(INSTEAD)})\n`;
const codexRules = () => codexRule(["hc", HC_TYPES]) + codexRule(["hc", HC_BEFORE_VERB, HC_TYPES]) + codexRule(["herdr-app", "do", APP_TYPES]);

const openCodeBans = () => asJson({ permission: { bash: Object.fromEntries(TYPES_PAST_PATCHBAY
  .flatMap((command) => [command, `${command} *`, `*/${command}`, `*/${command} *`]).map((pattern) => [pattern, "deny"])) } });

export const permitsFor = (access, world, folder, home) => ({
  [PERMITS_FILE]: access === ASK ? coordinatorPermits(world, folder, home) : bansOnly(folder),
  [CODEX_RULES]: codexRules(),
  [OPENCODE_FILE]: openCodeBans(),
});
