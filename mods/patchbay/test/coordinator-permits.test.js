import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./stubs/hooks.mjs";
import { H, resetHost } from "./stubs/ui.mjs";
import { CODEX_RULES, OPENCODE_FILE, PERMIT_FILES, PERMITS_FILE, coordinatorPermits, permitsFor } from "../lib/coordinator-permits.js";
import { coordinatorFiles } from "../lib/coordinator.js";

const { writeCoordinatorFiles } = await import("../io/coordinator.js");
const WORLD = { id: "w", projects: [{ folder: "/w/site", repos: ["/w/api"], worktreeRoots: ["/w/trees"] }, { folder: "" }] };
const rules = () => JSON.parse(coordinatorPermits(WORLD, "/h/.herdr/coordinators/w", "/h")).permissions;
const starts = (list, command) => list.some((rule) => rule === `Bash(${command})` || rule === `Bash(${command} *)`);

test("without asking: the coordinator's own commands, reading terminals, reading its world, writing in its folder", () => {
  const { allow } = rules();
  for (const name of ["state", "start", "wake", "tell", "unblock", "close", "ask", "report", "beside", "idea"]) assert.ok(starts(allow, `patchbay-${name}`), name);
  for (const command of ["hc read", "hc get", "git -C /w/site log", "git -C /w/api show"]) assert.ok(starts(allow, command), command);
  assert.ok(allow.includes("Read(//w/trees/**)") && allow.includes("Edit(//h/.herdr/coordinators/w/**)"));
  assert.equal(allow.filter((rule) => rule.startsWith("Edit(")).length, 1);
});

test("asked even where the person's own settings allow everything", () => {
  const { ask, allow } = rules();
  for (const command of ["patchbay-secret", "hc kill", "git push", "rm"]) {
    assert.ok(starts(ask, command), command);
    assert.ok(!starts(allow, command), command);
  }
  assert.ok(ask.includes("Bash(git *--output*)"));
});

test("the coordinator cannot widen its own list: its settings are never edited, and a command naming them is asked", () => {
  const { deny, ask } = rules();
  for (const own of [".claude/**", ".codex/**", "opencode.json"]) assert.ok(deny.includes(`Edit(//h/.herdr/coordinators/w/${own})`), own);
  assert.ok(ask.includes("Bash(*.claude*)"));
});

const TYPING = ["hc send", "hc keys", "hc interrupt", "hc attach", "hc connect", "hc -* send", "hc -* keys", "herdr-app do terminal.send_key", "herdr-app do terminal.paste"];
const filesOf = (access) => permitsFor(access, WORLD, "/c", "/h");

test("typing into a terminal past Patchbay is forbidden whatever the access, and never merely asked or allowed", () => {
  for (const access of ["ask", "full"]) {
    const files = filesOf(access), { deny, allow = [], ask = [] } = JSON.parse(files[PERMITS_FILE]).permissions, { bash } = JSON.parse(files[OPENCODE_FILE]).permission;
    for (const command of TYPING) {
      assert.ok(deny.includes(`Bash(${command})`) && deny.includes(`Bash(${command} *)`), `${access} ${command}`);
      assert.ok(!starts([...allow, ...ask], command), `${access} ${command}`);
      assert.deepEqual([bash[command], bash[`${command} *`], bash[`*/${command} *`]], ["deny", "deny", "deny"]);
    }
    assert.match(files[CODEX_RULES], /^prefix_rule\(pattern=\["hc",\["send","keys","interrupt","attach","connect"\]\], decision="forbidden"/);
    assert.ok(files[CODEX_RULES].includes('pattern=["hc","--json",["send","keys",'), "a key before the verb");
  }
});

test("full access stays full: its files only forbid, so no command that ran without asking begins to ask", () => {
  const files = filesOf("full");
  assert.deepEqual(Object.keys(JSON.parse(files[PERMITS_FILE])), ["permissions"]);
  assert.deepEqual(Object.keys(JSON.parse(files[PERMITS_FILE]).permissions), ["deny"]);
  assert.deepEqual([...new Set(Object.values(JSON.parse(files[OPENCODE_FILE]).permission.bash))], ["deny"]);
  assert.doesNotMatch(files[CODEX_RULES], /"(prompt|allow)"/);
});

test("the files of every agent lie beside the role, so a change of the agent leaves no gap", () => {
  assert.deepEqual(Object.keys(coordinatorFiles("W")), ["AGENTS.md", "CLAUDE.md"]);
  for (const access of ["ask", "full"]) assert.deepEqual(Object.keys(coordinatorFiles("W", undefined, undefined, filesOf(access))), ["AGENTS.md", "CLAUDE.md", ...PERMIT_FILES]);
});

function trialFolder(t) {
  resetHost();
  H.exec = (command, args) => ({ code: 0, stderr: "", stdout: execFileSync(command, args, { encoding: "utf8" }) });
  const folder = mkdtempSync(join(tmpdir(), "pb-permits-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return { folder, textOf: (name) => readFileSync(join(folder, name), "utf8"), write: (files) => writeCoordinatorFiles(folder, files, { path: "notes/index.md", text: "# Notebook\n" }) };
}

test("they land in the coordinator's folder only, and a change of the access takes the other list's place", async (t) => {
  const { textOf, write } = trialFolder(t), ask = filesOf("ask"), full = filesOf("full");
  assert.deepEqual(await write(ask), { ok: true });
  for (const name of PERMIT_FILES) assert.equal(textOf(name), ask[name]);
  assert.deepEqual(await write(full), { ok: true, changed: [PERMITS_FILE] });
  assert.equal(textOf(PERMITS_FILE), full[PERMITS_FILE]);
});

test("a settings file the person wrote or edited is theirs: never rewritten, and it is named", async (t) => {
  const { folder, textOf, write } = trialFolder(t), ask = filesOf("ask"), full = filesOf("full"), own = '{"permission":{"bash":"ask"}}\n';
  writeFileSync(join(folder, OPENCODE_FILE), own);
  assert.deepEqual(await write(full), { ok: true, kept: [OPENCODE_FILE] });
  assert.equal(textOf(OPENCODE_FILE), own);
  writeFileSync(join(folder, PERMITS_FILE), full[PERMITS_FILE].replace('"deny"', '"mine": true, "deny"'));
  assert.deepEqual(await write(ask), { ok: true, kept: [PERMITS_FILE, OPENCODE_FILE] });
  assert.ok(textOf(PERMITS_FILE).includes('"mine": true'));
  assert.equal(textOf(CODEX_RULES), full[CODEX_RULES]);
});

test("a closed note goes to the archive without asking; a move that could reach outside the notebook is asked", () => {
  const { allow, ask } = rules();
  assert.ok(allow.includes("Bash(mv -n notes/* notes/archive/)"));
  for (const rule of ["Bash(mv *..*)", "Bash(mv * /*)", "Bash(mv *~*)", "Bash(mv *$*)"]) assert.ok(ask.includes(rule), rule);
});

test("git diff compares any two files of the disk when they lie outside the repository, so only forms that take no path run without asking", () => {
  const { allow, ask } = rules();
  const diffs = allow.filter((rule) => rule.startsWith("Bash(git -C /w/site diff"));
  assert.deepEqual(diffs, ["diff", "diff --stat", "diff HEAD", "diff HEAD --stat", "diff --cached", "diff --cached --stat"]
    .map((form) => `Bash(git -C /w/site ${form})`));
  assert.ok(ask.includes("Bash(git *--no-index*)"));
});
