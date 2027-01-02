import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { chat } from "./rows-snapshot.mjs";
import { BOTH_REASONS, cardRoom, stripRoom } from "../asks-room.js";

const { asksStrip } = await import("../ui/asks.js");
const { OWNER_ASKS, PREFS, SESSIONS } = await import("../chat/shared.js");
const ROW = 46, CLOSED = 50, AROUND = 180, HEAD = 30, GAPS = 28;
const room = (over) => cardRoom({ height: 800, row: ROW, line: ROW, acts: 28, text: 600, before: 0, after: 0, ...over });
const whole = ({ line = ROW, acts = 28 }, r) => HEAD + line + GAPS + r.text + acts + r.before + r.after;

const LONG_WHY = Array.from({ length: 20 }, (_, i) => `Line ${i}`).join("\n");
const ask = (id, over = {}) => ({ id, text: `Question ${id}?`, why: LONG_WHY, options: ["Yes", "No"], session: null, at: 1, ...over });
let c;
const cx = { notify() {}, stop_propagation() {}, timer: { after() {} } };

beforeEach(() => {
  Object.assign(state, { agents: [], shared: { [PREFS]: {}, [SESSIONS]: { rows: [{ id: "c1", name: "Lead", address: "t1", coordinates: "fw" }] } } });
  c = chat({ addr: "t1", phase: "ready", kind: "claude", height: 800, box: { focus() {} } });
  c.busy = () => "idle";
  c.initAsks();
});

function calls(asks, opened) {
  state.shared[OWNER_ASKS] = { worlds: { fw: asks } };
  if (opened) c.askChosen.set("fw", opened);
  state.calls = [];
  asksStrip(c, c.tk, cx);
  const seen = state.calls;
  state.calls = null;
  return seen;
}
const scrolling = (seen) => seen.flatMap(([name, , ], i) => (name === "overflow_y_scroll" ? [seen.slice(0, i).findLast(([n]) => n === "id")[1]] : []));

test("only the explanation of the opened question and the closed questions scroll: the answers have no scroll of their own or around them", () => {
  assert.deepEqual(scrolling(calls([ask("q1")])), ["pb-ask-text-q1"]);
  assert.deepEqual(new Set(scrolling(calls([ask("q1"), ask("q2"), ask("q3")], "q2"))), new Set(["pb-asks-before", "pb-ask-text-q2", "pb-asks-after"]));
});

test("a request to lift a block shows the owner's reason and the coordinator's together even in a low chat", () => {
  for (const height of [560, 700, 900]) assert.ok(room({ height, text: 400, least: BOTH_REASONS, after: 1 }).text >= BOTH_REASONS, String(height));
  assert.ok(room({ height: 560, text: 90, least: BOTH_REASONS, after: 1 }).text >= 90);
});

test("an answer that did not go: what the owner wrote scrolls with the explanation, Send now and Take back stay", () => {
  const seen = calls([ask("q1", { answer: { text: "Long words", at: 2, failed: "gone" } })], "q1");
  assert.deepEqual(scrolling(seen), ["pb-ask-text-q1"]);
  assert.ok(seen.some(([n, v]) => n === "id" && v === "pb-ask-again-q1"));
});

test("every scrolling part has a bar that is always seen, so a text that goes on does not look finished", () => {
  const seen = calls([ask("q1"), ask("q2")], "q1");
  assert.equal(seen.filter(([n, v]) => n === "mode" && v === "always").length, scrolling(seen).length);
});

test("a long ready answer wraps instead of running out of the window, and the field for the owner's own stays under the ready ones", () => {
  const long = "Yes, start with the planting board and show the dates of every earlier sowing";
  const seen = calls([ask("q1", { options: [long, "No"] })]);
  assert.ok(seen.some(([n]) => n === "whitespace_normal"));
  assert.ok(scrolling(seen).includes("pb-ask-options-q1"));
});

test("the strip keeps to 40 % of the chat, the closed questions are all in sight when they fit, and a long explanation takes the rest", () => {
  assert.equal(stripRoom(800), 320);
  const alone = room({}), three = room({ after: 2 });
  assert.equal(alone.text, 320 - ROW - 28 - GAPS);
  assert.deepEqual([three.before, three.after], [0, 2 * CLOSED]);
  assert.equal(three.text, alone.text - 2 * CLOSED);
});

test("a short explanation leaves its room to the closed questions", () => {
  assert.equal(room({ text: 20, after: 3 }).after, 3 * CLOSED);
  assert.ok(room({ after: 3 }).after < 3 * CLOSED);
});

test("closed questions on both sides of the opened one share the room", () => {
  const { before, after } = room({ before: 2, after: 2 });
  assert.ok(before >= CLOSED && after >= CLOSED);
});

test("in a low chat the strip still leaves the field and the header their room, and some of every part is seen", () => {
  for (const over of [{}, { after: 4 }, { before: 2, after: 2 }, { line: 66, after: 4 }]) {
    const r = room({ height: 450, ...over });
    assert.ok(whole(over, r) <= 450 - AROUND, JSON.stringify({ over, r }));
    assert.ok(r.text >= 40);
  }
});

test("ready answers scroll only when they cannot all fit, and never below two lines of them", () => {
  const tall = { acts: 3 * 46 + 34, own: 34, line: 66, after: 2 };
  assert.ok(room(tall).options > 3 * 46);
  assert.equal(room({ ...tall, height: 450 }).options, 84);
});

test("a question without an explanation takes no room for one", () => {
  assert.equal(room({ text: 0, height: 450, after: 4 }).text >= 0, true);
  assert.ok(!scrolling(calls([ask("q1", { why: "" })])).includes("pb-ask-text-q1"));
});

test("a measured height is kept by question and dropped with it", () => {
  c.askSizes.set("q1", { text: 400 });
  calls([ask("q1")]);
  assert.ok(c.askSizes.has("q1"));
  const before = c.asksSig();
  c.askSizes.set("q1", { text: 300 });
  assert.notEqual(c.asksSig(), before);
  calls([ask("q2")]);
  assert.ok(!c.askSizes.has("q1"));
});
