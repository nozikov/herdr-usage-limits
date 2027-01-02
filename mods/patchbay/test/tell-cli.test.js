import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readdir, readFile, writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = new URL("../bin/patchbay-tell", import.meta.url).pathname;
let home;
beforeEach(async () => { home = await mkdtemp(join(tmpdir(), "pb-tell-cli-")); });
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

test("tell sends the session and the whole message", async () => {
  const child = run(["t2", "Dates are UTC\nnow"]);
  const ask = await respond({ ok: true, text: 'Delivered to "API" (t2).' });
  assert.deepEqual(await child, { code: 0, stdout: 'Delivered to "API" (t2).\n', stderr: "" });
  assert.deepEqual([ask.kind, ask.terminal, ask.args], ["tell", "t1", { session: "t2", text: "Dates are UTC\nnow" }]);
});

test("the message comes from a file, or is taken back", async () => {
  await writeFile(join(home, "brief.md"), "From a file");
  for (const [args, sent] of [[["API", "--brief", join(home, "brief.md")], { session: "API", text: "From a file" }], [["API", "--cancel"], { session: "API", cancel: true }]]) {
    const child = run(args);
    assert.deepEqual((await respond({ ok: true, text: "ok" })).args, sent);
    await child;
  }
});

test("a refusal prints the reason and exits with one", async () => {
  const child = run(["t2", "x"]);
  await respond({ ok: false, error: "The owner leads it" });
  assert.deepEqual(await child, { code: 1, stdout: "", stderr: "patchbay-tell: The owner leads it\n" });
});

test("no session, no message, two messages or one that is too long ask nothing", async () => {
  for (const args of [[], ["t2"], ["t2", "  "], ["t2", "one", "two"], ["t2", "one", "--brief", "f"], ["t2", "--brief", "nofile"], ["t2", "x".repeat(20001)], ["--force", "x"]]) {
    const result = await run(args);
    assert.equal(result.code, 2, args.join(" ").slice(0, 40));
    assert.deepEqual(await readdir(join(home, "data")).catch(() => []), []);
  }
});
