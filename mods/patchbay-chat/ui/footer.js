import { div } from "gpui-kit";
import { v_flex, h_flex, Textarea } from "gpui-base";
import * as attach from "../attach.js";
import { restarting } from "../chat/shared.js";
import { clean } from "../queue.js";
import { answerKey } from "../chat/answer.js";
import { MONO, BTN, TEXT_ROW, BOX_TEXT_PX, rBox } from "./look.js";
import { fileTile } from "./pictures.js";
import { subStrip } from "./subagents.js";
import { waitLine, answerNote } from "./question-form.js";
import { asksStrip } from "./asks.js";
import { toldWaiting } from "./told.js";
import { talksStrip } from "./talks.js";
import { cutLine, glyph, inColumn, inMiddle, mono, onPress, spring, words } from "./blocks.js";

const WORDS_SIZE = 13, FILE_NAME_MAX = 220, MODEL_MAX = 220;

function boxButton(tk, id, { name, tip, press, lit = false, off = false }) {
  const { color: c } = tk, button = inMiddle(div().id(id).size(BTN)).rounded(tk.size.r).tooltip(tip).child(glyph(tk, name));
  if (off) return button.bg(c.raise).text_color(c.fg3);
  const look = lit ? button.bg(c.btn ?? c.acc).text_color(c.accFg) : button.text_color(c.fg3).hover((over) => over.bg(c.raise).text_color(c.fg));
  return look.cursor_pointer().on_click(onPress(press));
}

export function composerState(chat) {
  const st = chat.status(), value = chat.box.value(), list = chat.suggestions();
  const blocked = st === "blocked", ready = chat.phase === "ready", midRestart = restarting.has(chat.addr);
  const empty = !value.trim() && !chat.files.length, something = !empty || Boolean(chat.hint);
  return { st, blocked, ready, empty, midRestart, value, list, can: ready && something && !blocked && !midRestart,
    sel: Math.min(chat.slashSel, Math.max(0, list.length - 1)) };
}

function commandRow(chat, tk, command, chosen) {
  const { color: c, text: T } = tk;
  const row = h_flex().id(`pb-slash-${command.name}`).h(tk.size.row).px(8).gap(8).items_center().rounded(tk.size.r).cursor_pointer()
    .hover((look) => look.bg(c.raise)).on_click(onPress((cx) => chat.pick(command, cx)))
    .children([mono(`/${command.name}`, 12.5, c.fg), cutLine(command.about ?? T[command.key] ?? "", 12, c.fg3)]);
  return chosen ? row.bg(c.sel) : row;
}

const commandList = (chat, tk, { list, sel }) => (list.length ? v_flex().w_full().p(4).border_b(1).border_color(tk.color.line)
  .children(list.map((command, i) => commandRow(chat, tk, command, i === sel))) : null);

function fileChip(tk, file, i, remove) {
  const { color: c } = tk;
  const cross = inMiddle(div().id(`pb-file-x-${i}`).size(16)).rounded(tk.size.r).cursor_pointer().text_color(c.fg3)
    .hover((look) => look.bg(c.line).text_color(c.fg)).tooltip(tk.text.remove).on_click(remove).child(glyph(tk, "x"));
  return h_flex().id(`pb-file-${i}`).flex_none().h(tk.size.dense).px(4).gap(4).items_center().rounded(tk.size.r).bg(c.raise).tooltip(file.path)
    .children([glyph(tk, "file", c.fg3), div().max_w(FILE_NAME_MAX).truncate().font_family(MONO).text_size(12).text_color(c.fg2).child(file.name), cross]);
}

function detach(chat, file) {
  attach.drop(file);
  chat.files = chat.files.filter((other) => other !== file);
}

function attachedFiles(chat, tk) {
  if (!chat.files.length) return null;
  return div().w_full().px(12).pt(8).flex().flex_wrap().items_end().gap(8).children(chat.files.map((file, i) => {
    const remove = onPress(() => detach(chat, file));
    return file.image ? fileTile(chat, tk, file, i, remove) : fileChip(tk, file, i, remove);
  }));
}

function modelButton(chat, tk) {
  const running = chat.side ? null : chat.running();
  if (!running) return null;
  const { color: c } = tk, name = chat.pickWords(running.menu, running.row, running.c.effort);
  const button = h_flex().id("pb-chat-model").flex_none().h(BTN).px(8).gap(4).items_center().text_size(12)
    .child(div().max_w(MODEL_MAX).truncate().whitespace_nowrap().child(name));
  if (restarting.has(chat.addr)) return button.opacity(0.5).text_color(c.fg3);
  return button.child(glyph(tk, "chevron-down", c.fg3)).rounded(tk.size.r).text_color(c.fg2).cursor_pointer().tooltip(tk.text["model.tip"])
    .hover((look) => look.bg(c.raise).text_color(c.fg))
    .on_mouse_down("left", ({ position }) => { chat.modelAt = position; })
    .on_click(onPress(() => chat.openModels(chat.modelAt)));
}

const ON_LIST = {
  up: (chat, { list, sel }) => { chat.slashSel = (sel || list.length) - 1; },
  down: (chat, { list, sel }) => { chat.slashSel = sel + 1 < list.length ? sel + 1 : 0; },
  take: (chat, { list, sel }, cx) => chat.pick(list[sel], cx),
  close: (chat) => { chat.slashOff = clean(chat.box.value()); },
};
const LIST_KEYS = { up: "up", down: "down", tab: "take", escape: "close" };

function takeHint(chat) {
  const { hint } = chat;
  chat.hint = null;
  chat.lastValue = hint;
  chat.box.set_value(hint);
  chat.sizeBox();
}

function actOfKey(chat, s, { key, modifiers: { shift, platform } = {} }) {
  if (key === "tab" && chat.hint && !s.value.trim()) return () => takeHint(chat);
  if (key === "escape") return (cx) => { if (chat.canStop()) chat.stop(cx); };
  if (key !== "enter" || shift) return null;
  return platform && !s.list.length ? (cx) => chat.sendBoxNow(cx) : (cx) => chat.enter(cx);
}

export const composerKey = (chat, s) => (e, cx) => {
  const onList = s.list.length && Object.hasOwn(LIST_KEYS, e.key) ? ON_LIST[LIST_KEYS[e.key]] : null;
  if (!onList && answerKey(chat, s, e, cx)) return;
  const act = onList ? () => onList(chat, s, cx) : actOfKey(chat, s, e);
  if (act) onPress(act)(e, cx);
};

const loudLine = (tk, said) => cutLine(said, 12.5, tk.color.fg).font_weight(500);

function needsRow(chat, tk, { blocked }) {
  if (!blocked) return null;
  const line = waitLine("pb-chat-needs", tk, () => chat.openTerminal()).mb(8).child(loudLine(tk, tk.text.needsYou));
  return chat.side ? line : line.child(mono("⌘J", 11.5, tk.color.fg3));
}

function noteRow(chat, tk) {
  const { note } = chat, { color: c } = tk;
  if (!note) return null;
  if (!note.open) return h_flex().w_full().pb(8).px(4).child(cutLine(note.text, 12, note.warn ? c.wait : c.fg3));
  return waitLine("pb-chat-note-open", tk, () => { chat.note = null; chat.openTerminal(); }).mb(8)
    .children([loudLine(tk, note.text), glyph(tk, "terminal", c.fg3)]);
}

const HEIGHT_NOISE_PX = 0.1;
const heightInto = (chat, name) => ({ height }, cx) => {
  if (Math.abs((chat[name] ?? 0) - height) <= HEIGHT_NOISE_PX) return;
  chat[name] = height;
  chat.sizeBox();
  cx.notify();
};
const unseen = (box) => box.absolute().top(0).opacity(0);
const withLastLine = (value) => (value === "" || value.endsWith("\n") ? `${value} ` : value);

function emptyWords(chat, tk, { midRestart }) {
  const { color: c, text: T } = tk;
  const line = h_flex().absolute().top(8).left(BOX_TEXT_PX).right(BOX_TEXT_PX).gap(12).items_center();
  if (!chat.hint || midRestart) return line.child(cutLine(chat.side ? T["side.placeholder"] : T.placeholder, WORDS_SIZE, c.fg3));
  return line.id("pb-chat-hint").children([cutLine(chat.hint, WORDS_SIZE, c.fg3), words(T.hintKeys ?? "", 11, c.fg3)]);
}

function textField(chat, tk, s) {
  const oneLine = unseen(div().id("pb-chat-line-h")).left(0).text_size(WORDS_SIZE).child("Xg").on_size_change(heightInto(chat, "lineH"));
  const allLines = unseen(div()).left(BOX_TEXT_PX).right(BOX_TEXT_PX).h(0).overflow_hidden().child(
    div().id("pb-chat-text-h").w_full().text_size(WORDS_SIZE).child(withLastLine(s.value)).on_size_change(heightInto(chat, "textH")));
  const field = Textarea.new(chat.box).w_full().text_size(WORDS_SIZE).text_color(tk.color.fg);
  const typed = chat.boxSpare && chat.lineH ? field.mb(-chat.lineH) : field;
  return div().relative().w_full().min_h(TEXT_ROW).px(BOX_TEXT_PX).pt(8).pb(4)
    .children([oneLine, allLines, typed, ...(s.value.trim() ? [] : [emptyWords(chat, tk, s)])]);
}

function bottomBar(chat, tk, { midRestart, can, empty }) {
  const send = (cx) => (empty ? chat.enter(cx) : chat.sendBox(cx));
  return h_flex().h(36).px(4).gap(4).items_center().children([
    boxButton(tk, "pb-chat-attach", { name: "paperclip", tip: tk.text.attach, off: midRestart, press: (cx) => chat.pickFiles(cx) }),
    spring(), modelButton(chat, tk),
    boxButton(tk, "pb-chat-send", { name: "send", tip: chat.sendTip(), lit: true, off: !can, press: send })].filter(Boolean));
}

function dropped(chat, { paths }) {
  chat.addFiles(attach.paths(paths ?? []));
  chat.box.focus();
}

function composerBox(chat, tk, s) {
  const { color: c } = tk;
  const box = v_flex().id("pb-chat-composer").w_full().rounded(rBox(tk)).bg(c.panel).border_1().border_color(chat.focused ? c.acc : c.line)
    .key_context(s.list.length ? "pb_chat_slash" : "pb_chat_composer").on_key_down(composerKey(chat, s))
    .on_drop((e, cx) => { dropped(chat, e); cx.notify(); });
  const listening = Object.entries(ON_LIST).reduce((el, [name, act]) => el.on_action(`pb_chat_slash_${name}`, onPress((cx) => act(chat, s, cx))), box);
  const parts = [commandList(chat, tk, s), attachedFiles(chat, tk), textField(chat, tk, s), bottomBar(chat, tk, s)];
  return (s.midRestart ? listening.opacity(0.6) : listening).children(parts.filter(Boolean));
}

const NO_BOX_IN = new Set(["ended", "unsupported"]);

export const footerMethods = {
  footer(tk, cx) {
    if (NO_BOX_IN.has(this.phase) || !(this.addr || this.awaitsAgent())) return null;
    const s = composerState(this);
    const above = [subStrip(this, tk), toldWaiting(this, tk), this.waiting(tk), talksStrip(this, tk), asksStrip(this, tk, cx), answerNote(this, tk), this.questionForm(tk) ?? needsRow(this, tk, s), noteRow(this, tk)];
    return inColumn(this, [...above, composerBox(this, tk, s), this.infoLine(tk)]).pt(8);
  },
};
