import "./stubs/hooks.mjs";
import { registerHooks } from "node:module";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost } from "./stubs/ui.mjs";
import { fake, resetFake } from "./history-io-fake.mjs";
import { until } from "./until.mjs";
import { diskAtRest } from "./disk-at-rest.mjs";

const FAKE_IO = new URL("./history-io-fake.mjs", import.meta.url).href;
const FAKED_IO = new Set(["./io/history.js", "./io/history-search.js"]);
registerHooks({
  resolve(spec, ctx, next) {
    if (FAKED_IO.has(spec) && ctx.parentURL?.endsWith("/patchbay/io.js")) return { url: FAKE_IO, shortCircuit: true };
    return next(spec, ctx);
  },
});

const { default: Patchbay } = await import("../main.js");
const { HISTORY_TYPING_MS, TASKS_STATE } = await import("../roles/shared.js");
const { forgetFileLists } = await import("../io/find-files.js");
const { t } = await import("../lib/i18n.js");

const dir = mkdtempSync(join(tmpdir(), "pb-verdict-"));
after(() => rmSync(dir, { recursive: true }));
const NOW = Date.now();
const LANG = "en";
const CONFIG = { language: LANG, worlds: [{ id: "w1", name: "World", hue: 305, projects: [{ id: "p1", name: "patrons", type: "code-work", folder: "/w/patrons" }] }] };
const SCOPE = { projectId: "p1", name: "patrons", hue: 305, folders: [{ dir: "/w/patrons", label: "patrons" }] };
const STOPPED = "`herdr.exec`: git took longer than 30 s and was stopped";
const conv = (n, title = "talk") => ({ id: `0b6c2f5e-1a2b-4c3d-8e9f-${String(n).padStart(12, "0")}`, agent: "claude", path: `/h/${n}.jsonl`, at: NOW - n,
  cwd: "/w/patrons", branch: null, title: `${title} ${n}`, sidechain: false, first: { who: "you", at: NOW, text: "first" }, last: [] });
const page = (convs, over = {}) => ({ convs, hits: new Map(convs.map((c) => [c.path, { before: "", match: "x", after: "" }])), counts: new Map(),
  inFiles: new Set(convs.map((c) => c.path)), rest: [], ...over });
const WAITING = [{ path: "/h/later.jsonl" }];

let afters, views;
const mkcx = () => ({
  spawn: (f) => f(mkcx()), timer: { every() {}, after(ms, f) { afters.push([ms, f]); } }, notify() {}, stop_propagation() {}, bind_keys() {},
  focus_handle: () => ({ focus() {}, release() {} }),
});
const settle = () => diskAtRest(40);
async function pause() {
  const due = afters.filter(([ms]) => ms === HISTORY_TYPING_MS);
  afters = afters.filter(([ms]) => ms !== HISTORY_TYPING_MS);
  for (const [, f] of due) f(mkcx());
  await settle();
}
function held() {
  const asks = [];
  const ask = (...args) => new Promise((resolve, reject) => { asks.push({ args, resolve, reject }); });
  return { asks, ask };
}
async function answer(asks, n, value) {
  await until(() => asks[n], `the window asked ${n + 1} times`);
  asks[n].resolve(value);
  await settle();
}

beforeEach(() => {
  const data = join(dir, "data/patchbay");
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "config.json"), JSON.stringify(CONFIG));
  writeFileSync(join(data, "ideas.json"), JSON.stringify({ version: 1, ideas: [] }));
  resetHost({ appHome: dir, home: "/h", exec: () => ({ code: 0, stdout: "src/Shelf.java" }) });
  H.shared[TASKS_STATE] = { boot: NOW, at: NOW, busy: false, sources: {}, badge: 0 };
  resetFake();
  forgetFileLists();
  [afters, views] = [[], []];
});

const asksHistory = (tab) => tab === "all" || tab === "history";
const STARTED = {
  history: () => fake.calls.some(([name]) => name === "recent"),
  find: (v) => v.fd.filled.tasks && v.fd.filled.ideas && (!asksHistory(v.fd.tab) || v.fd.histRunning || v.fd.histShown != null),
};

async function open(role, over = {}) {
  H.props = { role, lang: LANG, dark: true, overlay: "ov", boot: NOW, rows: [], scope: SCOPE, ...over };
  const v = new Patchbay();
  views.push(v);
  v.init({}, mkcx());
  await until(() => STARTED[role](v), "the window read its files and asked for its first list");
  await settle();
  return v;
}
const WINDOWS = {
  history: { input: (v) => v.hw.input, nothing: (q) => t(LANG, "history.nothing", { q }), searching: t(LANG, "history.searching"), failed: t(LANG, "history.failed"), rows: (v) => v.hw.rows },
  find: { input: (v) => v.fd.input, nothing: () => t(LANG, "find.empty"), searching: t(LANG, "find.searching"), failed: t(LANG, "find.failed"), rows: (v) => v.findItems() },
};
async function type(role, v, text) {
  WINDOWS[role].input(v).set_value(text);
  WINDOWS[role].input(v).fire("change", mkcx());
  await settle();
}
function verdict(role, v) {
  const w = WINDOWS[role];
  reset();
  v.render();
  return ["nothing", "searching", "failed"].filter((k) => state.texts.includes(k === "nothing" ? w.nothing(w.input(v).value()) : w[k])).join("+");
}
const TAB = { history: {}, find: { tab: "history" } };

for (const role of ["history", "find"]) {
  test(`${role}: nothing is found only after the search ended empty; before the first answer, in the pause after typing and while it runs it is searching`, async () => {
    const { asks, ask } = held();
    [fake.recent, fake.search] = [ask, ask];
    const v = await open(role, TAB[role]);
    assert.equal(verdict(role, v), "searching", "the first list is on its way");
    await answer(asks, 0, page([]));
    await type(role, v, "shelf");
    assert.equal(verdict(role, v), "searching", "the pause after typing");
    await pause();
    assert.equal(verdict(role, v), "searching", "the search runs");
    await answer(asks, 1, page([]));
    assert.equal(verdict(role, v), "nothing");
  });

  test(`${role}: an old query's empty answer says nothing of the query typed over it`, async () => {
    const { asks, ask } = held();
    fake.search = ask;
    const v = await open(role, TAB[role]);
    await type(role, v, "alpha");
    await pause();
    await type(role, v, "beta");
    await answer(asks, 0, page([]));
    assert.equal(verdict(role, v), "searching", "the answer came in the pause");
    await pause();
    await answer(asks, 1, page([conv(1, "beta")]));
    assert.deepEqual([verdict(role, v), WINDOWS[role].rows(v).length], ["", 1]);
  });

  test(`${role}: what was found stays on the screen while a longer or a shorter query is searched`, async () => {
    const { asks, ask } = held();
    fake.search = ask;
    const v = await open(role, TAB[role]);
    await type(role, v, "alph");
    await pause();
    await answer(asks, 0, page([conv(1)]));
    for (const longer of ["alpha", "alp"]) {
      await type(role, v, longer);
      assert.equal(WINDOWS[role].rows(v).length, 1, longer);
    }
    await pause();
    await answer(asks, 1, page([]));
    assert.deepEqual([WINDOWS[role].rows(v).length, verdict(role, v)], [0, "nothing"]);
  });

  test(`${role}: a page of nothing but hidden conversations is no verdict while older ones wait; the next page is read by itself`, async () => {
    const { asks, ask } = held();
    [fake.search, fake.more] = [async () => page([], { rest: WAITING }), ask];
    const v = await open(role, TAB[role]);
    await type(role, v, "shelf");
    await pause();
    assert.deepEqual([asks.length, verdict(role, v)], [1, "searching"]);
    await answer(asks, 0, page([]));
    assert.equal(verdict(role, v), "nothing");
  });

  test(`${role}: a search that broke, whole, in one agent or on a later page, says so instead of nothing found; found rows are shown all the same`, async () => {
    const broken = async () => { throw new Error("stopped"); };
    const cases = [[broken, null], [async () => page([], { failed: true }), null], [async () => page([], { rest: WAITING }), broken]];
    for (const [search, more] of cases) {
      Object.assign(fake, { search, more });
      const v = await open(role, TAB[role]);
      await type(role, v, "shelf");
      await pause();
      assert.equal(verdict(role, v), "failed");
    }
    fake.search = async () => page([conv(1, "shelf")], { failed: true });
    const v = await open(role, TAB[role]);
    await type(role, v, "shelf");
    await pause();
    assert.deepEqual([verdict(role, v), WINDOWS[role].rows(v).length], ["", 1]);
  });
}

test("find, files: searching until git answers, then nothing found; a git that was stopped is a failure, no repository is not", async () => {
  const { asks, ask } = held();
  H.exec = ask;
  const v = await open("find", { tab: "files" });
  await type("find", v, "qqq");
  assert.equal(verdict("find", v), "searching");
  await answer(asks, 0, { code: 0, stdout: "src/Shelf.java" });
  assert.equal(verdict("find", v), "nothing");
  forgetFileLists();
  H.exec = async () => { throw new Error(STOPPED); };
  assert.equal(verdict("find", await open("find", { tab: "files" })), "failed");
  forgetFileLists();
  H.exec = async () => ({ code: 128, stdout: "", stderr: "not a git repository" });
  assert.equal(verdict("find", await open("find", { tab: "files" })), "nothing");
});

test("find: «All» waits for every kind it searches; a tab read at once has its verdict at once; no project keeps its own line", async () => {
  const { asks, ask } = held();
  fake.search = ask;
  const v = await open("find", { tab: "all" });
  await type("find", v, "qqq");
  await pause();
  assert.equal(verdict("find", v), "searching");
  v.findTab("settings", mkcx());
  assert.equal(verdict("find", v), "nothing");
  v.findTab("all", mkcx());
  await answer(asks, 0, page([]));
  assert.equal(verdict("find", v), "nothing");
  const bare = await open("find", { tab: "files", scope: null });
  reset();
  bare.render();
  assert.ok(state.texts.includes(t(LANG, "find.noProject")));
});

test("find: a history left waiting on another tab goes on reading when its tab is shown again", async () => {
  const { asks, ask } = held();
  [fake.search, fake.more] = [ask, async () => page([conv(1, "shelf")])];
  const v = await open("find", { tab: "history" });
  await type("find", v, "shelf");
  await pause();
  v.findTab("settings", mkcx());
  await answer(asks, 0, page([], { rest: WAITING }));
  v.findTab("history", mkcx());
  await settle();
  assert.deepEqual([v.findItems().length, verdict("find", v)], [1, ""]);
});
