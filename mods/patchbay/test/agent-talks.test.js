import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import { emptyQueue } from "../lib/start-queue.js";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { diskAtRest } from "./disk-at-rest.mjs";
import { pressVerdict } from "./press-verdict.mjs";
import { parseConfig } from "../lib/config.js";
import { boardCards } from "../lib/parked.js";
import { t } from "../lib/i18n.js";
import { CLEAN_HOLD_MS } from "../lib/clean-slate.js";
import { openAsks, answeredAsks, parseAsks, putAsk } from "../lib/owner-asks.js";
import { talksShare } from "../lib/talks.js";
const { SESSIONS_BOARD, SESSION_ACTS, TALKS, PENDING, FINISH_DONE, OWNER_ASKS } = await import("../roles/shared.js");
const { WAKE_KEEP_MS } = await import("../roles/answer-wake.js");
const { default: Patchbay } = await import("../main.js");

const CFG = parseConfig(JSON.stringify({ version: 1, language: "en", worlds: [
  { id: "fw", name: "Eastley", projects: [{ id: "backend", name: "backend", folder: "/w/backend" }] },
  { id: "sh", name: "Ashdown", projects: [] }] }), "/h");
const COORD = { id: "c1", name: "Coordinator", worldId: "fw", coordinates: "fw", address: "t3", lastAt: 10 };
const TALK = { id: "k1", name: "Export format", worldId: "fw", projectId: "backend", address: "t12", dir: "/w/backend", startedFrom: "c1", talk: true };
const MENU = { ...TALK, id: "k2", name: "Menu", address: "t13" };
const PLAIN = { ...TALK, id: "s9", name: "API", address: "t14", talk: false };
const SENT = { code: 0, stdout: "{}", stderr: "" }, BLOCKED = { code: 9, stdout: "", stderr: "blocked" };
const NEVER = () => new Promise(() => {});
const settled = () => diskAtRest(50);
const cx = { spawn(f) { Promise.resolve().then(() => f(cx)); }, sleep: NEVER, timer: { every() {} } };
let v, clock;

function board(sessions, { asleep = [], slates } = {}) {
  H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards: boardCards({ records: {} }, sessions, CFG, undefined, asleep), ...(slates ? { slates } : {}) };
  H.shared[TALKS] = { worlds: talksShare(H.shared[SESSIONS_BOARD].cards, {}, () => ({})) };
}
const sent = () => H.hcs.filter((args) => args[0] === "send").map((args) => [args[1], args[4]]);
const wakes = () => (H.shared[SESSION_ACTS] ?? []).filter((act) => act.kind === "wake").map((act) => act.id);
const acts = (kind) => (H.shared[SESSION_ACTS] ?? []).filter((act) => act.kind === kind).map((act) => act.id);
const ask = (args, terminal = "t12") => v.questionAnswer({ terminal, cwd: "/w", args: { action: "put", why: "Both work.", options: ["CSV", "JSON"], ...args } }, cx);
const verdict = async (args) => { pressVerdict(v, cx, args); await settled(); };
const answer = (id, text = "CSV") => verdict({ action: "answer", id, text });
const open = () => openAsks(v.ownerAsks, "fw");
const tick = async () => { v.reportsTick(cx); await settled(); };
const start = () => {
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: clock - 1000 });
  v.publishOwnerAsks = () => {};
  v.editOwnerAsks = async (edit) => { const r = edit(v.ownerAsks), next = r.worlds ? r : r.doc; if (!r.error && next) v.ownerAsks = next; return r; };
  v.initAgentAsks({ spawn() {}, timer: { every() {} } }); v.queue = emptyQueue(); v.queueStart -= 15000;
};

beforeEach((c) => {
  clock = 1_800_000_000_000;
  c.mock.timers.enable({ apis: ["Date"], now: clock });
  resetHost({ terminals: ["t3", "t12", "t13", "t14"].map((address) => ({ address, state: "live" })), hcResult: SENT });
  H.agents = ["t3", "t12", "t13", "t14"].map((address) => ({ address, status: "idle" }));
  board([COORD, TALK, MENU, PLAIN]);
  start();
  v.ownerAsks = parseAsks(null);
});
const pass = (c, ms) => c.mock.timers.setTime(clock += ms);

test("a topic's question is about itself, and its answer goes to the topic without a turn of the coordinator", async () => {
  assert.equal((await ask({ text: "CSV or JSON?", session: "t13" })).ok, true);
  assert.deepEqual(open().map((a) => [a.to, a.session.id]), [["session", "k1"]]);
  await answer("q1");
  assert.deepEqual(sent(), [["t12", "[Owner's answer to q1 / Export format] CSV or JSON?\nCSV"]]);
  assert.deepEqual(open(), []);
  assert.deepEqual(answeredAsks(v.ownerAsks, "fw", clock).map((a) => a.answer.text), ["CSV"]);
  await tick();
  assert.equal(sent().length, 1);
});

test("an ordinary session has no list, and a topic touches only its own questions", async () => {
  assert.equal((await ask({ text: "X?" }, "t14")).ok, false);
  await ask({ text: "CSV or JSON?" });
  const other = (args) => v.questionAnswer({ terminal: "t13", cwd: "/w", args }, cx);
  assert.match((await other({ action: "done", id: "q1" })).error, /not yours/);
  assert.match((await other({ action: "change", id: "q1", text: "Y?" })).error, /not yours/);
  assert.equal(open().length, 1);
  assert.equal((await v.questionAnswer({ terminal: "t12", cwd: "/w", args: { action: "done", id: "q1" } }, cx)).ok, true);
});

test("the coordinator's --direct sends the answer to that session; its own questions and old ones come back to it", async () => {
  await ask({ text: "Which port?", session: "t14", direct: true }, "t3");
  await ask({ text: "Publish?" }, "t3");
  v.ownerAsks = putAsk(v.ownerAsks, "fw", { text: "Old one?", session: { id: "s9", name: "API", address: "t14" } }, clock).doc;
  await answer("q1", "8080"); await answer("q2", "Yes"); await answer("q3", "No");
  assert.deepEqual(sent().map(([address]) => address), ["t14", "t3", "t3"]);
});

test("a question about the coordinator itself is the coordinator's own", async () => {
  await ask({ text: "Shorter turns?", session: "t3" }, "t3");
  assert.ok(open().every((a) => a.to === undefined));
});

test("three topics answered at once each get their own words, none of them the coordinator", async () => {
  await ask({ text: "A?" }); await ask({ text: "B?" }, "t13"); await ask({ text: "C?", session: "t14", direct: true }, "t3");
  await Promise.all([answer("q1", "a"), answer("q2", "b"), answer("q3", "c")]);
  await tick();
  assert.deepEqual(sent().map(([to, text]) => [to, text.split("\n")[1]]).sort(), [["t12", "a"], ["t13", "b"], ["t14", "c"]]);
});

test("the coordinator's clean slate holds its own answers and not a topic's", async () => {
  await ask({ text: "A?" }); await ask({ text: "Publish?" }, "t3");
  board([COORD, TALK], { slates: [{ worldId: "fw", id: "c1", address: "t3", at: clock, until: clock + CLEAN_HOLD_MS }] });
  await answer("q1"); await answer("q2", "Yes");
  assert.deepEqual(sent().map(([to]) => to), ["t12"]);
});

test("an answer waits for the topic's turn to end, however long", async (c) => {
  await ask({ text: "A?" });
  H.agents = [{ address: "t12", status: "working" }];
  await answer("q1");
  for (let i = 0; i < 20; i += 1) { pass(c, 10000); await tick(); }
  assert.deepEqual([sent(), open()[0].answer.failed], [[], undefined]);
  H.agents = [{ address: "t12", status: "done" }];
  await tick();
  assert.equal(sent().length, 1);
});

const asleepTalk = () => board([COORD], { asleep: [{ ...TALK, address: null, state: "idle", asleep: { at: 1 } }] });

test("an answer to a sleeping topic wakes it once and goes when the agent is ready", async (c) => {
  await ask({ text: "A?" });
  asleepTalk();
  await answer("q1");
  pass(c, 5000); await tick();
  assert.deepEqual([wakes(), sent()], [["k1"], []]);
  board([COORD, { ...TALK, address: "t20" }]);
  H.agents = [{ address: "t20", status: null }];
  pass(c, 1000); await tick();
  assert.deepEqual(sent(), []);
  H.agents = [{ address: "t20", status: "idle" }];
  pass(c, 5000); await tick();
  assert.deepEqual(sent().map(([to]) => to), ["t20"]);
  assert.deepEqual([open(), wakes()], [[], ["k1"]]);
});

test("a tab that is opening already is not opened a second time after a reload of the mod", async () => {
  await ask({ text: "A?" });
  asleepTalk();
  H.shared[PENDING] = [{ at: clock, parkedFrom: "k1" }];
  await answer("q1");
  assert.deepEqual(wakes(), []);
});

test("an answer to a session that did not open on the new version waits for it instead of running out", async (c) => {
  await ask({ text: "A?" });
  asleepTalk();
  H.shared[SESSIONS_BOARD].slates = [{ id: "k1", phase: "unopened", until: Number.MAX_SAFE_INTEGER }];
  await answer("q1");
  for (let passed = 0; passed <= WAKE_KEEP_MS; passed += 5000) { pass(c, 5000); await tick(); }
  assert.deepEqual([open()[0].answer.failed ?? null, wakes()], [null, []]);
});

test("a topic that does not wake keeps the question with the owner's words and the reason", async (c) => {
  await ask({ text: "A?" });
  asleepTalk();
  await answer("q1", "CSV, with a header");
  for (let passed = 0; passed <= WAKE_KEEP_MS; passed += 5000) { pass(c, 5000); await tick(); }
  const [left] = open();
  assert.deepEqual([left.answer.text, left.answer.failed], ["CSV, with a header", t("en", "asks.failed.wake")]);
  assert.deepEqual(sent(), []);
  const asked = wakes().length;
  await answer("q1", "CSV, with a header");
  assert.equal(wakes().length, asked + 1);
});

test("sleeping topics are woken one after another, not all in one moment", async (c) => {
  await ask({ text: "A?" }); await ask({ text: "B?" }, "t13");
  board([COORD], { asleep: [TALK, MENU].map((s) => ({ ...s, address: null, state: "idle", asleep: { at: 1 } })) });
  await answer("q1"); await answer("q2");
  assert.deepEqual(wakes(), ["k1"]);
  pass(c, 5000); await tick();
  assert.deepEqual(wakes(), ["k1", "k2"]);
});

test("a closed topic and one that asks in its own dialog leave the question with the reason", async (c) => {
  await ask({ text: "A?" }); await ask({ text: "B?" }, "t13");
  board([COORD, MENU]);
  H.hcResult = BLOCKED;
  await answer("q1"); await answer("q2");
  for (let i = 0; i < 8; i += 1) { pass(c, 5000); await tick(); }
  assert.deepEqual(open().map((a) => a.answer.failed), [t("en", "asks.failed.closed"), t("en", "asks.failed.itsDialog")]);
});

test("an answer given before a reload of the window still goes, once", async (c) => {
  await ask({ text: "A?" });
  H.agents = [{ address: "t12", status: "working" }];
  await answer("q1");
  const kept = v.ownerAsks;
  start();
  v.ownerAsks = kept;
  H.agents = [{ address: "t12", status: "idle" }];
  for (let i = 0; i < 14; i += 1) { pass(c, 5000); await tick(); }
  assert.equal(sent().length, 1);
});

test("the answer lifts the block of the session it reached, and of no other", async () => {
  await ask({ text: "A?" }); await ask({ text: "B?" }, "t13");
  board([COORD, { ...TALK, parked: { at: 5, reason: "Later" } }, MENU]);
  await answer("q1"); await answer("q2");
  assert.deepEqual(acts("unpark"), ["k1"]);
});

const wrote = (ownChatAt) => { H.shared[TALKS] = { worlds: { fw: [{ id: "k1", name: "Export format", address: "t12", talk: true, ownChatAt }] } }; };

test("the owner's words in the topic's own chat take its question off; earlier words do not", async () => {
  await ask({ text: "A?" }); await ask({ text: "B?" }, "t13");
  wrote(clock - 1); await tick();
  assert.equal(open().length, 2);
  wrote(clock + 1); await tick();
  assert.deepEqual(open().map((a) => a.session.id), ["k2"]);
});

test("words in the chat of a session that is no topic leave the coordinator's question where it is", async () => {
  await ask({ text: "Port?", session: "t14", direct: true }, "t3");
  H.shared[TALKS] = { worlds: { fw: [{ id: "s9", name: "API", address: "t14", ownChatAt: clock + 5 }] } };
  await tick();
  assert.equal(open().length, 1);
});

test("an answer already on its way is not lost when the owner also writes in the chat", async () => {
  await ask({ text: "A?" });
  H.agents = [{ address: "t12", status: "working" }];
  await answer("q1");
  wrote(clock + 1000); await tick();
  assert.equal(open().length, 1);
});

test("a topic the owner closed takes its questions with it", async (c) => {
  await ask({ text: "A?" }); await ask({ text: "B?" }, "t13");
  pass(c, 100);
  H.shared[FINISH_DONE] = { id: "k1", ids: ["k1"], at: clock };
  await tick();
  assert.deepEqual(open().map((a) => a.session.id), ["k2"]);
  pass(c, 100);
  await ask({ text: "Again?" }); await tick();
  assert.equal(open().length, 2);
});

test("patchbay-state tells the coordinator what was answered past it", async () => {
  await ask({ text: "CSV or JSON?" });
  assert.match(v.ownerAskLines("fw", clock).join("\n"), /straight to that session/);
  await answer("q1");
  assert.match(v.ownerAskLines("fw", clock).join("\n"), /straight to the session[^\n]*1\n- q1 "CSV or JSON\?"[^\n]*: "CSV"/);
});

const byCoordinator = (args) => ask({ direct: true, ...args }, "t3");
const PROGRAM = { key: "claude", name: "Claude" };
const BOX = "\n────────────────────\n❯ \n────────────────────\n  Haiku 5.5\n  ⏸ manual mode on";
const screens = (text) => { H.hcResult = (args) => (args[0] === "read" ? { code: 0, stdout: typeof text === "function" ? text(args) : text, stderr: "" } : SENT); };

test("an answer is never typed into an agent that is still starting, whoever opened it", async (c) => {
  await ask({ text: "A?" }); await ask({ text: "B?" });
  board([COORD, { ...TALK, program: PROGRAM }]);
  screens("Do you trust this folder?\n ❯ No, exit");
  await answer("q1"); await answer("q2");
  assert.deepEqual(sent(), [], "no message box on the screen yet, though the status says idle");
  for (let i = 0; i < 10; i += 1) { pass(c, 5000); await tick(); }
  assert.ok(open().every((a) => !a.answer.failed), "a slow start is not a refusal");
  screens(BOX);
  pass(c, 5000); await tick();
  assert.equal(sent().length, 1);
  assert.match(sent()[0][1], /A\?[^]*B\?/);
  assert.deepEqual(open(), []);
});

test("a second answer to the same sleeping topic goes with the first and wakes nobody twice", async (c) => {
  await ask({ text: "A?" }); await ask({ text: "B?" });
  asleepTalk();
  await answer("q1"); pass(c, 4000); await answer("q2"); pass(c, 4000); await tick();
  assert.deepEqual(wakes(), ["k1"]);
  board([COORD, { ...TALK, address: "t20" }]);
  H.agents = [{ address: "t20", status: null }];
  pass(c, 1000); await tick();
  assert.deepEqual(sent(), []);
  H.agents = [{ address: "t20", status: "idle" }];
  await tick();
  assert.equal(sent().length, 1);
});

test("--session keeps its old meaning: the answer comes to the coordinator; --direct sends it to the session, and the reply says which", async () => {
  const own = await ask({ text: "Merge?", session: "t14" }, "t3"), direct = await byCoordinator({ text: "Which port?", session: "t14" });
  assert.match(own.text, /comes to you/);
  assert.match(direct.text, /straight to "API" \(t14\), not to you/);
  assert.match((await byCoordinator({ text: "Which?" })).error, /--direct needs --session/);
  await answer("q1", "Yes"); await answer("q2", "8080");
  assert.deepEqual(sent().map(([address]) => address), ["t3", "t14"]);
});

test("a question changed to be about a session without --direct comes back to the coordinator", async () => {
  await byCoordinator({ text: "Which port?", session: "t14" });
  const r = await v.questionAnswer({ terminal: "t3", cwd: "/w", args: { action: "change", id: "q1", session: "t13" } }, cx);
  assert.match(r.text, /comes to you/);
  await answer("q1", "8080");
  assert.deepEqual(sent().map(([address]) => address), ["t3"]);
});

test("a block put after the answer holds the answer and stays; lifted, it lets the answer go", async (c) => {
  await ask({ text: "A?" });
  H.agents = [{ address: "t12", status: "working" }];
  await answer("q1");
  pass(c, 1000);
  board([COORD, { ...TALK, parked: { at: clock, reason: "Wait" } }]);
  H.agents = [{ address: "t12", status: "idle" }];
  for (let i = 0; i < 30; i += 1) { pass(c, 5000); await tick(); }
  const toTopic = () => sent().filter(([to]) => to === "t12");
  assert.deepEqual([toTopic(), acts("unpark"), open()[0].answer.failed], [[], [], undefined]);
  board([COORD, TALK]); await tick();
  assert.equal(toTopic().length, 1);
});

test("a block put after the answer does not let the sleeping session be woken", async (c) => {
  await ask({ text: "A?" });
  board([COORD, TALK]); H.agents = [{ address: "t12", status: "working" }];
  await answer("q1"); pass(c, 1000);
  board([COORD], { asleep: [{ ...TALK, address: null, state: "idle", asleep: { at: 1 } }] });
  H.shared[SESSIONS_BOARD].cards.find((card) => card.id === "k1").parked = { at: clock, reason: "Wait" };
  pass(c, 5000); await tick();
  assert.deepEqual(wakes(), []);
});

test("a block put while the answer was being typed stands, the one the owner answered through is lifted", async (c) => {
  await ask({ text: "A?" });
  board([COORD, { ...TALK, parked: { at: clock - 5, reason: "Later" } }]);
  const answeredAt = clock;
  H.hcResult = () => { pass(c, 100); return SENT; };
  await answer("q1");
  const { sessionActsMethods } = await import("../roles/session-acts.js");
  const parkedAfter = (at) => {
    const view = { ...sessionActsMethods, loaded: true, actsAt: 0, store: { records: { k1: { parkedAt: at } } }, publish() {}, async flush() {} };
    view.takeSessionActs({ notify() {}, spawn() {} });
    return view.store.records.k1.parkedAt;
  };
  assert.deepEqual([parkedAfter(answeredAt - 5), parkedAfter(answeredAt + 50)], [0, answeredAt + 50]);
});

test("--done does not throw away an answer that is on its way", async () => {
  await ask({ text: "A?" });
  H.agents = [{ address: "t12", status: "working" }];
  await answer("q1");
  const done = (terminal) => v.questionAnswer({ terminal, cwd: "/w", args: { action: "done", id: "q1" } }, cx);
  for (const terminal of ["t12", "t3"]) assert.match((await done(terminal)).error, /answered q1 already[^]*on its way/);
  assert.equal(open().length, 1);
});

test("no command gives the owner's word, not even the coordinator's: only the press in the window does", async () => {
  await ask({ text: "A?" }); await byCoordinator({ text: "Port?", session: "t14" });
  for (const terminal of ["t3", "t12", "t14", null]) {
    const forged = { kind: "verdict", terminal, cwd: "/h/.herdr/coordinators/fw", args: { action: "answer", id: "q1", text: "Yes" } };
    assert.deepEqual(await v.agentAnswer(forged, cx), { ok: false, error: 'Unknown ask "verdict".' });
  }
  await tick();
  assert.deepEqual([sent(), acts("unpark")], [[], []]);
  await answer("q1");
  assert.equal(sent().length, 1);
});

test("a topic neither changes nor takes off the coordinator's question about it", async () => {
  await ask({ text: "Keep this topic?", session: "t12" }, "t3"); await byCoordinator({ text: "CSV?", session: "t12" });
  for (const id of ["q1", "q2"]) {
    assert.match((await v.questionAnswer({ terminal: "t12", cwd: "/w", args: { action: "done", id } }, cx)).error, /not yours/);
  }
});

test("a new session with the same name never gets an answer meant for the one that is gone", async (c) => {
  await ask({ text: "A?" });
  board([COORD, { ...TALK, id: "k9" }]);
  await answer("q1");
  for (let i = 0; i < 8; i += 1) { pass(c, 5000); await tick(); }
  assert.deepEqual([sent(), open()[0].answer.failed], [[], t("en", "asks.failed.closed")]);
});

test("a session whose id changed when it was resumed is found by the link kept with it", async () => {
  await ask({ text: "A?" }); await ask({ text: "B?" });
  board([COORD, { ...TALK, id: "k9", address: "t13", formerIds: ["k0", "k1"] }]);
  await answer("q1");
  assert.deepEqual(sent().map(([to]) => to), ["t13"]);
  assert.deepEqual(open().map((a) => [a.session.id, a.session.address]), [["k9", "t13"]]);
});

test("ten answers to sleeping sessions: as many are up at once as may work, the rest wait and none is called closed", async (c) => {
  const many = Array.from({ length: 10 }, (_, i) => ({ ...TALK, id: `m${i}`, name: `M${i}`, address: `t${40 + i}`, startedBy: "fw" }));
  board([COORD, ...many]);
  for (const s of many) await byCoordinator({ text: `Q ${s.name}?`, session: s.id });
  const rest = (s) => ({ ...s, address: null, state: "idle", asleep: { at: 1 } });
  board([COORD], { asleep: many.map(rest) });
  for (let i = 1; i <= 10; i += 1) await answer(`q${i}`);
  for (let i = 0; i < 12; i += 1) { pass(c, 5000); await tick(); }
  assert.equal(new Set(wakes()).size, CFG.sessionStarts.limit);
  assert.ok(open().every((a) => !a.answer.failed));
  for (let i = 0; i < 40 && open().length; i += 1) {
    const up = many.filter((s) => wakes().includes(s.id));
    H.agents = [{ address: "t3", status: "idle" }, ...up.map((s) => ({ address: s.address, status: "idle" }))];
    board([COORD, ...up], { asleep: many.filter((s) => !up.includes(s)).map(rest) });
    pass(c, 5000); await tick();
  }
  assert.deepEqual([open().length, sent().length], [0, 10]);
});

test("with every place taken the answer says so on its card, and it keeps its turn for as long as it takes", async (c) => {
  await ask({ text: "A?" });
  v.config = { ...CFG, sessionStarts: { ...CFG.sessionStarts, limit: 1 } };
  delete v.publishOwnerAsks;
  const card = () => H.shared[OWNER_ASKS].worlds.fw[0].answer;
  const busy = (state) => board([COORD, { ...PLAIN, startedBy: "fw", state }], { asleep: [{ ...TALK, address: null, state: "idle", asleep: { at: 1 } }] });
  busy("working");
  await answer("q1"); await tick();
  assert.deepEqual([card().noRoom, wakes()], [true, []]);
  busy("idle"); pass(c, 5000); await tick();
  assert.deepEqual([card().noRoom, wakes()], [undefined, ["k1"]]);
  busy("working"); await answer("q1", "JSON");
  v.reportsWaiting = v.reportsWaiting.filter((entry) => entry.ask.text === "JSON"); await tick();
  for (let i = 0; i < 118; i += 1) { pass(c, 5000); await tick(); }
  assert.equal(card().failed, undefined);
  for (let i = 0; i < 4; i += 1) { pass(c, 5000); await tick(); }
  assert.deepEqual([card().failed, card().noRoom], [undefined, true]);
  assert.deepEqual(wakes(), ["k1"]);
});
