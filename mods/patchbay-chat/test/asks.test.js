import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { chat } from "./rows-snapshot.mjs";

const { askState } = await import("../asks.js");
const { UNSENT_WORDS } = await import("../en-words-unsent.js");
const { asksStrip } = await import("../ui/asks.js");
const { OWNER_ASKS, OWNER_VERDICTS, PREFS, SESSIONS, MENU_ACT, TALKS } = await import("../chat/shared.js");
const MIN = 60000;
const VIDEO = { id: "s1", name: "484 Year video", address: "t9" };
const ask = (id, over = {}) => ({ id, text: `Question ${id}?`, why: `Why ${id}`, options: ["Yes", "No"], session: VIDEO, at: Date.now() - 40 * MIN, ...over });
let c, cx, waits;

function publish(asks, world = "fw") { state.shared[OWNER_ASKS] = { worlds: asks.length ? { [world]: asks } : {} }; }

function draw() {
  Object.assign(state, { capture: true, handlers: [], calls: [], trace: [] });
  try { asksStrip(c, c.tk, cx); } finally { state.capture = false; }
  const texts = state.calls.filter((x) => x[0] === "child" && typeof x[1] === "string").map((x) => x[1]);
  const ids = state.calls.filter((x) => x[0] === "id").map((x) => x[1]);
  const clicks = state.handlers.filter((h) => h[0] === "on_click").map((h) => h[1]);
  Object.assign(state, { calls: null, trace: null, handlers: null });
  return { texts, ids, clicks };
}
const draw0 = () => assert.equal(asksStrip(c, c.tk, cx), null);
const verdicts = () => state.shared[OWNER_VERDICTS] ?? [];

beforeEach(() => {
  waits = [];
  Object.assign(state, { sets: [], agents: [{ address: "t1", status: "idle", tab: "tab1", app: "claude" }],
    shared: { [SESSIONS]: { rows: [{ address: "t1", coordinates: "fw" }, { address: "t2" }] } } });
  c = chat({ addr: "t1", phase: "ready", kind: "claude", height: 800, box: { focus() { c.focusBack = true; } } });
  c.status = () => "idle";
  c.busy = () => c.status();
  c.initAsks();
  cx = { notify() {}, stop_propagation() {}, sleep: async () => {}, spawn: (f) => { waits.push(f(cx)); }, timer: { after: (_ms, f) => f(cx) } };
});

test("no questions, another world's questions, or a chat that is no coordinator's: no strip at all", () => {
  assert.equal(asksStrip(c, c.tk, cx), null);
  publish([ask("q1")], "sh");
  assert.equal(asksStrip(c, c.tk, cx), null);
  publish([ask("q1")]);
  c.addr = "t2";
  assert.equal(asksStrip(c, c.tk, cx), null);
  c.addr = "t1"; c.side = true;
  assert.equal(asksStrip(c, c.tk, cx), null);
});

test("open, it lists the questions in their order with the session and the age; the first is opened with its explanation and ready answers", () => {
  publish([ask("q1"), ask("q2", { session: null, at: Date.now() - 3 * 60 * MIN })]);
  const { texts, ids } = draw();
  assert.ok(texts.includes("Waits for you · 2") && texts.includes("484 Year video · 40 min") && texts.includes("3 h"));
  assert.ok(texts.indexOf("Question q1?") < texts.indexOf("Question q2?"));
  assert.ok(texts.includes("Why q1") && !texts.includes("Why q2"));
  assert.ok(ids.includes("pb-ask-q1-1") && ids.includes("pb-ask-open-q1") && !ids.includes("pb-ask-open-q2"));
});

test("folded, it is one line that names the oldest; a question that came since is named instead, and unfolding makes it known", () => {
  state.shared[PREFS] = { asksFolded: true };
  publish([ask("q1")]);
  assert.ok(draw().texts.includes("the oldest 40 min"));
  publish([ask("q1"), ask("q2", { at: Date.now(), session: { ...VIDEO, name: "418 Atlases" } })]);
  const { texts, ids } = draw();
  assert.ok(texts.includes("new: 418 Atlases") && !ids.includes("pb-asks-list"));
  c.foldAsks(false);
  draw();
  c.foldAsks(true);
  assert.ok(draw().texts.includes("the oldest 40 min"));
});

test("folding is remembered beside the chat's other settings", () => {
  state.shared[PREFS] = { codeWrap: false };
  c.foldAsks(true);
  assert.deepEqual(state.shared[PREFS], { codeWrap: false, asksFolded: true });
});

test("an answer goes to Patchbay through Herdr's memory, not a file a terminal could write, the next question opens and the keys return to the message box", async () => {
  publish([ask("q1"), ask("q2")]);
  c.answerOwner("q1", " Yes ", cx);
  await Promise.all(waits);
  const [v] = verdicts();
  assert.deepEqual([v.world, v.action, v.id, v.text], ["fw", "answer", "q1", "Yes"]);
  assert.ok(v.key && v.at <= Date.now());
  const { texts } = draw();
  assert.ok(texts.includes("Sending… Yes") && texts.includes("Why q2"));
  assert.equal(c.focusBack, true);
});

test("a second press before Patchbay took the first does not send twice; an empty answer sends nothing", async () => {
  publish([ask("q1")]);
  c.answerOwner("q1", "  ", cx);
  c.answerOwner("q1", "Yes", cx);
  c.answerOwner("q1", "No", cx);
  await Promise.all(waits);
  assert.deepEqual(verdicts().map((v) => v.text), ["Yes"]);
});

test("the question stays until its answer is delivered, and says why it did not go", () => {
  const with_ = (answer) => { publish([ask("q1", { answer: { text: "Yes", at: 5, ...answer } })]); c.askChosen.set("fw", "q1"); return draw(); };
  assert.ok(with_().texts.includes("Sending… Yes"));
  c.status = () => "working";
  assert.ok(with_().texts.includes("After this turn: Yes"));
  const { texts, ids } = with_({ failed: "the coordinator is waiting for an answer in its dialog" });
  assert.ok(texts.includes("Not sent: the coordinator is waiting for an answer in its dialog"));
  assert.ok(texts.includes("Your answer: Yes"));
  assert.ok(ids.includes("pb-ask-again-q1") && ids.includes("pb-ask-back-q1"));
});

test("an answer taken back leaves the question free to be answered at once", async () => {
  publish([ask("q1", { answer: { text: "Yes", at: 5 } })]);
  c.tellVerdict("back", "q1", "", cx);
  publish([ask("q1")]);
  assert.ok(!draw().texts.some((x) => x.startsWith("Sending")));
  c.answerOwner("q1", "No", cx);
  await Promise.all(waits);
  assert.deepEqual(verdicts().map((v) => v.action), ["back", "answer"]);
});

test("an answer Patchbay never took is said to be lost, and can be given again", () => {
  publish([ask("q1")]);
  c.askPosted.set("fw/q1", { at: Date.now() - 9000, text: "Yes", action: "answer" });
  assert.ok(draw().texts.includes("Not sent — try again"));
});

test("the draft of an own answer lives through redraws, another question and a look at another session, and goes with its question", () => {
  publish([ask("q1"), ask("q2")]);
  draw();
  c.askInputs.get("fw/q1").set_value("half a tho");
  c.chooseAsk("q2", "q1");
  draw();
  c.addr = "t2"; draw(); c.addr = "t1";
  c.chooseAsk("q1", "q2");
  draw();
  assert.equal(c.askInputs.get("fw/q1").value(), "half a tho");
  publish([ask("q2")]);
  draw();
  assert.deepEqual([...c.askInputs.keys()], ["fw/q2"]);
});

test("Enter in the own answer sends it", async () => {
  publish([ask("q1")]);
  draw();
  c.askInputs.get("fw/q1").set_value("Tomorrow");
  c.askInputs.get("fw/q1").submit({}, cx);
  await Promise.all(waits);
  assert.equal(verdicts()[0].text, "Tomorrow");
});

test("a press on the opened question closes it, and nothing opens by itself after that", () => {
  publish([ask("q1")]);
  c.chooseAsk("q1", "q1");
  assert.ok(!draw().texts.includes("Why q1"));
});

test("whatever changes the strip's height is known to the list, so a chat at its end stays there", () => {
  const seen = new Set([c.asksSig()]);
  const note = () => { const n = seen.size; seen.add(c.asksSig()); return seen.size > n; };
  publish([ask("q1")]);
  assert.ok(note());
  publish([ask("q1"), ask("q2")]);
  assert.ok(note());
  c.chooseAsk("q2", "q1");
  assert.ok(note());
  publish([ask("q1"), ask("q2", { answer: { text: "Yes", at: 1 } })]);
  assert.ok(note());
  c.foldAsks(true);
  assert.ok(note());
});

test("«Open session» asks the sidebar with everything it can be found by", () => {
  c.openAskedSession(ask("q1"));
  const { at, ...act } = state.shared[MENU_ACT];
  assert.ok(at > 0);
  assert.deepEqual(act, { name: "openAsked", kind: "session", id: "s1", address: "t9", sessionName: "484 Year video" });
});

test("a long list scrolls inside itself and leaves the conversation its room", () => {
  publish(Array.from({ length: 30 }, (_, i) => ask(`q${i + 1}`)));
  state.calls = [];
  asksStrip(c, c.tk, cx);
  const max = state.calls.find((x) => x[0] === "max_h")[1];
  assert.ok(state.calls.some((x) => x[0] === "overflow_y_scroll"));
  state.calls = null;
  assert.ok(max <= 320);
});

test("after the last answer a question that comes later opens by itself, as the first one did", async () => {
  publish([ask("q1")]);
  c.answerOwner("q1", "Yes", cx);
  await Promise.all(waits);
  publish([]);
  draw0();
  publish([ask("q2")]);
  assert.ok(draw().texts.includes("Why q2"));
});

test("until the field is made, after the first draw, its place already shows the hint", () => {
  publish([ask("q1")]);
  cx.timer.after = () => {};
  assert.equal(c.askInputs.size, 0);
  assert.ok(draw().texts.includes("Your own answer, Enter"));
});

test("an opened question is as tall as its words, with «Open session» level with the first line; a folded one keeps the row's height", () => {
  publish([ask("q1", { text: "A long question ".repeat(12) }), ask("q2")]);
  Object.assign(state, { calls: [] });
  asksStrip(c, c.tk, cx);
  const rows = state.calls.slice(state.calls.findIndex((x) => x[0] === "id" && x[1] === "pb-ask-q1"));
  const second = rows.findIndex((x) => x[0] === "id" && x[1] === "pb-ask-q2");
  state.calls = null;
  const has = (list, name, value) => list.some((x) => x[0] === name && (value === undefined || x[1] === value));
  const opened = rows.slice(0, second), folded = rows.slice(second);
  assert.ok(has(opened, "min_h", c.tk.size.row2) && has(opened, "items_start") && !has(opened, "h", c.tk.size.row2));
  assert.ok(has(folded, "h", c.tk.size.row2) && has(folded, "items_center") && !has(folded, "min_h", c.tk.size.row2));
});

test("the topic's own chat gives the owner's word about its world's question", async () => {
  const session = { id: "k1", name: "Export", address: "t2" };
  state.shared[TALKS] = { worlds: { fw: [{ ...session, state: "done", talk: true }] } };
  publish([ask("q1", { to: "session", session })]);
  c.addr = "t2";
  c.answerOwner("q1", "Yes", cx);
  await Promise.all(waits);
  assert.deepEqual(verdicts().map((v) => [v.world, v.id]), [["fw", "q1"]]);
});

test("an answer held by the owner's own text in the terminal says what it waits for and what it says", () => {
  const held = { id: "q1", text: "Merge?", options: [], answer: { text: "Yes", at: 1, draft: true } };
  assert.equal(askState(UNSENT_WORDS, held, null, { busy: false }).words, "Waits: your text is in the terminal · Yes");
});

const LIFT = { text: "Lift the block on “Event posters”?", why: "The poster came", options: [], lift: { parkedAt: Date.now() - 2 * 24 * 60 * MIN, reason: "No poster yet", project: "backend" } };

test("a request to lift a block shows both reasons and two buttons, and no field for an own answer", () => {
  publish([ask("q1", LIFT), ask("q2")]);
  const { texts, ids } = draw();
  for (const words of ["You blocked it because", "No poster yet", "The coordinator asks to lift it because", "The poster came", "backend · blocked 2 d ago · asks for 40 min", "Lift the block", "Keep it"]) assert.ok(texts.includes(words), words);
  assert.ok(ids.includes("pb-ask-lift-q1") && ids.includes("pb-ask-keep-q1") && !ids.includes("pb-ask-drop-q1"));
  assert.equal(c.askInputs.size, 0);
});

test("the button goes once, the request says it is on its way, and the next question opens", () => {
  publish([ask("q1", LIFT), ask("q2")]);
  const [one] = state.shared[OWNER_ASKS].worlds.fw;
  c.settleLift("lift", one, cx); c.settleLift("keep", one, cx);
  assert.deepEqual(verdicts().map((v) => [v.action, v.id]), [["lift", "q1"]]);
  const { texts } = draw();
  assert.ok(texts.includes("Sending… Lift the block") && texts.includes("Why q2"));
});
