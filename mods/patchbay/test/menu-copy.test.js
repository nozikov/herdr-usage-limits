import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { menuItems, moveRows } from "../lib/menu.js";
import { parseConfig } from "../lib/config.js";

const { default: Patchbay } = await import("../main.js");

const NOW = Date.UTC(2026, 10, 15, 12);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
const ACT = "patchbay.menu.act", MENU_TICKET = "patchbay.menu.ticket";
const ROWS = [{ kind: "world", key: "w", name: "W" }, { kind: "project", id: "a", name: "A", checked: true },
  { kind: "project", id: "b", name: "B", checked: false }];
const ITEMS = menuItems([["rename"], ["move"]]);

beforeEach(() => resetHost());

function menuCopyAsHerdrStartsIt(view, extra = {}) {
  H.shared[MENU_TICKET] = "t1";
  H.props = { ticket: "t1", role: "menu", view, kind: "session", id: "s1", rows: ROWS, items: ITEMS, lang: "en", dark: true, overlay: "ovM", ...extra };
  const cx = { stopped: 0, notified: 0, stop_propagation() { this.stopped++; }, notify() { this.notified++; },
    focus_handle: () => ({ focus() {} }), timer: { after() {} } };
  const v = new Patchbay();
  v.init({}, cx);
  const key = (k) => v.menuKeys({ key: k }, cx);
  return { v, cx, key };
}

test("menu view: Down and Up step the items; Enter chooses: MENU_ACT is posted before the close, since the close ends this copy", () => {
  const { v, cx, key } = menuCopyAsHerdrStartsIt("menu");
  assert.deepEqual(ITEMS, ["rename", "-", "move"], "a line between the groups");
  assert.equal(v.mn.at, -1);
  key("down");
  assert.equal(v.mn.at, 0);
  key("down");
  assert.equal(v.mn.at, 2, "the line between the groups is skipped");
  key("up");
  assert.equal(v.mn.at, 0);
  assert.equal(cx.stopped, 3);
  assert.equal(cx.notified, 3);
  let actAtClose = null;
  const closed = [];
  closed.push = (id) => { actAtClose = H.shared[ACT]; return Array.prototype.push.call(closed, id); };
  H.closed = closed;
  key("enter");
  assert.deepEqual(H.shared[ACT], { name: "rename", kind: "session", id: "s1", at: NOW });
  assert.deepEqual(actAtClose, H.shared[ACT], "the act is already there when the close happens");
  assert.deepEqual([...closed], ["ovM"]);
});

test("a terminal's menu names its session in the act", () => {
  const { key } = menuCopyAsHerdrStartsIt("menu", { kind: "child", id: "t9", sessionId: "S", items: ["closeChild"] });
  key("down");
  key("enter");
  assert.deepEqual(H.shared[ACT], { name: "closeChild", kind: "child", id: "t9", sessionId: "S", at: NOW });
});

test("menu view: Enter or Right on move opens the list in the menu's place first and closes itself last, since the close ends this copy", () => {
  for (const k of ["enter", "right"]) {
    resetHost();
    const { v, key } = menuCopyAsHerdrStartsIt("menu", { lit: "move" });
    assert.equal(v.mn.at, 2);
    key(k);
    assert.equal(H.opened.length, 1, k);
    assert.equal(H.opened[0].props.view, "move");
    assert.equal(H.opened[0].props.id, "s1");
    assert.deepEqual(H.opened[0].props.rows, ROWS);
    assert.deepEqual(H.closed, ["ovM"]);
    assert.deepEqual(H.events.filter(([, name]) => name !== MENU_TICKET), [["open", "menu"], ["close", "ovM"]]);
    assert.equal(H.shared[ACT], undefined);
  }
});

test("move view: Down and Up skip world rows and wrap", () => {
  const { v, key } = menuCopyAsHerdrStartsIt("move");
  assert.equal(v.mn.at, 1, "the session's own project is lit first");
  key("down");
  assert.equal(v.mn.at, 2);
  key("down");
  assert.equal(v.mn.at, 1, "wrapped past the world row");
  key("up");
  assert.equal(v.mn.at, 2, "wrapped the other way");
  key("up");
  assert.equal(v.mn.at, 1);
});

test("move view: Back, lit by the pointer, counts as before the first row, so Down lights the first project and Up wraps to the last past the world head moveRows always puts first", () => {
  const rows = moveRows(parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "w", name: "W", hue: 1,
    projects: [{ id: "a", name: "A", folder: "/a" }, { id: "b", name: "B", folder: "/b" }] }] }), "/h"), "a");
  assert.equal(rows[0].kind, "world");
  for (const [k, at] of [["down", 1], ["up", 2]]) {
    const { v, cx, key } = menuCopyAsHerdrStartsIt("move", { rows });
    v.mn.at = "back";
    key(k);
    assert.equal(v.mn.at, at, k);
    assert.equal(cx.stopped, 1, k);
    assert.equal(cx.notified, 1, k);
  }
});

test("move view: Left or Enter on back opens the menu again with move lit, then closes the list: the key is stopped but nothing is redrawn, as this copy is gone", () => {
  for (const [k, at] of [["left", 1], ["enter", "back"]]) {
    resetHost();
    const { v, cx, key } = menuCopyAsHerdrStartsIt("move", { origin: { x: 5, y: 6 } });
    v.mn.at = at;
    key(k);
    assert.equal(H.opened.length, 1, k);
    assert.equal(H.opened[0].props.view, "menu");
    assert.equal(H.opened[0].props.lit, "move");
    assert.deepEqual(H.opened[0].at, { x: 5, y: 6 });
    assert.deepEqual(H.closed, ["ovM"]);
    assert.deepEqual(H.events.filter(([, name]) => name !== MENU_TICKET), [["open", "menu"], ["close", "ovM"]]);
    assert.equal(cx.stopped, 1);
    assert.equal(cx.notified, 0);
  }
});

test("move view: Enter on the checked project only closes; on another one it chooses move with its projectId", () => {
  const { key } = menuCopyAsHerdrStartsIt("move");
  key("enter");
  assert.deepEqual(H.closed, ["ovM"]);
  assert.equal(H.shared[ACT], undefined);
  key("down");
  key("enter");
  assert.deepEqual(H.shared[ACT], { name: "move", kind: "session", id: "s1", projectId: "b", at: NOW });
  assert.deepEqual(H.closed, ["ovM", "ovM"]);
});

test("Escape closes; an unknown key neither stops nor notifies", () => {
  for (const view of ["menu", "move"]) {
    resetHost();
    const { cx, key } = menuCopyAsHerdrStartsIt(view);
    key("x");
    assert.equal(cx.stopped + cx.notified, 0, `${view}: unknown key`);
    assert.deepEqual(H.closed, []);
    key("escape");
    assert.deepEqual(H.closed, ["ovM"]);
  }
  resetHost();
  const { cx, key } = menuCopyAsHerdrStartsIt("menu");
  key("enter");
  assert.equal(cx.stopped + cx.notified, 0, "nothing lit yet: nothing to choose");
  assert.deepEqual(H.closed, []);
  assert.equal(H.shared[ACT], undefined);
});

test("menu view: Copy session ID puts the id on the clipboard and closes, by pointer or Enter; it posts no act", () => {
  for (const how of ["pick", "enter"]) {
    const { v, cx, key } = menuCopyAsHerdrStartsIt("menu", { items: menuItems([["rename", "copyId"]]), copyId: "ses_live" });
    const copied = [];
    cx.write_to_clipboard = (text) => copied.push(text);
    H.closed = [];
    if (how === "pick") v.menuChoose("copyId", {}, cx);
    else { key("down"); key("down"); key("enter"); }
    assert.deepEqual(copied, ["ses_live"], how);
    assert.equal(H.shared?.[ACT], undefined, how);
  }
});

test("menu view: a stand-in id passed as copyId is dropped, so nothing false reaches the clipboard", () => {
  const { v } = menuCopyAsHerdrStartsIt("menu", { copyId: "t-t8z-93840" });
  assert.equal(v.mn.copyId, null);
});

