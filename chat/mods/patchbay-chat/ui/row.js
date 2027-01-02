import { div } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { say } from "../phrases.js";
import { COLUMN, ACT_ROW, tint, rBox, wordsNotLaidOut } from "./look.js";
import { glyph, words } from "./blocks.js";
import { bar } from "./bar.js";
import { designPx } from "../zoom.js";
import { typed } from "../typed.js";
import { quietPictures } from "../pictures.js";
import { matchesIn } from "../find.js";
import { briefRow, toolsRow, workedRow } from "./quiet-rows.js";
import { reportRow, reportOpenRow } from "./letters.js";
import { toldManyRow, toldOneRow, toldOpenRow, toldTextRow } from "./told.js";
import { newRow } from "./place.js";
import { picturesRow, pictureNoteRow, pageRow, stepPicturesRow } from "./pictures.js";
import { quoteRow } from "./said-card.js";
import { filesRow } from "./files.js";
import { diagramHeadRow, diagramRow, headLine, copyButton, codeToggle, codeBody, clipped } from "./rich.js";

const BUBBLE_MIN_W = 240, BUBBLE_SHARE = 0.8, FOLD_H = 22;

function wordsView(d, text) {
  const { chat, x, tk, pre } = d, { found, foundNow } = tint(tk), { query, now } = chat.lit?.() ?? {};
  const isNow = (nth) => now?.row === x.id && now.nth === nth;
  const plain = TextView.markdown(`${pre}chat-md-${x.id}`, text || " ").selectable(true);
  return matchesIn(text, query).reduce((view, [from, to], nth) => view.highlight_range(from, to, isNow(nth) ? foundNow : found), plain);
}

const inRowColumn = (x, gutter) => (child, sides = gutter, edge = 6) => h_flex().w_full().justify_center()
  .child(div().w_full().max_w(COLUMN + 2 * sides).px(sides).pt(x.top0 ? 0 : edge).pb(x.bot0 ? 0 : edge).child(child));

function rowCtx(chat, x, tk, pre, measuring) {
  const g = chat.gutter(), col = inRowColumn(x, g);
  const d = { chat, x, tk, pre, measuring, g, col, pad: (child) => col(child, g, 7) };
  return { ...d, words: () => wordsView(d, x.text) };
}

const HEIGHT_NOISE_PX = 1;

function wholeHeightCame({ chat, x }, { height: onScreen }, cx) {
  const height = designPx(onScreen), known = chat.natural.get(x.id);
  if (wordsNotLaidOut(x, height) || (known && Math.abs(known - height) <= HEIGHT_NOISE_PX)) return;
  chat.natural.set(x.id, height);
  cx.notify();
}

function foldedWords(d) {
  const whole = div().id(`${d.pre}fold-in-${d.x.id}`).flex_none();
  const measured = d.measuring ? whole.on_size_change((size, cx) => wholeHeightCame(d, size, cx)) : whole;
  return clipped(d.tk.color.panel, d.x.clip, measured.child(d.words()));
}

const agentRow = (d) => d.pad(div().w_full().py(4).text_color(d.tk.color.fg).child(d.x.clip ? foldedWords(d) : d.words()));

function bubble(d) {
  const { chat, x, tk } = d, { color: c } = tk;
  const widest = Math.max(BUBBLE_MIN_W, Math.floor(Math.min(chat.width, COLUMN) * BUBBLE_SHARE));
  const head = x.head ? [div().w_full().text_size(12).text_color(c.fg3).child(x.head)] : [];
  return h_flex().w_full().justify_end().child(div().max_w(widest).px(12).py(8).rounded(rBox(tk)).bg(c.raise).text_color(c.fg)
    .children([...head, wordsView(d, typed(quietPictures(x.text)))]));
}

function loadingRow({ chat, x, tk, pad }) {
  const { color: c, text: T } = tk;
  const [loads, busy, ask] = x.later ? [chat.loadingLater, T.loadingLater, T.loadLater] : [chat.loadingEarlier, T.loadingEarlier, T.loadEarlier];
  const button = () => words(ask, 12, c.fg2).px(8).rounded(tk.size.r).cursor_pointer().hover((over) => over.bg(c.raise).text_color(c.fg));
  return pad(h_flex().w_full().justify_center().child(loads ? words(busy, 12, c.fg3) : button()));
}

function userRow(d) {
  const { x, tk } = d;
  const count = x.images > 0 && !x.pics ? [words(x.images === 1 ? tk.text["images.one"] : say(tk.text, "images.many", { n: x.images }), 12, tk.color.fg3)] : [];
  return d.pad(v_flex().w_full().items_end().gap(3).children([...(x.text ? [bubble(d)] : []), ...count]));
}

const codeheadRow = (d) => headLine(d, d.x.lang || d.tk.text.code, [copyButton(d), codeToggle(d)]);

function codeRow(d) {
  const { x, tk, col, g } = d;
  const clip = x.clip ? (el) => clipped(tk.color.canvas, x.clip, el) : null;
  return col(codeBody(d, x.code.split("\n"), clip), g, 0).pb(x.bot0 ? 0 : 6);
}

function foldRow({ x, tk, col, g }) {
  const { color: c, text: T } = tk, [label, arrow] = x.open ? [T.showLess, "chevron-up"] : [T.showMore, "chevron-down"];
  const press = h_flex().h(FOLD_H).gap(4).items_center().cursor_pointer().text_size(12.5).font_weight(500).text_color(c.fg2)
    .hover((over) => over.text_color(c.fg)).child(label).child(glyph(tk, arrow));
  return col(h_flex().w_full().h(FOLD_H).child(press), g, 2);
}

function turnRow({ x, tk, col, g }) {
  const line = h_flex().w_full().h(20).items_center().child(words(x.text, 11.5, tk.color.fg3).px(2));
  return col(x.side === "user" ? line.justify_end() : line, g, 0);
}

const centred = (text, tk) => div().w_full().text_center().text_size(12).text_color(tk.color.fg3).child(text);

const askTitle = ({ closed }, T) => ({ answered: T.askedAnswered }[closed] ?? (closed ? T.askedClosed : T.asked));

function askRow({ x, tk, pre, pad }) {
  const { color: c } = tk, [back, title, said] = x.closed ? [c.raise, c.fg3, c.fg2] : [tint(tk).wait, c.wait, c.fg];
  return pad(v_flex().w_full().gap(4).px(12).py(10).rounded(rBox(tk)).bg(back).children([
    words(askTitle(x, tk.text), 12, title).font_weight(600),
    div().text_color(said).child(TextView.markdown(`${pre}chat-md-${x.id}`, quietPictures(x.text)).selectable(true))]));
}

const DRAW = {
  end: () => div().w_full().h(10),
  gap: ({ x }) => div().w_full().h(x.h),
  top: ({ tk, pad }) => pad(centred(tk.text.top, tk)),
  loading: loadingRow,
  user: userRow,
  brief: briefRow,
  report: reportRow,
  reportopen: reportOpenRow,
  agent: agentRow,
  quote: quoteRow,
  codehead: codeheadRow,
  code: codeRow,
  diagramhead: diagramHeadRow,
  diagram: diagramRow,
  pics: picturesRow,
  picnote: pictureNoteRow,
  page: pageRow,
  files: filesRow,
  steppics: stepPicturesRow,
  fold: foldRow,
  turn: turnRow,
  day: ({ x, tk, col, g }) => col(centred(x.text, tk).font_weight(500), g, 0),
  new: newRow,
  ask: askRow,
  error: ({ x, tk, pad }) => pad(div().w_full().text_size(12.5).text_color(tk.color.wait).child(x.text)),
  tools: toolsRow,
  worked: workedRow,
  toldmany: toldManyRow,
  toldone: toldOneRow,
  toldtext: toldTextRow,
  toldopen: toldOpenRow,
};

export function rowBare(chat, x, tk, pre = "", measuring = false) {
  return DRAW[x.kind]?.(rowCtx(chat, x, tk, pre, measuring)) ?? div();
}

const underThePointer = (layer) => layer.opacity(0).hover((over) => over.opacity(1));

export const rowDrawMethods = {
  row(x, tk, pre = "", measuring = false) {
    const always = this.barAlways(x.bar), { top, h } = x.bar?.box ?? { top: 0, h: ACT_ROW };
    const barAt = (bottom) => {
      const layer = div().absolute().inset_0().child(bar(this, x.bar, tk, bottom));
      return always ? layer : underThePointer(layer);
    };
    if (x.kind === "band") return div().relative().w_full().h(x.h).child(barAt(x.h - top - h));
    const drawn = rowBare(this, x, tk, pre, measuring);
    return x.bar && !always ? div().relative().w_full().children([drawn, barAt(-top - h)]) : drawn;
  },
};
