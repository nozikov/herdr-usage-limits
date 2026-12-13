import * as herdr from "herdr";
import { appHome, exec, shared } from "herdr";
import { runSh } from "./sh.js";
import { KEY_BINDINGS, codexBinding, sessionReadResult } from "../lib/session-binding.js";
import { MOD } from "../lib/mod.js";
import { helperArgs } from "../lib/fetch-state.js";
import { agentOfApp, isReadWithoutNumbers } from "../lib/session-agents.js";

const SPEND_HELPER_DEADLINE_MS = 15 * 1000;
const SESSION_HELPER_DEADLINE_MS = 15 * 1000;
const PROVISION_DEADLINE_MS = 30 * 1000;
const REMOTE_HELPER_DEADLINE_MS = 30 * 1000;
const NO_SESSION = { session: null, choices: null, manual: false };
const NOT_INSTALLED = 127;
const COPY_GONE = 86;

const modDir = () => `${appHome()}/mods/${MOD}`;
const helperPath = (helper) => `${modDir()}/${helper}`;
const folderName = (cwd) => (cwd ?? "").split("/").pop();

export const machineOf = (terminal) => (terminal && terminal.includes("/") ? terminal.slice(0, terminal.indexOf("/")) : null);

export const PACK_HELPERS = [
  'cd "$1" || exit 1',
  'id=$(find helpers -type f | LC_ALL=C sort | while IFS= read -r f; do printf "%s\n" "$f"; cat "$f"; done | cksum | cut -d " " -f 1)',
  '[ -n "$id" ] || exit 1',
  'printf "%s\n" "$id"',
  'COPYFILE_DISABLE=1 tar -cf - helpers 2>/dev/null | gzip -n | base64 | tr -d "\n"',
].join("\n");

export const COPY_HELPERS_ONCE_PER_VERSION = [
  'd="$HOME/.cache/herdr-usage-limits/$1"',
  'if [ ! -f "$d/helpers/session.sh" ]; then',
  '  tmp="$d.tmp.$$"',
  '  mkdir -p "$tmp" && printf %s "$2" | base64 -d | tar xzf - -C "$tmp" 2>/dev/null && [ -f "$tmp/helpers/session.sh" ] && { [ -e "$d" ] || mv "$tmp" "$d"; }',
  '  rm -rf "$tmp"',
  "fi",
  '[ -f "$d/helpers/session.sh" ] || exit 1',
  'for old in "$HOME/.cache/herdr-usage-limits"/*; do [ "$old" = "$d" ] || rm -rf "$old"; done',
  'printf %s "$d"',
].join("\n");

export const RUN_COPIED_HELPER = `[ -f "$1" ] || exit ${COPY_GONE}; exec sh "$@"`;

let bundle = null;
function helpersBundle() {
  bundle ??= runSh(["-c", PACK_HELPERS, "sh", modDir()])
    .then((r) => {
      const [id, b64] = r.stdout.split("\n");
      if (r.code !== 0 || !id || !b64) throw new Error("couldn't pack helpers");
      return { id, b64 };
    })
    .catch((e) => {
      bundle = null;
      throw e;
    });
  return bundle;
}

const helpersDirOnMachine = {};
function copiedHelpersDir(machine) {
  helpersDirOnMachine[machine] ??= helpersBundle()
    .then(({ b64, id }) => exec("sh", ["-c", COPY_HELPERS_ONCE_PER_VERSION, "sh", id, b64], { on: machine, timeout: PROVISION_DEADLINE_MS }))
    .then((r) => {
      const dir = r.stdout.trim();
      if (r.code !== 0 || !dir) throw new Error(`couldn't copy helpers to ${machine}`);
      return dir;
    })
    .catch((e) => {
      delete helpersDirOnMachine[machine];
      throw e;
    });
  return helpersDirOnMachine[machine];
}

async function runCopiedHelper(machine, helper, args, opts) {
  const dir = await copiedHelpersDir(machine);
  return exec("sh", ["-c", RUN_COPIED_HELPER, "sh", `${dir}/${helper}`, ...args], { timeout: REMOTE_HELPER_DEADLINE_MS, ...opts, on: machine });
}

async function runHelper(machine, helper, args, opts = {}) {
  if (!machine) return runSh([helperPath(helper), ...args], Object.keys(opts).length ? opts : undefined);
  const first = await runCopiedHelper(machine, helper, args, opts);
  if (first.code !== COPY_GONE) return first;
  delete helpersDirOnMachine[machine];
  return runCopiedHelper(machine, helper, args, opts);
}

const remoteMachines = () => (herdr.machines?.() ?? []).filter((m) => m.name && m.layout === "ready").map((m) => m.name);

export const readyOtherMachines = () => remoteMachines().join(",");

const machineWhereProviderAnswered = {};

async function rememberedMachineFirstThenTheOthers(p, args, opts, local) {
  const ready = remoteMachines();
  const known = machineWhereProviderAnswered[p.id];
  const order = known && ready.includes(known) ? [known, ...ready.filter((m) => m !== known)] : ready;
  for (const m of order) {
    const r = await runHelper(m, p.helper, args, opts).catch(() => null);
    if (r && r.code !== NOT_INSTALLED) {
      machineWhereProviderAnswered[p.id] = m;
      return r;
    }
  }
  delete machineWhereProviderAnswered[p.id];
  return local;
}

export function runProviderHelper(p, withPlan = false, { otherMachines = false } = {}) {
  const args = [helperPath(p.helper), ...helperArgs(p, withPlan)];
  const spend = p.kind === "spend";
  const ran = spend ? runSh(args, { timeout: SPEND_HELPER_DEADLINE_MS }) : runSh(args);
  return ran.then((r) => (r.code === NOT_INSTALLED && !spend && otherMachines && remoteMachines().length ? rememberedMachineFirstThenTheOthers(p, helperArgs(p, withPlan), {}, r) : r));
}

function bindingFor(agent, terminal, pid) {
  if (!agent.offersPicker) return null;
  return codexBinding(shared(KEY_BINDINGS), terminal, pid, shared("patchbay.chat.bindings"), shared("patchbay.sessions")?.boot);
}

function sessionArgs(agent, pid, binding, thisComputersClaudeDirs) {
  const args = [agent.mode, String(pid)];
  if (binding) args.push(binding.id, binding.identity);
  if (agent.tracksAccount) args.push(...thisComputersClaudeDirs);
  return args;
}

export async function readTerminalSession(terminal, { claudeDirs = [], numbers = true, otherMachines = false } = {}) {
  try {
    const info = JSON.parse((await exec("hc", ["get", terminal])).stdout);
    const agent = agentOfApp(info.status?.app);
    const pid = info.foreground?.pid;
    if (!agent || !pid || (!numbers && !isReadWithoutNumbers(agent))) return NO_SESSION;
    const machine = machineOf(terminal);
    if (machine && !otherMachines) return NO_SESSION;
    const binding = bindingFor(agent, terminal, pid);
    const args = sessionArgs(agent, pid, binding, machine ? [] : claudeDirs);
    const result = await runHelper(machine, "helpers/session.sh", args, { timeout: SESSION_HELPER_DEADLINE_MS });
    return sessionReadResult(result, agent.mode, binding, pid, folderName(info.cwd));
  } catch {
    return NO_SESSION;
  }
}
