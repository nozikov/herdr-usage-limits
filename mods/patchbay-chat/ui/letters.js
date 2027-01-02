import { div, image } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { letterCount, say } from "../phrases.js";
import { typed } from "../typed.js";
import { sessionRows } from "../live.js";
import { foldedLine, isBlockState, plainWords, worldOf } from "../report-card.js";
import { clock } from "../chat/press.js";
import { BTN, CHAR_W, MONO, rBox } from "./look.js";

const EDGE = 1, CARD_PX = 14, CARD_PY = 10, MARK_GAP = 12, FACT_GAP = 14;
const OPEN_PX = 10, OPEN_PB = 12;
const LIST_ITEM = /^(?:[-*•]|\d+[.)])\s/;
const OWN_LAYOUT = /^(?:```|\|)/;
const STATE_COLOR = { done: "done", stuck: "run", blocked: "wait", unblocked: "fg3", kept: "wait" };
const LIFTED_LINE = { lifted: "card.liftedAsked", alone: "card.liftedAlone" };
const REPO_BEFORE_NUMBER = /^.*#/, ONLY_DIGITS = /^\d+$/;

const markIndent = (tk) => EDGE + CARD_PX + tk.size.tile + MARK_GAP;
const openWidth = (T) => Math.ceil(String(T["asks.open"]).length * CHAR_W) + 2 * OPEN_PX;

export function onOpenButton(chat) {
  const from = chat.edges().left + markIndent(chat.tk), x = chat.press?.x;
  return x >= from && x <= from + openWidth(chat.tk.text);
}

function ownWorld(chat) {
  const row = sessionRows().find((r) => r.address === chat.addr);
  return row?.coordinates == null ? null : { id: row.coordinates, name: row.world ?? null };
}

function mark(tk, world) {
  const { tile, tileR } = tk.size;
  if (world?.pic) return image(world.pic).size(tile).flex_none().rounded(tileR);
  return div().size(tile).flex_none().rounded(tileR).bg(world?.hue == null ? tk.color.raise : tk.channel(world.hue));
}

function stateWord(tk, { state, word }) {
  const color = tk.color[STATE_COLOR[state]], dot = tk.size.led;
  return h_flex().flex_none().gap(6).items_center().text_size(12).font_weight(600).text_color(color)
    .child(div().size(dot).flex_none().rounded(dot / 2).bg(color)).child(word ?? tk.text[`card.${state}`]);
}

function sentence(T, card, open) {
  if (card.state === "blocked" && !card.line) return T["card.noReason"];
  if (card.state === "unblocked") return card.gone ? null : card.says ?? T[LIFTED_LINE[card.asked] ?? "card.goesOn"];
  if (card.state === "kept") return card.says ?? T["card.keptLine"];
  return open ? plainWords(card.line) : foldedLine(card);
}

function taskWords(task) {
  const number = task.replace(REPO_BEFORE_NUMBER, "");
  return ONLY_DIGITS.test(number) ? `#${number}` : task;
}

function whereabouts(tk, { worktree, branch }) {
  if (worktree === undefined) return null;
  if (worktree === false) return div().child(tk.text["card.folder"]);
  return h_flex().min_w(0).gap(5).child(div().flex_none().child("worktree"))
    .child(div().min_w(0).truncate().font_family(MONO).text_size(11.5).child(branch ?? worktree));
}

function facts(tk, card, world) {
  const place = [world?.name, card.project].filter(Boolean).join(" · ");
  const parts = [place && div().child(place), card.task && div().child(taskWords(card.task)), whereabouts(tk, card), card.again && div().child(tk.text["card.again"])].filter(Boolean);
  if (!parts.length) return null;
  return h_flex().w_full().flex_wrap().gap_x(FACT_GAP).text_size(12).text_color(tk.color.fg3).children(parts);
}

function framed(tk, x) {
  return div().w_full().border_l(EDGE).border_r(EDGE).border_color(tk.color.line).cursor_pointer()
    .when(x.last, (el) => el.border_b(EDGE).rounded_b(rBox(tk)));
}

const countWords = (tk, { news, count }) => (news ? say(tk.text, "card.news", { n: count }) : letterCount(count, tk.text, tk.lang));

function cardBody(tk, { card, open }, world) {
  const c = tk.color, said = sentence(tk.text, card, open);
  return v_flex().flex_1().min_w(0).gap(2)
    .child(h_flex().w_full().gap(MARK_GAP).items_center()
      .child(div().flex_1().min_w(0).truncate().font_weight(600).text_color(c.fg).child(card.name))
      .when(Boolean(card.state), (el) => el.child(stateWord(tk, card))))
    .children([said && div().w_full().text_color(c.fg).child(said), facts(tk, card, world)].filter(Boolean));
}

export function reportRow({ chat, x, tk, col, g }) {
  const c = tk.color, world = worldOf(x.card, tk.worlds, ownWorld(chat));
  return col(framed(tk, x).border_t(EDGE).when(x.first, (el) => el.rounded_t(rBox(tk)))
    .when(x.count > 1, (el) => el.child(div().px(CARD_PX).pt(8).text_size(12).font_weight(600).text_color(c.fg2).child(countWords(tk, x))))
    .child(h_flex().w_full().px(CARD_PX).py(CARD_PY).gap(MARK_GAP).items_start().child(mark(tk, world)).child(cardBody(tk, x, world))), g, 0);
}

function listed(lines) {
  if (lines.length < 2 || lines.some((l) => OWN_LAYOUT.test(l))) return typed(lines.join("\n"));
  return lines.map((l) => (LIST_ITEM.test(l) ? l : `- ${l}`)).join("\n");
}

function details(T, x) {
  if (!isBlockState(x.card.state)) return x.card.more;
  const time = x.card.state === "blocked" ? clock(x.at, T.months) : "";
  return time ? [say(T, "card.blockedAt", { time })] : [];
}

const openButton = (tk) => h_flex().w(openWidth(tk.text)).h(BTN).flex_none().justify_center().items_center().rounded(tk.size.r).bg(tk.color.raise)
  .text_size(12).font_weight(500).text_color(tk.color.fg).whitespace_nowrap().hover((s) => s.opacity(0.85)).child(tk.text["asks.open"]);

export function reportOpenRow({ x, tk, pre, col, g }) {
  const c = tk.color, lines = details(tk.text, x);
  return col(framed(tk, x).child(div().w_full().pl(markIndent(tk) - EDGE).pr(CARD_PX).pb(OPEN_PB)
    .child(v_flex().w_full().pt(8).gap(8).border_t(EDGE).border_color(c.line)
      .when(lines.length > 0, (el) => el.child(div().w_full().text_color(c.fg2).child(TextView.markdown(`${pre}chat-letter-${x.id}`, listed(lines)).selectable(true))))
      .when(Boolean(x.card.session), (el) => el.child(openButton(tk))))), g, 0);
}

export const answeredHead = (letter) => [letter.name, letter.question].filter(Boolean).join(" · ");
