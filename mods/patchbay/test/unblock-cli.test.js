import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readdir, readFile, writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = new URL("../bin/patchbay-unblock", import.meta.url).pathname;
let home;
beforeEach(async () => { home = await mkdtemp(join(tmpdir(), "pb-unblock-cli-")); });
afterEach(async () => { await rm(home, { recursive: true, force: true }); });

function run(args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { cwd: home,
      env: { PATH: process.env.PATH, HERDR_APP_HOME: home, HC_TERMINAL_ID: "t1", ...env } });
    let stdout = "", stderr = "";
    child.stdout.on("data", (data) => { stdout += data; });
    child.stderr.on("data", (data) => { stderr += data; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.end();
  });
}

async function respond(answer) {
  const asks = join(home, "data", "patchbay", "agent-asks");
  const answers = join(home, "data", "patchbay", "agent-answers");
  for (let i = 0; i < 100; i++) {
    const file = (await readdir(asks).catch(() => [])).find((name) => name.endsWith(".json"));
    if (file) {
      const ask = JSON.parse(await readFile(join(asks, file), "utf8"));
      await unlink(join(asks, file));
      await writeFile(join(answers, file), JSON.stringify(answer));
      return ask;
    }
    await new Promise((resolve) => { setTimeout(resolve, 20); });
  }
  return null;
}

test("unblock sends the quoted reference as an unblock ask", async () => {
  const child = run(["Child session", "--why", "The poster came"]);
  const ask = await respond({ ok: true, text: 'The owner is asked.' });
  const result = await child;
  assert.deepEqual(result, { code: 0, stdout: "The owner is asked.\n", stderr: "" });
  assert.equal(ask.kind, "unblock");
  assert.equal(ask.terminal, "t1");
  assert.deepEqual(ask.args, { session: "Child session", why: "The poster came" });
  assert.equal(ask.until - ask.at, 15000);
  assert.deepEqual(await readdir(join(home, "data", "patchbay", "agent-answers")), []);
});

test("without a reason or with --cancel the ask says so, and Patchbay answers what to do", async () => {
  for (const [args, sent] of [[["t2"], { session: "t2", why: null }], [["t2", "--cancel"], { session: "t2", why: null, cancel: true }]]) {
    const child = run(args);
    assert.deepEqual((await respond({ ok: true, text: "ok" })).args, sent);
    await child;
  }
});

test("a refusal prints the reason and exits with one", async () => {
  const child = run(["t2"]);
  await respond({ ok: false, error: "only the coordinator can lift a block" });
  assert.deepEqual(await child, { code: 1, stdout: "", stderr: "patchbay-unblock: only the coordinator can lift a block\n" });
});

test("missing, empty or multiple references ask nothing", async () => {
  for (const args of [[], ["  "], ["one", "two"], ["one", "--cancel", "--why", "x"], ["--nope"]]) {
    const result = await run(args);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /usage: patchbay-unblock <address, name or id>/);
    assert.deepEqual(await readdir(join(home, "data")).catch(() => []), []);
  }
});

test("an unanswered ask times out and removes the ask", async () => {
  const result = await run(["t2"], { PATCHBAY_ASK_WAIT_MS: "10" });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /Patchbay did not answer/);
  assert.deepEqual(await readdir(join(home, "data", "patchbay", "agent-asks")), []);
});
