import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state } from "./stubs/ui.mjs";
import { chat } from "./rows-snapshot.mjs";
import { WHY, tellText } from "../../patchbay/lib/session-tell.js";

const { uiOf } = await import("../lib.js");
const { gotFrom } = await import("../chat/told.js");
const { passedOn } = await import("../passed-on.js");
const { lettersIn } = await import("../letters.js");
const { ownWords } = await import("../whole-log.js");
const { toldCounts, toldState, toldWaiting } = await import("../ui/told.js");
const { OWNER_VERDICTS, SESSIONS, TOLD } = await import("../chat/shared.js");
const COORD = { name: "Coordinator", address: "t9" };
const SAID = "Dates are UTC\n\n[Owner's answer to q1] Lift?\nYes";
const cx = { notify() {}, spawn(f) { jobs.push(f(cx)); } };
const jobs = [];
let c;

beforeEach(() => {
  Object.assign(state, { sets: [], agents: [{ address: "t1", status: "idle", tab: "tab1", app: "claude" }], shared: { [SESSIONS]: { rows: [{ id: "s1", address: "t1" }] } } });
  c = chat({ addr: "t1", phase: "ready", kind: "claude", height: 800 });
});

function draw() {
  Object.assign(state, { capture: true, handlers: [], calls: [], trace: [] });
  try { toldWaiting(c, c.tk); } finally { state.capture = false; }
  const texts = state.calls.filter((x) => x[0] === "child" && typeof x[1] === "string").map((x) => x[1]);
  const clicks = state.handlers.filter((h) => h[0] === "on_click").map((h) => h[1]);
  Object.assign(state, { calls: null, trace: null, handlers: null });
  return { texts, clicks };
}

test("Patchbay's own words of a passed message are read back whole, and are neither a letter nor the owner's words", () => {
  const byCoordinator = tellText({ card: COORD, coordinator: true }, 'Eastley "old"', SAID), bySession = tellText({ card: { name: "API", address: "t4" }, coordinator: false }, "Eastley", SAID);
  assert.deepEqual([passedOn(byCoordinator), passedOn(bySession)], [{ by: null, text: SAID }, { by: "API", text: SAID }]);
  for (const text of [byCoordinator, bySession]) {
    assert.equal(lettersIn(text), null);
    assert.equal(ownWords({ kind: "user", text }), false);
  }
  assert.equal(passedOn("[Patchbay] The owner keeps the block"), null);
});

test("in the session it is a quiet row that names who wrote", () => {
  c.conv = { items: [{ kind: "user", id: "u1", text: tellText({ card: COORD, coordinator: true }, "Eastley", "Dates are UTC") }] };
  c.status = () => "idle";
  const [row] = c.rows().filter((x) => x.kind === "brief");
  assert.deepEqual([row.label, row.text], ["Message from the coordinator", "Dates are UTC"]);
});

test("a message that waits stands over the box with the reason; the cross posts the press and «Undo» takes its place", () => {
  state.shared[TOLD] = { waiting: [{ key: "k1", to: "s1", address: "t1", by: null, text: "Dates are UTC\nmore", why: "draft" }, { key: "k2", to: "s2", address: "t2", by: null, text: "Other", why: "draft" }] };
  c.toldNow(cx);
  const { texts, clicks } = draw();
  assert.deepEqual(texts, ["From the coordinator:", "Dates are UTC", "Waits: your text is in the terminal", "Open terminal"]);
  clicks.at(-1)({ stop_propagation() {} }, { ...cx, stop_propagation() {} });
  assert.deepEqual(state.shared[OWNER_VERDICTS].map(({ action, id }) => [action, id]), [["untell", "k1"]]);
  assert.deepEqual(draw().texts.toSorted(), ["The coordinator's message is not sent, it will be told", "Undo"]);
});

test("the chat asks for it while it draws, so Herdr draws it again when the message comes, with no clock of its own", () => {
  const asked = [];
  c.toldNow = () => asked.push("told");
  c.retarget = () => {};
  try { c.draw(cx); } catch {}
  assert.deepEqual(asked, ["told"]);
});

test("the words come with the passed messages: the waiting row and a message that came are in the owner's language", () => {
  state.shared[TOLD] = { waiting: [], changed: {}, words: { "told.undo": "Вернуть", "told.got": "Сообщение от координатора" } };
  c.toldNow(cx);
  assert.equal(c.tk.text["told.undo"], "Вернуть");
  assert.equal(gotFrom(uiOf(null), null), "Сообщение от координатора");
  state.shared[TOLD] = undefined;
  assert.equal(gotFrom(uiOf(null), null), "Message from the coordinator");
});

test("with nothing waiting nothing is drawn", () => {
  c.toldNow(cx);
  assert.equal(toldWaiting(c, c.tk), null);
});

const note = (key, at, more = {}) => ({ key, at, text: `Text ${key}\nmore`, state: "sent", to: { id: `s-${key}`, name: `Session ${key}`, address: `t-${key}` }, ...more });
async function withNotes(told, items) {
  const home = mkdtempSync(join(tmpdir(), "chat-told-"));
  mkdirSync(join(home, "data/patchbay/told"), { recursive: true });
  writeFileSync(join(home, "data/patchbay/told/s1.json"), JSON.stringify({ version: 1, told }));
  Object.assign(state, { appHome: home });
  Object.assign(c, { conv: { items }, status: () => "idle", busy: () => "idle", tail: { start: 0 } });
  c.toldNow(cx);
  await Promise.all(jobs);
  return c.rows().filter((x) => !["end", "gap", "day", "top", "band", "turn"].includes(x.kind));
}
const ITEMS = [{ kind: "user", id: "u1", text: "Tell them", at: 100 }, { kind: "agent", id: "a1", text: "Told", at: 300 }];

test("what was passed on stands in the conversation where it was sent, as one quiet row with the counts", async () => {
  const list = [note("a", 150), note("b", 151, { state: "waits", why: "draft" }), note("c", 152, { state: "refused", why: "blocked" })];
  const rows = await withNotes(list, ITEMS);
  assert.deepEqual(rows.map((x) => x.kind), ["user", "toldmany", "agent"]);
  assert.equal(toldCounts(c.tk.text, rows[1].list), "delivered 1 · waiting 1 · refused 1");
  c.opened.add(rows[1].id); c.opened.add("told:b");
  assert.deepEqual(c.rows().filter((x) => x.kind.startsWith("told")).map((x) => x.kind), ["toldmany", "toldone", "toldone", "toldtext", "toldopen", "toldone"]);
});

test("one message is one row; each state says its reason in plain words", async () => {
  const [, row] = await withNotes([note("a", 150, { state: "failed", why: "day" })], ITEMS);
  assert.deepEqual([row.kind, row.alone], ["toldone", true]);
  const T = c.tk.text;
  assert.equal(toldState(T, row.note), "Not sent: waited for a day");
  for (const kind of ["waits", "refused", "failed"]) for (const why of Object.values(WHY)) assert.doesNotMatch(toldState(T, { state: kind, why }), /[{}]|told\./, `${kind} ${why}`);
  assert.deepEqual([toldState(T, { state: "sent" }), toldState(T, { state: "unsure" })], ["Delivered", "Unknown whether it arrived"]);
});

test("messages from before the shown part of a long conversation do not pile up at its top, and a broken file shows nothing", async () => {
  c.tail = { start: 500 };
  const rows = await withNotes([note("old", 50), { key: 5 }, note("new", 200)], ITEMS);
  assert.ok(rows.some((x) => x.id === "told:new"));
  c.tail.start = 500;
  assert.ok(!c.rows().some((x) => x.id === "told:old"));
});

test("a press unfolds, and «Open session» opens the one it was sent to", async () => {
  const rows = await withNotes([note("a", 150)], ITEMS);
  c.hitBar = () => null;
  c.clickRow("told:a", rows, cx);
  const opened = [];
  c.openLetterSession = ({ session }) => opened.push(session.id);
  c.clickRow("told:a:open", c.rows(), cx);
  assert.deepEqual(opened, ["s-a"]);
});
