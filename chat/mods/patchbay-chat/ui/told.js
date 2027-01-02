import { div } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { say } from "../phrases.js";
import { quietPictures } from "../pictures.js";
import { BTN } from "./look.js";
import { cutLine, glyph, iconButton, words } from "./blocks.js";
import { quietBox } from "./steps.js";
import { actOf, quietLine } from "./quiet-line.js";

const TIP_MAX = 600;
const WAITS_FOR = { draft: "waitsDraft", asks: "told.waitsAsks", unseen: "told.waitsUnseen", disk: "told.waitsDisk" };
const firstLine = (text) => text.split("\n").find((line) => line.trim()) ?? "";
const byWhom = (T, key, { by }) => (by === null ? T[key] : say(T, `${key}By`, { name: by }));

const cancelledRow = (chat, tk, one) => quietLine(`pb-told-${one.key}`, byWhom(tk.text, "told.cancelled", one), [
  actOf(tk)(`pb-told-undo-${one.key}`, tk.text["told.undo"], (cx) => chat.pressTold("retell", one, cx))], tk);

function waitingRow(chat, tk, one) {
  const { color: c, text: T } = tk;
  return h_flex().id(`pb-told-${one.key}`).w_full().h(tk.size.row).pl(8).pr(4).gap(8).items_center().rounded(tk.size.r).bg(c.raise).children([
    words(byWhom(T, "told.from", one), 12.5, c.fg3),
    cutLine(firstLine(one.text), 12.5, c.fg2).id(`pb-told-text-${one.key}`).tooltip(one.text.slice(0, TIP_MAX)),
    words(T[WAITS_FOR[one.why] ?? WAITS_FOR.unseen], 12, c.fg3),
    actOf(tk)(`pb-told-term-${one.key}`, T.openTerminal, () => chat.openTerminal()),
    iconButton(tk, `pb-told-x-${one.key}`, { name: "x", tip: T["told.dontSend"], over: c.line, press: (cx) => chat.pressTold("untell", one, cx) }),
  ]);
}

export function toldWaiting(chat, tk) {
  const waiting = chat.toldWaiting ?? [];
  if (!waiting.length) return null;
  return v_flex().w_full().gap(4).pb(8).children(waiting.map((one) => (one.cancelled ? cancelledRow : waitingRow)(chat, tk, one)));
}

const BOX_SIDES = 6, UNDER_THE_HEAD = 18, OPEN_PX = 10;
const MARK = { sent: "check", waits: "pencil", refused: "x", failed: "x", unsure: "eye" };
const COUNTED = ["sent", "waits", "refused", "failed", "unsure"];

const arrow = (tk, open) => glyph(tk, open ? "chevron-down" : "chevron-right", tk.color.fg3);
const quiet = ({ tk, col, g }, inner, opens = true) => col(quietBox(tk, opens).child(inner), g - BOX_SIDES, 0);

export function toldState(T, { state, why }) {
  return why ? say(T, `told.${state}`, { why: T[`told.why.${why}`] ?? why }) : T[`told.${state}`];
}

export function toldCounts(T, list) {
  const of = (state) => list.filter((note) => note.state === state).length;
  return COUNTED.filter(of).map((state) => say(T, `told.n.${state}`, { n: of(state) })).join(" · ");
}

const lineOf = (tk, open, parts) => h_flex().w_full().h(tk.size.dense).gap(6).items_center().children([arrow(tk, open), ...parts]);

export function toldManyRow(d) {
  const { x, tk } = d, { color: c, text: T } = tk;
  return quiet(d, lineOf(tk, x.open, [glyph(tk, "send", c.fg3), words(say(T, "told.many", { n: x.list.length }), 12, c.fg2), cutLine(toldCounts(T, x.list), 12, c.fg3)]));
}

export function toldOneRow(d) {
  const { x, tk } = d, { color: c, text: T } = tk, { note } = x;
  const said = x.open ? div().flex_1() : cutLine(firstLine(note.text), 12, c.fg3);
  const parts = [...(x.alone ? [words(T["told.passed"], 12, c.fg2)] : []), words(note.to.name, 12, c.fg2).font_weight(500), said,
    glyph(tk, MARK[note.state], c.fg3), words(toldState(T, note), 12, c.fg3)];
  return quiet(d, div().w_full().pl(x.alone ? 0 : UNDER_THE_HEAD).child(lineOf(tk, x.open, parts)));
}

export function toldTextRow(d) {
  const { x, tk, pre } = d;
  return quiet(d, div().w_full().pl(UNDER_THE_HEAD).pb(4).text_size(12.5).text_color(tk.color.fg2)
    .child(TextView.markdown(`${pre}chat-told-${x.id}`, quietPictures(x.text) || " ").selectable(true)), false);
}

export function toldOpenRow(d) {
  const { tk } = d, { color: c } = tk;
  const button = h_flex().h(BTN).px(OPEN_PX).flex_none().items_center().rounded(tk.size.r).bg(c.raise).text_size(12).font_weight(500).text_color(c.fg)
    .cursor_pointer().hover((over) => over.opacity(0.85)).child(tk.text["asks.open"]);
  return quiet(d, h_flex().w_full().pl(UNDER_THE_HEAD).pb(4).child(button), false);
}
