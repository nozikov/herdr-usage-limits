import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { host, resetHost } from "./stubs/host.mjs";
import { HERE } from "./_util.js";

const REMOTE_DIR = "/home/me/.cache/herdr-usage-limits/abcd1234";
const CODEX = { id: "codex", helper: "helpers/codex-limits.sh" };
const ON = { otherMachines: true };
const CLAUDE_SESSION = "tokens=50000 window=200000 calls=12 compactions=1 lastTrigger=auto lastPre=180000 lastPost=40000";

let fresh = 0;
const freshHelpersModule = () => import(`../io/helpers.js?case=${++fresh}`);

const packs = (args) => args[0] === "-c" && args[1].includes("gzip -n");
const provisions = (args) => args[0] === "-c" && args[1].includes("base64 -d");
const helperRun = (args) => (args[0] === "-c" && args[1].includes("exit 86") ? args.slice(3) : args);

function fakeMachines({ local = {}, remote = {}, reachable = true, terminal = null } = {}) {
  host.exec = async (cmd, args = [], opts = {}) => {
    if (cmd === "hc" && args[0] === "get") return { code: 0, stdout: JSON.stringify(terminal) };
    if (cmd !== "sh") return { code: 1, stdout: "" };
    if (packs(args)) return { code: 0, stdout: "1234567\nSEVMUEVSUw==" };
    if (opts.on && !reachable) throw new Error(`${opts.on} unreachable`);
    if (provisions(args)) return { code: 0, stdout: REMOTE_DIR };
    const [path, ...rest] = helperRun(args);
    const script = path.split("/helpers/").pop();
    const table = opts.on ? remote : local;
    return (table[script] ?? (() => ({ code: 127, stdout: "" })))(rest);
  };
}

function codexOnlyOnVps() {
  resetHost();
  host.machines = [{ name: "vps", layout: "ready" }];
  fakeMachines({ remote: { "codex-limits.sh": () => ({ code: 0, stdout: "from vps" }) } });
}

const remoteRuns = () => host.execs.filter(([cmd, args, opts]) => cmd === "sh" && opts?.on && !provisions(args));
const localRuns = () => host.execs.filter(([cmd, args, opts]) => cmd === "sh" && !opts?.on && !packs(args));
const copies = () => host.execs.filter(([, args]) => provisions(args ?? []));

test("machineOf: an address with a machine prefix runs there, a bare one here", async () => {
  const { machineOf } = await freshHelpersModule();
  assert.equal(machineOf("vps/t7"), "vps");
  assert.equal(machineOf("t1"), null);
  assert.equal(machineOf(null), null);
});

test("provider: installed here → runs here and never touches another machine", async () => {
  resetHost();
  host.machines = [{ name: null, layout: "ready" }, { name: "vps", layout: "ready" }];
  fakeMachines({ local: { "codex-limits.sh": () => ({ code: 0, stdout: "here" }) } });
  const { runProviderHelper } = await freshHelpersModule();
  assert.equal((await runProviderHelper(CODEX, false, ON)).stdout, "here");
  assert.equal(remoteRuns().length, 0);
  assert.equal(copies().length, 0);
});

test("provider: not installed here → the first connected machine that has it answers, and is remembered", async () => {
  resetHost();
  host.machines = [
    { name: null, layout: "ready" },
    { name: "offline", layout: "unavailable" },
    { name: "vps", layout: "ready" },
  ];
  fakeMachines({ remote: { "codex-limits.sh": () => ({ code: 0, stdout: "from vps" }) } });
  const { runProviderHelper } = await freshHelpersModule();
  assert.equal((await runProviderHelper(CODEX, false, ON)).stdout, "from vps");
  const [[, args, opts]] = remoteRuns();
  assert.deepEqual([helperRun(args)[0], opts.on], [`${REMOTE_DIR}/helpers/codex-limits.sh`, "vps"]);
  assert.equal(host.execs.some(([, , o]) => o?.on === "offline"), false, "an unavailable machine is skipped");

  host.execs = [];
  assert.equal((await runProviderHelper(CODEX, false, ON)).stdout, "from vps");
  assert.equal(localRuns().length, 1, "the local helper always runs first (a missing CLI answers 127 at once)");
  assert.equal(remoteRuns().length, 1, "then the machine that answered is asked, without searching the others");
  assert.equal(copies().length, 0, "helpers are copied once per machine");
});

test("provider: a CLI installed here later wins over the machine that answered before", async () => {
  resetHost();
  host.machines = [{ name: "vps", layout: "ready" }];
  const local = {};
  fakeMachines({ local, remote: { "codex-limits.sh": () => ({ code: 0, stdout: "from vps" }) } });
  const { runProviderHelper } = await freshHelpersModule();
  assert.equal((await runProviderHelper(CODEX, false, ON)).stdout, "from vps");

  local["codex-limits.sh"] = () => ({ code: 0, stdout: "from here" });
  host.execs = [];
  assert.equal((await runProviderHelper(CODEX, false, ON)).stdout, "from here");
  assert.equal(remoteRuns().length, 0, "once it answers here, no machine is asked");
});

test("provider: a remembered machine that no longer has the CLI is forgotten and the others are asked", async () => {
  resetHost();
  host.machines = [{ name: "vps", layout: "ready" }, { name: "box", layout: "ready" }];
  const vps = { "codex-limits.sh": () => ({ code: 0, stdout: "from vps" }) };
  host.exec = null;
  fakeMachines({ remote: vps });
  const base = host.exec;
  host.exec = async (cmd, args = [], opts = {}) => {
    const script = (helperRun(args)[0] ?? "").split("/helpers/").pop();
    if (cmd === "sh" && opts.on === "vps" && script === "codex-limits.sh" && !vps["codex-limits.sh"]) return { code: 127, stdout: "" };
    if (cmd === "sh" && opts.on === "box" && script === "codex-limits.sh") return { code: 0, stdout: "from box" };
    return base(cmd, args, opts);
  };
  const { runProviderHelper } = await freshHelpersModule();
  assert.equal((await runProviderHelper(CODEX, false, ON)).stdout, "from vps");
  delete vps["codex-limits.sh"];
  assert.equal((await runProviderHelper(CODEX, false, ON)).stdout, "from box");
});

test("provider: installed nowhere, or the machine is unreachable → not installed, without throwing", async () => {
  resetHost();
  host.machines = [{ name: "vps", layout: "ready" }];
  fakeMachines({ reachable: false });
  const { runProviderHelper } = await freshHelpersModule();
  assert.equal((await runProviderHelper(CODEX, false, ON)).code, 127);
});

test("copy removed on the other machine: it is copied again and the helper still answers", async () => {
  codexOnlyOnVps();
  const base = host.exec;
  let removed = false;
  host.exec = async (cmd, args = [], opts = {}) => {
    if (removed && opts.on && helperRun(args) !== args) {
      removed = false;
      return { code: 86, stdout: "" };
    }
    return base(cmd, args, opts);
  };
  const { runProviderHelper } = await freshHelpersModule();
  await runProviderHelper(CODEX, false, ON);

  removed = true;
  host.execs = [];
  assert.equal((await runProviderHelper(CODEX, false, ON)).stdout, "from vps");
  assert.equal(copies().length, 1);
});

test("copy check: a missing helper is told apart from a CLI that is not installed", async () => {
  const { RUN_COPIED_HELPER } = await freshHelpersModule();
  const dir = mkdtempSync(join(tmpdir(), "ul-run-"));
  writeFileSync(join(dir, "x.sh"), 'echo "$1"; exit 127\n');
  assert.equal(sh(RUN_COPIED_HELPER, [join(dir, "gone.sh")]).status, 86);
  const ran = sh(RUN_COPIED_HELPER, [join(dir, "x.sh"), "a b"]);
  assert.deepEqual([ran.status, ran.stdout], [127, "a b\n"]);
});

test("provider: spend helpers stay local", async () => {
  resetHost();
  host.machines = [{ name: "vps", layout: "ready" }];
  fakeMachines({ remote: { "pi-spend.sh": () => ({ code: 0, stdout: "remote" }) } });
  const { runProviderHelper } = await freshHelpersModule();
  assert.equal((await runProviderHelper({ id: "pi", kind: "spend", helper: "helpers/pi-spend.sh" }, false, ON)).code, 127);
  assert.equal(remoteRuns().length, 0);
});

async function readRemoteClaudeSession(options) {
  resetHost();
  const terminal = { status: { app: "claude-code" }, foreground: { pid: 4242 }, cwd: "/srv/app" };
  fakeMachines({ terminal, remote: { "session.sh": () => ({ code: 0, stdout: CLAUDE_SESSION }) } });
  const { readTerminalSession } = await freshHelpersModule();
  return readTerminalSession("vps/t7", options);
}

test("session: a terminal on another machine is read there, without this computer's Claude folders", async () => {
  const read = await readRemoteClaudeSession({ claudeDirs: ["/Users/me/.claude-work"], otherMachines: true });
  assert.equal(read.session.data.tokens, 50000);
  assert.equal(read.session.title, "app");
  const [[, args, opts]] = remoteRuns();
  assert.equal(opts.on, "vps");
  assert.deepEqual(helperRun(args), [`${REMOTE_DIR}/helpers/session.sh`, "claude", "4242"]);
});

test("session: a terminal here is read here, with the Claude folders", async () => {
  resetHost();
  const terminal = { status: { app: "claude-code" }, foreground: { pid: 7 }, cwd: "/Users/me/app" };
  fakeMachines({ terminal, local: { "session.sh": () => ({ code: 0, stdout: CLAUDE_SESSION }) } });
  const { readTerminalSession } = await freshHelpersModule();
  await readTerminalSession("t1", { claudeDirs: ["/Users/me/.claude-work"] });
  const [[, args]] = localRuns();
  assert.deepEqual(args, ["/app/mods/usage-limits/helpers/session.sh", "claude", "7", "/Users/me/.claude-work"]);
  assert.equal(remoteRuns().length, 0);
});

const MOD_DIR = join(HERE, "..");
const sh = (script, args, env = {}) => spawnSync("sh", ["-c", script, "sh", ...args], { encoding: "utf8", env: { ...process.env, ...env } });

function packed(dir, PACK_HELPERS) {
  const r = sh(PACK_HELPERS, [dir]);
  assert.equal(r.status, 0, r.stderr);
  const [id, b64] = r.stdout.split("\n");
  return { id, b64 };
}

test("off by default: a CLI missing here stays not installed, no machine is touched", async () => {
  codexOnlyOnVps();
  const { runProviderHelper } = await freshHelpersModule();
  assert.equal((await runProviderHelper(CODEX)).code, 127);
  assert.equal(remoteRuns().length + copies().length, 0);
});

test("off by default: a terminal on another machine has no session, and nothing runs there", async () => {
  const read = await readRemoteClaudeSession({ claudeDirs: [] });
  assert.equal(read.session, null);
  assert.equal(remoteRuns().length + localRuns().length + copies().length, 0);
});

test("pack: the same helpers give the same fingerprint, a changed helper a new one", async () => {
  const { PACK_HELPERS } = await freshHelpersModule();
  const first = packed(MOD_DIR, PACK_HELPERS);
  const again = packed(MOD_DIR, PACK_HELPERS);
  assert.match(first.id, /^\d+$/);
  assert.equal(again.id, first.id);
  assert.equal(again.b64, first.b64, "the archive itself is reproducible");

  const copy = mkdtempSync(join(tmpdir(), "ul-pack-"));
  cpSync(join(MOD_DIR, "helpers"), join(copy, "helpers"), { recursive: true });
  writeFileSync(join(copy, "helpers", "session.sh"), "#!/bin/sh\nexit 0\n");
  assert.notEqual(packed(copy, PACK_HELPERS).id, first.id);
});

test("copy: unpacks once into ~/.cache/herdr-usage-limits/<fingerprint>, leaves no temporary folder", async () => {
  const { PACK_HELPERS, COPY_HELPERS_ONCE_PER_VERSION } = await freshHelpersModule();
  const { id, b64 } = packed(MOD_DIR, PACK_HELPERS);
  const home = mkdtempSync(join(tmpdir(), "ul-home-"));
  const first = sh(COPY_HELPERS_ONCE_PER_VERSION, [id, b64], { HOME: home });
  const dir = join(home, ".cache", "herdr-usage-limits", id);
  assert.deepEqual([first.status, first.stdout], [0, dir]);
  assert.ok(existsSync(join(dir, "helpers", "awk", "claude-session.awk")));
  assert.deepEqual(readdirSync(join(home, ".cache", "herdr-usage-limits")), [id]);

  const again = sh(COPY_HELPERS_ONCE_PER_VERSION, [id, "not base64 at all"], { HOME: home });
  assert.deepEqual([again.status, again.stdout], [0, dir], "an existing copy is reused as is");
});

test("copy: a broken archive leaves nothing behind and prints no folder", async () => {
  const { COPY_HELPERS_ONCE_PER_VERSION } = await freshHelpersModule();
  const home = mkdtempSync(join(tmpdir(), "ul-home-"));
  const r = sh(COPY_HELPERS_ONCE_PER_VERSION, ["42", "bm90IGEgdGFy"], { HOME: home });
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, "");
  assert.deepEqual(readdirSync(join(home, ".cache", "herdr-usage-limits")), []);
});

test("copy: copying a new version removes the older fingerprint folders, and only then", async () => {
  const { PACK_HELPERS, COPY_HELPERS_ONCE_PER_VERSION } = await freshHelpersModule();
  const { id, b64 } = packed(MOD_DIR, PACK_HELPERS);
  const home = mkdtempSync(join(tmpdir(), "ul-home-"));
  const cache = join(home, ".cache", "herdr-usage-limits");
  for (const old of ["111", "222"]) {
    mkdirSync(join(cache, old, "helpers"), { recursive: true });
    writeFileSync(join(cache, old, "helpers", "session.sh"), "#!/bin/sh\n");
  }
  const r = sh(COPY_HELPERS_ONCE_PER_VERSION, [id, b64], { HOME: home });
  assert.deepEqual([r.status, r.stdout], [0, join(cache, id)]);
  assert.deepEqual(readdirSync(cache), [id], "only the new copy is left");
});

test("copy: a broken archive keeps the older copies", async () => {
  const { COPY_HELPERS_ONCE_PER_VERSION } = await freshHelpersModule();
  const home = mkdtempSync(join(tmpdir(), "ul-home-"));
  const cache = join(home, ".cache", "herdr-usage-limits");
  mkdirSync(join(cache, "111", "helpers"), { recursive: true });
  writeFileSync(join(cache, "111", "helpers", "session.sh"), "#!/bin/sh\n");
  const r = sh(COPY_HELPERS_ONCE_PER_VERSION, ["42", "bm90IGEgdGFy"], { HOME: home });
  assert.notEqual(r.status, 0);
  assert.deepEqual(readdirSync(cache), ["111"]);
});
