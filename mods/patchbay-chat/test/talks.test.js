import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { chat } from "./rows-snapshot.mjs";
import { quietTalks, talkLook } from "../talks.js";

const { asksStrip } = await import("../ui/asks.js");
const { talksStrip } = await import("../ui/talks.js");
const { OWNER_ASKS, SESSIONS, TALKS, MENU_ACT, PREFS } = await import("../chat/shared.js");
const talk = (id, over = {}) => ({ id, name: `Topic ${id}`, address: `t-${id}`, state: "working", words: "Reading the rules", since: Date.now() - 65000, talk: true, ownChatAt: 0, turnAt: 10, ...over });
const ask = (id, t, over = {}) => ({ id, text: `Question ${id}?`, why: `Why ${id}`, options: ["Yes", "No"], to: "session", session: { id: t.id, name: t.name, address: t.address }, at: Date.now() - 60000, ...over });
const cx = { notify() {}, stop_propagation() {}, spawn() {}, timer: { after: (_ms, f) => f(cx) } };
let c;

const publish = (talks, asks = []) => { state.shared[TALKS] = { worlds: { fw: talks } }; state.shared[OWNER_ASKS] = { worlds: asks.length ? { fw: asks } : {} }; };
function drawn(make) {
  Object.assign(state, { capture: true, handlers: [], calls: [], trace: [] });
  let el;
  try { el = make(); } finally { state.capture = false; }
  const take = (name) => state.calls.filter((x) => x[0] === name).map((x) => x[1]);
  const out = { none: !el, ids: take("id"), texts: take("child").concat(take("children").flat()).filter((x) => typeof x === "string"), clicks: state.handlers.filter((h) => h[0] === "on_click").map((h) => h[1]) };
  Object.assign(state, { calls: null, trace: null, handlers: null });
  return out;
}
const strip = () => drawn(() => talksStrip(c, c.tk));
const list = () => drawn(() => asksStrip(c, c.tk, cx));

beforeEach(() => {
  Object.assign(state, { agents: [], shared: { [SESSIONS]: { rows: [{ id: "c1", name: "Lead", address: "t1", coordinates: "fw" }, { id: "k1", address: "t-k1" }] } } });
  c = chat({ addr: "t1", phase: "ready", kind: "claude", height: 800, box: { focus() {} } });
  c.status = () => "working";
  c.busy = () => c.status();
  c.initAsks();
});

test("no topics, or a chat that leads no world: no strip", () => {
  assert.ok(strip().none);
  publish([talk("k1")]);
  c.addr = "t-k1";
  assert.ok(strip().none);
});

test("a topic stands in one place only: with a question in the list, without one in the strip", () => {
  const [a, b] = [talk("k1"), talk("k2")];
  publish([a, b], [ask("q1", a)]);
  assert.deepEqual(strip().ids.filter((id) => id.startsWith("pb-talk-k")), ["pb-talk-k2"]);
  assert.ok(list().ids.includes("pb-ask-q1"));
});

test("a decided topic leaves the strip and comes back when it is given more to do; an ordinary asked session is never there", () => {
  const seen = (t) => quietTalks([t], []).length;
  assert.deepEqual([seen(talk("k", { doneAt: 20 })), seen(talk("k", { doneAt: 20, turnAt: 30 })), seen(talk("k", { talk: undefined }))], [0, 1, 0]);
});

test("each state of a topic says what is going on in it", () => {
  const T = c.tk.text, words = (over) => talkLook(T, talk("k", over)).words;
  assert.equal(words({}), "Reading the rules");
  assert.equal(words({ answered: true }), "Answer received · Reading the rules");
  assert.deepEqual([{ asleep: true, state: "idle" }, { state: "waiting" }, { state: "done", star: true }, { state: "idle", parked: true }, { state: "done" }].map(words),
    ["talks.asleep", "talks.itsDialog", "talks.star", "talks.parked", "talks.said"].map((key) => T[key]));
});

test("the strip folds to one line, the fold is remembered and the list learns of the new height", () => {
  publish([talk("k1")]);
  const open = c.talksSig();
  c.foldTalks(true);
  assert.equal(state.shared[PREFS].talksFolded, true);
  assert.notEqual(c.talksSig(), open);
  assert.ok(!strip().ids.includes("pb-talk-k1"));
  assert.ok(strip().texts.includes("1 running"));
});

test("the card warns before the answer that it wakes the session or lifts its block", () => {
  const [a, b] = [talk("k1", { asleep: true, state: "idle" }), talk("k2", { parked: true, state: "idle" })];
  publish([a, b], [ask("q1", a), ask("q2", b)]);
  const { texts, ids } = list();
  assert.ok(texts.some((x) => x.includes(c.tk.text["talks.wakes"])) && texts.some((x) => x.includes(c.tk.text["talks.unblocks"])));
  assert.ok(ids.includes("pb-ask-reply-q2") && !ids.includes("pb-ask-reply-q1"));
});

test("the warning of an opened card is never cut in a narrow chat", () => {
  const b = talk("k2", { parked: true, state: "idle" });
  publish([b], [ask("q2", b)]);
  Object.assign(state, { calls: [] });
  asksStrip(c, c.tk, cx);
  const at = state.calls.findIndex((x) => x[0] === "child" && typeof x[1] === "string" && x[1].includes(c.tk.text["talks.unblocks"]));
  assert.ok(at > 0);
  assert.notEqual(state.calls.slice(0, at).findLast((x) => ["truncate", "w_full"].includes(x[0]))[0], "truncate");
  state.calls = null;
});

test("an answer on its way waits for the topic's turn, not the coordinator's, and says when the session is waking", () => {
  const a = talk("k1", { state: "done" }), answer = { text: "Yes", at: 5 };
  publish([a], [ask("q1", a, { answer })]);
  assert.ok(list().texts.includes("Sending… Yes"));
  publish([{ ...a, state: "working" }], [ask("q1", a, { answer })]);
  assert.ok(list().texts.includes("After this turn: Yes"));
  publish([{ ...a, asleep: true }], [ask("q1", a, { answer })]);
  assert.ok(list().texts.some((x) => x.startsWith("Goes once the session is awake")));
});

test("in the topic's own chat only its question stands over the box, without a door to itself", () => {
  const [a, b] = [talk("k1"), talk("k2")];
  publish([a, b], [ask("q1", a), ask("q2", b)]);
  c.addr = "t-k1";
  const { ids } = list();
  assert.ok(ids.includes("pb-ask-q1") && !ids.includes("pb-ask-q2") && !ids.includes("pb-ask-open-q1"));
});

test("the way back leads from a topic to its coordinator; other chats have none", () => {
  publish([talk("k1")]);
  assert.ok(!drawn(() => c.header(c.tk)).ids.includes("pb-chat-back"));
  c.addr = "t-k1";
  const { ids, clicks } = drawn(() => c.header(c.tk));
  assert.ok(ids.includes("pb-chat-back"));
  clicks[0]({}, cx);
  assert.deepEqual([state.shared[MENU_ACT].name, state.shared[MENU_ACT].id], ["openAsked", "c1"]);
});

test("an answer held by a block put after it says so and can be sent all the same; one put before is lifted by it", () => {
  const T = c.tk.text, at = Date.now();
  const shown = (parked) => { const b = talk("k2", { parked, state: "idle" }); publish([b], [ask("q1", b, { answer: { text: "Yes", at } })]); c.askChosen.set("fw", "q1"); return list().texts; };
  assert.ok(shown(at + 5).includes(T["talks.held"]) && shown(at + 5).includes(T.sendNow));
  assert.ok(!shown(at - 5).includes(T["talks.held"]));
});

test("an answer that waits because its session is blocked says so in Patchbay's words and can be sent by a press", () => {
  const b = talk("k2", { parked: 5, state: "idle" }), held = "Waits: the session is blocked";
  publish([b], [ask("q1", b, { answer: { text: "Yes", at: Date.now(), held } })]);
  c.askChosen.set("fw", "q1");
  const { texts } = list();
  assert.ok(texts.includes(held) && texts.includes(c.tk.text.sendNow));
});

test("a question belongs to a session by its id alone: another one with the same name and address is not it", () => {
  const b = talk("k2");
  publish([{ ...b, id: "k9" }], [ask("q1", b)]);
  assert.deepEqual(strip().ids.filter((id) => id.startsWith("pb-talk-k")), ["pb-talk-k9"]);
});

test("while a woken topic still has a temporary id, its question stays its own and it stands in one place", () => {
  const a = talk("k1", { state: "done" });
  publish([{ ...a, id: "t-t2-9", formerIds: ["k1"] }], [ask("q1", a)]);
  assert.deepEqual(c.quietTalks(), []);
});

test("an answer that waits for a free place says so", () => {
  const a = talk("k1", { state: "idle", asleep: true });
  publish([a], [ask("q1", a, { answer: { text: "Yes", at: 5, noRoom: true } })]);
  assert.ok(list().texts.some((x) => x.startsWith(c.tk.text["talks.noRoom"].split("{")[0])));
});

test("rows of the strip keep their height in a list that scrolls, and are not squeezed to fit it", () => {
  publish(Array.from({ length: 9 }, (_, i) => talk(`k${i}`)));
  state.calls = [];
  talksStrip(c, c.tk);
  const calls = state.calls;
  state.calls = null;
  const rowsBeforeTheirButton = calls.flatMap(([name, id], i) => (name === "id" && String(id).startsWith("pb-talk-open-") ? [calls[i - 1][0]] : []));
  assert.deepEqual(rowsBeforeTheirButton, Array(9).fill("flex_none"));
});
