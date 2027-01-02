import { test } from "node:test";
import assert from "node:assert/strict";
import { uiOf, hostUi, worded, FALLBACK } from "../lib.js";
import { pickAgent, chatShown, chatSelected } from "../showing.js";
import { debugOf, subsCount } from "../phrases.js";
import { dayLabel, dayOf } from "../days.js";
import { tokens } from "../../patchbay/lib/tokens.js";
import { tabsUi } from "../../patchbay/lib/tabs.js";
import { ON_NEED_WORDS } from "../en-words-on-need.js";
import { wordsOnNeed } from "../../patchbay/lib/words-on-need.js";
import en from "../../patchbay/lib/locales/en.js";
import ru from "../../patchbay/lib/locales/ru.js";

const A = (address, tab) => ({ address, tab });

test("follows the focused terminal when it is an agent", () => {
  const list = [A("t1", "tb1"), A("t2", "tb1")];
  assert.equal(pickAgent({ tab: "tb1", terminal: "t2" }, list), "t2");
});

test("the focused terminal with an agent in front that agents() does not list (just started, or its status lost a moment) stays the one shown, never its tab's other agent", () => {
  const list = [A("t1", "tb1")];
  assert.equal(pickAgent({ tab: "tb1", terminal: "t2" }, list, null, (a) => a === "t2"), "t2");
  assert.equal(pickAgent({ tab: "tb1", terminal: "t2" }, list, null, () => false), "t1");
  assert.equal(pickAgent({ tab: "tb1", terminal: "t2" }, list, new Set(["t2"]), () => true), "t1");
});

test("else the first agent of the focused tab (a shell or a mod pane has focus); an agent block's agent counts as focused", () => {
  const list = [A("t9", "tb0"), A("t1", "tb1"), A("t2", "tb1")];
  assert.equal(pickAgent({ tab: "tb1", terminal: "t5" }, list), "t1");
  assert.equal(pickAgent({ tab: "tb1", terminal: null, pane: "p1" }, list), "t1");
  assert.equal(pickAgent({ tab: "tb1", terminal: null, agent: "t2" }, list), "t2");
});

test("a tab whose agent is not up yet is not given the agent block's agent of another tab; one that has no tab (a sub-agent) is still followed", () => {
  assert.equal(pickAgent({ tab: "tb2", terminal: "t5", agent: "t1" }, [A("t1", "tb1")]), null);
  assert.equal(pickAgent({ tab: "tb2", terminal: "t5", agent: "t1" }, [A("t1", null)]), "t1");
});

test("no agent in the tab, or nothing focused: none", () => {
  assert.equal(pickAgent({ tab: "tb3", terminal: "t5" }, [A("t1", "tb1")]), null);
  assert.equal(pickAgent(null, [A("t1", "tb1")]), null);
  assert.equal(pickAgent({ tab: "tb1" }, null), null);
});

test("ui: Patchbay's published look over a pinned dark fallback", () => {
  const own = uiOf(null);
  assert.deepEqual(own.color, tokens(true).color);
  assert.deepEqual(own.size, tokens(true).size);
  assert.equal(own.text.none, "No agent in this tab");
  const pub = uiOf({ dark: false, lang: "ru", color: { fg: "#000000" }, text: { chat: { none: "Нет" } } });
  assert.equal(pub.color.fg, "#000000");
  assert.equal(pub.color.panel, FALLBACK.color.panel);
  assert.equal(pub.text.none, "Нет");
  assert.equal(pub.text.top, FALLBACK.text.top);
  assert.equal(pub.lang, "ru");
});

test("the fallback words are Patchbay's English chat.* words, and Russian has them all", () => {
  const keys = Object.keys(en).filter((k) => k.startsWith("chat."));
  assert.ok(keys.length > 10);
  assert.deepEqual(FALLBACK.text, Object.fromEntries(keys.map((k) => [k.slice(5), en[k]])));
  for (const k of keys) assert.ok(Object.hasOwn(ru, k), `ru lacks ${k}`);
});

test("the words of a lift request and of passed messages do not travel with every window; the chat's own stand in for them", () => {
  const onNeed = Object.keys(en).filter((k) => k.startsWith("onNeed."));
  assert.deepEqual(ON_NEED_WORDS, Object.fromEntries(onNeed.map((k) => [k.slice("onNeed.".length), en[k]])));
  for (const k of onNeed) assert.ok(Object.hasOwn(ru, k) && !Object.hasOwn(tabsUi(tokens(true), true, "ru").text.chat, k.slice("onNeed.".length)), k);
  assert.equal(uiOf(null).text["told.undo"], en["onNeed.told.undo"]);
  assert.equal(worded(uiOf(null), undefined, wordsOnNeed("ru", "told"), wordsOnNeed("ru", "asks")).text["told.undo"], ru["onNeed.told.undo"]);
});

test("the sidebar publishes the chat words with the bar's", () => {
  const ui = tabsUi(tokens(true), true, "ru");
  assert.equal(ui.text.chat.none, ru["chat.none"]);
  assert.equal(Object.keys(ui.text.chat).length, Object.keys(FALLBACK.text).length);
  assert.equal(uiOf(ui).text.none, ru["chat.none"]);
});

test("days: Today, Yesterday, a weekday this week, else a date; in the published words", () => {
  const text = uiOf(null).text;
  const tuesday10Nov2026 = new Date(2026, 10, 10, 15, 0);
  assert.equal(dayLabel(new Date(2026, 10, 10, 9).getTime(), tuesday10Nov2026, text), "Today");
  assert.equal(dayLabel(new Date(2026, 10, 9, 23).getTime(), tuesday10Nov2026, text), "Yesterday");
  assert.equal(dayLabel(new Date(2026, 10, 6, 12).getTime(), tuesday10Nov2026, text), "Friday");
  assert.equal(dayLabel(new Date(2026, 9, 21, 12).getTime(), tuesday10Nov2026, text), "Wed 21 Oct");
  assert.equal(dayLabel(new Date(2025, 9, 21, 12).getTime(), tuesday10Nov2026, text), "Tue 21 Oct 2025");
  const r = uiOf({ text: { chat: Object.fromEntries(Object.keys(FALLBACK.text).map((k) => [k, ru[`chat.${k}`]])) } }).text;
  assert.equal(dayLabel(new Date(2026, 10, 9, 23).getTime(), tuesday10Nov2026, r), "Вчера");
  assert.equal(dayLabel(new Date(2026, 10, 6, 12).getTime(), tuesday10Nov2026, r), "Пятница");
  assert.equal(dayOf(new Date(2026, 10, 10, 9).getTime()), dayOf(new Date(2026, 10, 10, 22).getTime()));
});

test("debug: { addr, path, focused, asked } and its JSON, to publish only on change; no per-message count, so a new message does not re-render every mod; shown, the list's last range drawn and the last row error's words when given", () => {
  const d = debugOf("t7", "/x/s.jsonl", true, 2);
  assert.deepEqual(d.value, { addr: "t7", path: "/x/s.jsonl", focused: true, asked: 2, shown: false, pane: false, drew: false, renderError: null });
  assert.equal(d.json, JSON.stringify(d.value));
  assert.deepEqual(debugOf(null, null).value, { addr: null, path: null, focused: false, asked: 0, shown: false, pane: false, drew: false, renderError: null });
  assert.deepEqual(debugOf("t7", null, false, 0, { shown: true, pane: true, drew: true, renderError: "x" }).value,
    { addr: "t7", path: null, focused: false, asked: 0, shown: true, pane: true, drew: true, renderError: "x" });
});

test("the switch's words: Patchbay's English view.* words, published ones win", () => {
  const keys = Object.keys(en).filter((k) => k.startsWith("view."));
  assert.deepEqual(FALLBACK.view, Object.fromEntries(keys.map((k) => [k.slice(5), en[k]])));
  assert.equal(uiOf(null).view.chat, "Chat");
  assert.equal(uiOf(tabsUi(tokens(true), true, "ru")).view.terminal, ru["view.terminal"]);
});

const WORK_VIEW_ON_CHAT = { id: "root", children: [{ id: "work-body", children: [{ id: "work-view", type: "stack", active: "chat",
  children: [{ id: "main" }, { id: "chat" }] }] }] };

test("shown: the work-view stack's active child is chat; with no layout known yet (a copy starting) not shown, so a hidden copy never takes the keyboard", () => {
  assert.equal(chatShown(WORK_VIEW_ON_CHAT), true);
  assert.equal(chatShown({ id: "work-view", children: [{ id: "main" }, { id: "chat" }] }), false, "no active: the first child");
  assert.equal(chatShown({ id: "root", children: [] }), true, "no such stack: the chat is shown some other way");
  assert.equal(chatShown(null), false, "no layout known yet: not taken for shown");
});

test("shown: a chat opened as a pane of a tab (pane.split with props { pane: true }) is shown while its tab is the focused one, whatever the stack shows; its tab is its own pane's (props.pane an id), else the tab holding a chat pane", () => {
  const stack = { id: "work-view", children: [{ id: "main" }, { id: "chat" }], active: "main" };
  const panes = [{ pane: "p1", tab: "tb1", terminal: "t1" }, { pane: "p2", tab: "tb1", terminal: null, mod: "patchbay-chat" }];
  assert.equal(chatShown(stack, { tab: "tb1", panes }), true);
  assert.equal(chatShown(stack, { tab: "tb9", panes }), false);
  assert.equal(chatShown(null, { tab: "tb1", panes }), true);
  assert.equal(chatShown(stack, { tab: "tb1", panes, own: "p2" }), true);
  assert.equal(chatShown(stack, { tab: "tb1", panes: [...panes, { pane: "p3", tab: "tb2", mod: "patchbay-chat" }], own: "p3" }), false);
  assert.equal(chatShown(stack, { tab: null, panes }), false);
});

test("selected: taking the keyboard needs the stack itself saying chat, never on a layout without it", () => {
  assert.equal(chatSelected(WORK_VIEW_ON_CHAT), true);
  assert.equal(chatSelected({ id: "root", children: [] }), false);
  assert.equal(chatSelected({ id: "work-view", children: [{ id: "main" }, { id: "chat" }] }), false);
  assert.equal(chatSelected(null), false);
});

test("turn footer: time and output tokens in the published words, numbers formatted per language; no tokens, the time alone", async () => {
  const { turnLine } = await import("../phrases.js");
  const T = uiOf(null).text;
  assert.equal(turnLine(134000, 38200, T, "en"), "2m 14s · 38.2k tokens");
  assert.equal(turnLine(9000, 1, T, "en"), "9s · 1 token");
  assert.equal(turnLine(59999, 850, T, "en"), "59s · 850 tokens");
  assert.equal(turnLine(3 * 3600000 + 4 * 60000, 1250000, T, "en"), "3h 4m · 1.3M tokens");
  assert.equal(turnLine(60000, 12000, T, "en"), "1m 0s · 12k tokens");
  assert.equal(turnLine(60000, 238400, T, "en"), "1m 0s · 238k tokens");
  assert.equal(turnLine(5000, 0, T, "en"), "5s");
  const R = uiOf({ text: { chat: Object.fromEntries(Object.entries(ru).filter(([k]) => k.startsWith("chat.")).map(([k, v]) => [k.slice(5), v])) } }).text;
  assert.equal(turnLine(134000, 38200, R, "ru"), "2 мин 14 с · 38,2 тыс. токенов");
  assert.equal(turnLine(9000, 1, R, "ru"), "9 с · 1 токен");
  assert.equal(turnLine(9000, 22, R, "ru"), "9 с · 22 токена");
  assert.equal(turnLine(9000, 11, R, "ru"), "9 с · 11 токенов");
  assert.equal(turnLine(9000, 105, R, "ru"), "9 с · 105 токенов");
});

test("elapsed: the status row's clock, m:ss", async () => {
  const { elapsed } = await import("../phrases.js");
  assert.equal(elapsed(0), "0:00");
  assert.equal(elapsed(74500), "1:14");
  assert.equal(elapsed(3723000), "62:03");
});

test("turn footer: formatted by hand, as Herdr's JS may have no Intl", async () => {
  const { turnLine } = await import("../phrases.js");
  const T = uiOf(null).text;
  const kept = globalThis.Intl;
  const toLocale = Number.prototype.toLocaleString;
  try {
    globalThis.Intl = undefined;
    Number.prototype.toLocaleString = () => { throw new Error("no Intl"); };
    assert.equal(turnLine(134000, 38200, T, "en"), "2m 14s · 38.2k tokens");
    assert.equal(turnLine(3 * 3600000 + 4 * 60000, 1250000, T, "en"), "3h 4m · 1.3M tokens");
  } finally {
    globalThis.Intl = kept;
    Number.prototype.toLocaleString = toLocale;
  }
});

test("quotePrefix: the words before the person's own in the branch's quote message, whatever the language puts after them", async () => {
  const { quotePrefix, quotedFirst } = await import("../phrases.js");
  const T = { "side.quoteMsg": "Q: {quote}\n\n{text}" };
  assert.equal(quotedFirst(T, "a line", "mine"), "Q: a line\n\nmine");
  assert.equal(quotePrefix(T, "a line"), "Q: a line\n\n");
  assert.equal(quotePrefix(T, ""), "");
  assert.equal(quotePrefix({ "side.quoteMsg": "only {quote}" }, "a line"), "");
});

test("uiOf: btn comes from the published palette (its acc when it has no btn), never the dark fallback's", () => {
  const light = { dark: false, color: { acc: "#1f5fd6", fg: "#111111" } };
  assert.equal(uiOf(light).color.btn, "#1f5fd6", "a published palette without btn: its own acc");
  assert.equal(uiOf({ dark: false, color: { acc: "#1f5fd6", btn: "#0a4fc4" } }).color.btn, "#0a4fc4");
  assert.equal(uiOf(null).color.btn, FALLBACK.color.btn, "nothing published: the fallback's btn");
  assert.equal(uiOf({}).color.btn, FALLBACK.color.btn);
});

test("subsCount: running ones in the language's plural, else the finished count", async () => {
  const { default: ruLocale } = await import("../../patchbay/lib/locales/ru.js");
  const { default: enLocale } = await import("../../patchbay/lib/locales/en.js");
  const words = (l) => Object.fromEntries(Object.entries(l).filter(([k]) => k.startsWith("chat.")).map(([k, v]) => [k.slice(5), v]));
  assert.equal(subsCount(2, 1, words(enLocale), "en"), "2 running");
  assert.equal(subsCount(0, 2, words(enLocale), "en"), "2 done");
  assert.equal(subsCount(1, 0, words(ruLocale), "ru"), "1 работает");
  assert.equal(subsCount(2, 0, words(ruLocale), "ru"), "2 работают");
  assert.equal(subsCount(5, 0, words(ruLocale), "ru"), "5 работают");
  assert.equal(subsCount(0, 3, words(ruLocale), "ru"), "готово: 3");
});

test("the FALLBACK palette is the dark one, block included", () => {
  assert.deepEqual(FALLBACK.color, tokens(true).color);
});

test("ui with nothing published follows Herdr's theme: light text never sits on the dark fallback", () => {
  assert.deepEqual(uiOf(hostUi({ dark: false })).color, tokens(false).color);
  assert.deepEqual(uiOf(hostUi({ dark: false, theme_light: "patchbay-light-neutral" })).color, tokens(false, "normal", "neutral").color);
  assert.equal(uiOf(hostUi({ dark: false })).dark, false);
  assert.deepEqual(uiOf(hostUi({ dark: true })).color, tokens(true).color);
  assert.deepEqual(uiOf(hostUi({})).color, tokens(true).color);
  assert.equal(uiOf({ dark: true, color: tokens(true).color }).color.panel, tokens(true).color.panel, "what Patchbay publishes wins");
});
