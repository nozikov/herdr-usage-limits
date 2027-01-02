import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readdir, readFile, writeFile, rename, unlink, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "patchbay-state");
const ASK_NAME = /^\d{13}-\d+-[0-9a-f]{8}$/;
const USAGE = `usage: patchbay-state [--project <id>] [--tasks]
  What is going on in the world of this session: live sessions with terminal addresses, closed ones, tasks and ideas by project.
  --project <id>  one project in full
  --tasks         every task of the world
`;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
let home, asks, answers;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "pb-state-cli-"));
  asks = join(home, "data", "patchbay", "agent-asks");
  answers = join(home, "data", "patchbay", "agent-answers");
});
afterEach(async () => { await rm(home, { recursive: true, force: true }); });

const run = (args, env = {}) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [cli, ...args], {
    cwd: home, env: { PATH: process.env.PATH, HERDR_APP_HOME: home, ...env },
  });
  let stdout = "", stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  child.on("error", reject);
  child.on("close", (code) => resolve({ code, stdout, stderr }));
});

const askFiles = async () => (await readdir(asks).catch(() => []))
  .filter((file) => file.endsWith(".json") && ASK_NAME.test(file.slice(0, -5)));

async function respond(answerOf) {
  const seen = [], deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    for (const file of await askFiles()) {
      const name = file.slice(0, -5);
      const ask = JSON.parse(await readFile(join(asks, file), "utf8"));
      await unlink(join(asks, file));
      seen.push({ name, ask });
      const target = join(answers, `${name}.json`);
      await writeFile(`${target}.tmp`, JSON.stringify(answerOf(ask)));
      await rename(`${target}.tmp`, target);
    }
    if (seen.length) return seen;
    await sleep(20);
  }
  return seen;
}

test("the answer is printed and both files are gone", async () => {
  const text = 'World "Eastley" (id fw). You are its coordinator.';
  const child = run([]);
  const seen = await respond(() => ({ ok: true, text }));
  const r = await child;
  assert.equal(seen.length, 1);
  assert.equal(r.code, 0);
  assert.equal(r.stdout, `${text}\n`);
  assert.equal(r.stderr, "");
  assert.deepEqual(await readdir(asks), []);
  assert.deepEqual(await readdir(answers), []);
});

test("an error answer goes to stderr with exit 1", async () => {
  const error = "This terminal is not a Patchbay session and its folder is in no project.";
  const child = run([]);
  const seen = await respond(() => ({ ok: false, error }));
  const r = await child;
  assert.equal(seen.length, 1);
  assert.equal(r.code, 1);
  assert.equal(r.stdout, "");
  assert.equal(r.stderr, `patchbay-state: ${error}\n`);
  assert.deepEqual(await readdir(asks), []);
  assert.deepEqual(await readdir(answers), []);
});

test("the ask names the terminal, folder and arguments", async () => {
  const child = run(["--project", "backend", "--tasks"], { HC_TERMINAL_ID: "t9", PATCHBAY_ASK_WAIT_MS: "4000" });
  const seen = await respond(() => ({ ok: true, text: "ok" }));
  const r = await child;
  assert.equal(r.code, 0);
  assert.equal(seen.length, 1);
  const { name, ask } = seen[0];
  assert.match(name, ASK_NAME);
  assert.equal(ask.kind, "state");
  assert.equal(ask.terminal, "t9");
  assert.equal(typeof ask.pid, "number");
  assert.equal(ask.cwd, await realpath(home));
  assert.deepEqual(ask.args, { project: "backend", tasks: true });
  assert.equal(ask.until - ask.at, 4000);
});

test("without Patchbay the command says so and leaves no ask behind", async () => {
  const started = Date.now();
  const r = await run([], { PATCHBAY_ASK_WAIT_MS: "600" });
  assert.ok(Date.now() - started < 3000);
  assert.equal(r.code, 1);
  assert.equal(r.stdout, "");
  assert.equal(r.stderr, "patchbay-state: Patchbay did not answer in 0.6 s; is the Herdr app with Patchbay running?\n");
  assert.deepEqual(await readdir(asks), []);
});

test("a request taken but not answered is called unclear, not undone", async () => {
  const child = run([], { PATCHBAY_ASK_WAIT_MS: "900" });
  const deadline = Date.now() + 5000;
  for (let files = []; !files.length && Date.now() < deadline; await sleep(20)) {
    files = await askFiles();
    for (const name of files) await unlink(join(asks, name));
  }
  assert.match((await child).stderr, /^patchbay-state: Patchbay took the request but did not answer in 0\.9 s: it may have been done or not\. Look first/);
});

test("an answer that does not parse yet is read again on the next poll", async () => {
  const child = run([], { PATCHBAY_ASK_WAIT_MS: "4000" });
  let name = null;
  const deadline = Date.now() + 5000;
  while (!name && Date.now() < deadline) {
    const files = await askFiles();
    if (files.length) {
      name = files[0].slice(0, -5);
      await unlink(join(asks, files[0]));
      await writeFile(join(answers, `${name}.json`), '{"ok": true, "tex');
    } else await sleep(20);
  }
  assert.ok(name);
  await sleep(150);
  const target = join(answers, `${name}.json`);
  await writeFile(`${target}.tmp`, JSON.stringify({ ok: true, text: "fresh" }));
  await rename(`${target}.tmp`, target);
  const r = await child;
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "fresh\n");
  assert.deepEqual(await readdir(answers), []);
});

test("help asks nothing", async () => {
  for (const flag of ["-h", "--help"]) {
    const r = await run([flag]);
    assert.equal(r.code, 0);
    assert.equal(r.stdout, USAGE);
    assert.equal(r.stderr, "");
  }
  assert.equal(await readdir(asks).catch(() => null), null);
});

test("a project flag without a value is a usage error", async () => {
  const r = await run(["--project"]);
  assert.equal(r.code, 2);
  assert.equal(r.stderr, USAGE);
  assert.equal(r.stdout, "");
  assert.equal(await readdir(asks).catch(() => null), null);
});

test("a flag in place of the project is a usage error, not a project name", async () => {
  const r = await run(["--project", "--tasks"]);
  assert.equal(r.code, 2);
  assert.equal(r.stderr, USAGE);
  assert.equal(await readdir(asks).catch(() => null), null);
});

test("a data folder that cannot be made gives one line, not a stack trace", async () => {
  const blocked = join(home, "file");
  await writeFile(blocked, "");
  const r = await run([], { HERDR_APP_HOME: blocked });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /^patchbay-state: [^\n]+\n$/);
  assert.equal(r.stdout, "");
});

test("an unknown argument is a usage error", async () => {
  const r = await run(["--bogus"]);
  assert.equal(r.code, 2);
  assert.equal(r.stderr, USAGE);
  assert.equal(r.stdout, "");
  assert.equal(await readdir(asks).catch(() => null), null);
});