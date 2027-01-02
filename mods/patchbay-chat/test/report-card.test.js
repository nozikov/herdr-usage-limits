import { test } from "node:test";
import assert from "node:assert/strict";
import { lettersIn, lettersOf, keyOfLetter } from "../letters.js";
import { cardOf, recordIn, worldOf, foldedLine } from "../report-card.js";
import { letterKey } from "../letter-key.js";
import { reportText } from "../../patchbay/lib/coordinator-report.js";
import { blockedText, unblockedText } from "../../patchbay/lib/block-news.js";
import { keptText, liftedAloneText, liftedAskedText } from "../../patchbay/lib/block-asks.js";
import { sentAgain } from "../../patchbay/lib/coordinator-texts.js";
import { cardRecord, letterKey as sentKey } from "../../patchbay/lib/report-card.js";
import { parseConfig } from "../../patchbay/lib/config.js";
import { worldsShare } from "../../patchbay/lib/tabs.js";

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", projects: [{ id: "backend", name: "Backend", folder: "/w/backend", worktreeRoots: ["/wt/backend"] }] },
  { id: "os", name: "Open", projects: [{ id: "tools", name: "Tools", folder: "/w/tools" }] }] }), "/h");
const WORLDS = worldsShare(CFG);
const API = { id: "s1", name: "756 API", worldId: "fw", projectId: "backend", address: "t12", dir: "/wt/backend/756-api", branch: "bugfix/756", task: "756" };
const only = (text) => { const [letter] = lettersIn(text); return letter; };
const saved = (kind, more) => recordIn(JSON.stringify(cardRecord(CFG, API, kind, more)));

test("a kept or lifted block brings its words with the card, in the owner's language", () => {
  const ru = (kind, more) => recordIn(JSON.stringify(cardRecord({ ...CFG, language: "ru" }, API, kind, more)));
  const kept = cardOf(only(keptText(API)), ru("kept"));
  assert.deepEqual([kept.word, kept.says.slice(0, 15)], ["Блок остаётся", "Ты оставил блок"]);
  assert.match(cardOf(only(liftedAskedText(API)), ru("unblocked", { asked: "lifted" })).says, /^Ты разрешил/);
  assert.equal("says" in saved("blocked", { reason: "Wait" }), false);
});

test("the chat finds a card by the same key Patchbay kept it under, a repeat too", () => {
  const text = reportText(API, "It works\nPR open", "Backend", "done");
  assert.equal(keyOfLetter(only(text)), sentKey(text));
  assert.equal(letterKey(text), sentKey(text));
  const again = only(sentAgain(text));
  assert.deepEqual([keyOfLetter(again), again.again, again.text], [sentKey(text), true, "Done: It works\nPR open"]);
  assert.equal(only(text).again, false);
  const block = blockedText(API, "Wait", "Backend");
  assert.equal(keyOfLetter(only(sentAgain(block))), sentKey(block));
});

test("a report with its card: who, the state it said, the owner's line and the details apart", () => {
  const card = cardOf(only(reportText(API, "It works\nPR open\n12 cases", "Backend", "done")), saved("done"));
  assert.deepEqual([card.name, card.state, card.line, card.more], ["756 API", "done", "It works", ["PR open", "12 cases"]]);
  assert.deepEqual([card.world, card.project, card.task, card.branch, card.worktree], [{ id: "fw", name: "Eastley" }, "Backend", "756", "bugfix/756", "756-api"]);
  assert.deepEqual(card.session, { id: "s1", address: "t12", name: "756 API" });
});

test("an old report says no more than it says: no state is made up, also when it begins with the word", () => {
  for (const words of ["Done. All green", "Done: all green"]) {
    const card = cardOf(only(reportText(API, words, "Backend")), null);
    assert.deepEqual([card.name, card.state, card.line, card.project], ["756 API", null, words, "Backend"]);
    assert.deepEqual([card.world, card.task, "worktree" in card, card.session.id], [null, null, false, null]);
  }
  assert.equal(cardOf(only(reportText(API, "Fine", null)), null).project, null);
});

test("a block shows the owner's reason in full, and calm words are left to say when there is none", () => {
  const reason = "Waiting for Victor's file. ".repeat(30).trim();
  const card = cardOf(only(blockedText(API, reason, "Backend")), saved("blocked", { reason }));
  assert.deepEqual([card.state, card.line, card.name], ["blocked", reason, "756 API"]);
  assert.equal(cardOf(only(blockedText(API, "", "Backend")), saved("blocked", { reason: "" })).line, null);
  assert.deepEqual([cardOf(only(unblockedText(API, "Backend")), saved("unblocked", { reason })).state, cardOf(only(unblockedText(API, "Backend")), saved("unblocked", { reason })).line], ["unblocked", null]);
});

test("a block in an old conversation is read from its own words", () => {
  const card = cardOf(only('[Patchbay] The owner blocked the session "749 Reading room rules" (t1s3, project Backend, task 749): Wait: a file (v2). Later. Leave it alone: do not type into it, continue its work or start it anew until the owner lifts the block. Only when the owner asks you to lift it: patchbay-unblock t1s3. Nothing to answer.'), null);
  assert.deepEqual([card.name, card.state, card.line, card.project, card.task, card.more], ["749 Reading room rules", "blocked", "Wait: a file (v2). Later", "Backend", "749", []]);
  assert.equal(cardOf(only(blockedText({ ...API, address: null, task: null }, "", null)), null).line, null);
  const asked = (text, record = null) => { const { state, asked: by, name } = cardOf(only(text), record); return [state, by, name]; };
  assert.deepEqual(asked(liftedAskedText(API)), ["unblocked", "lifted", API.name]);
  assert.deepEqual(asked(liftedAloneText(API)), ["unblocked", "alone", API.name]);
  assert.deepEqual(asked(keptText(API)), ["kept", undefined, API.name]);
  assert.deepEqual(asked(keptText(API), saved("kept")), ["kept", undefined, API.name]);
  assert.deepEqual(asked(liftedAskedText(API), saved("unblocked", { asked: "lifted" })), ["unblocked", "lifted", API.name]);
  const lifted = cardOf(only(unblockedText(API, "Backend", true)), null);
  assert.deepEqual([lifted.name, lifted.state, lifted.gone], ["756 API", "unblocked", true]);
});

test("a word from Patchbay it does not know stays readable as it is, with no session to open", () => {
  const card = cardOf(only("[Patchbay] Something new happened"), null);
  assert.deepEqual([card.name, card.state, card.line, card.session], ["Patchbay", null, "Something new happened", null]);
});

test("a card's file is not trusted: a broken one is no card, odd fields are left out", () => {
  for (const text of ["", "null", "[]", "{", '{"kind":"constructor"}', '{"kind":"done"}', '{"kind":"done","session":{"id":5}}']) assert.equal(recordIn(text), null, text);
  const record = recordIn('{"kind":"done","session":{"id":"s","name":"N","address":7},"world":"fw","project":{},"task":4,"worktree":"w"}');
  assert.deepEqual(record, { kind: "done", session: { id: "s", name: "N", address: null }, world: null, project: null, task: null, branch: null, reason: null, gone: false, worktree: "w" });
});

test("the world is the card's own; an old message's only when its project tells it", () => {
  const fw = WORLDS[0], own = { id: "fw", name: "Eastley" };
  assert.deepEqual(worldOf({ world: { id: "fw", name: "Old name" } }, WORLDS, null), { ...fw, name: "Old name" });
  assert.deepEqual(worldOf({ world: { id: "gone", name: "Gone" } }, WORLDS, own), { name: "Gone" });
  assert.deepEqual(worldOf({ world: null, project: "Backend" }, WORLDS, own), { ...fw, name: "Eastley" });
  assert.equal(worldOf({ world: null, project: "Tools" }, WORLDS, own), WORLDS[1]);
  assert.equal(worldOf({ world: null, project: "Elsewhere" }, WORLDS, own), null);
  const twice = [...WORLDS, { ...WORLDS[1], id: "x" }];
  assert.equal(worldOf({ world: null, project: "Tools" }, twice, own), null);
  assert.equal(worldOf({ world: null, project: "Tools" }, twice, { id: "x", name: "Twin" }).name, "Twin");
});

test("a folded line is short and plain; the owner's reason is never cut", () => {
  assert.equal(foldedLine({ state: "done", line: "Use `x` and **y**" }), "Use x and y");
  const long = "word ".repeat(100).trim();
  assert.ok(foldedLine({ state: "done", line: long }).length < 260);
  assert.match(foldedLine({ state: null, line: long }), /word…$/);
  assert.equal(foldedLine({ state: "blocked", line: long }), long);
});

test("an item's letters are read once, and again when its words change", () => {
  const item = { text: "[a / b] one" };
  assert.equal(lettersOf(item), lettersOf(item));
  const before = lettersOf(item);
  item.text = "[a / b] two";
  assert.notEqual(lettersOf(item), before);
});

test("a picture a report names is its words in the card, never a file the card would load", () => {
  const card = cardOf(only("[be / API] It works ![the list](/w/a.png)\n![before](/w/b.png)"), null);
  assert.doesNotMatch([card.line, ...card.more].join("\n"), /!\[/);
  assert.match(card.more[0], /before/);
});
