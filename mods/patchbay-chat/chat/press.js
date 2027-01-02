import { COLUMN, ACT, ACT_GAP, CHAR_W, ACT_PAD, ACT_TEXT_GAP, HEAD_PR, CARD_COPY_W, copyWidth } from "../ui/look.js";
import { onOpenButton } from "../ui/letters.js";
import { shared, setShared } from "herdr";
import { plainWords } from "../said-text.js";
import { onlyThought } from "../work-summary.js";
import { dayOf } from "../days.js";
import { PREFS } from "./shared.js";

export function clock(at, months) {
  if (!at) return "";
  const date = new Date(at), time = date.toTimeString().slice(0, "HH:MM".length);
  if (dayOf(at) === dayOf(new Date())) return time;
  const month = String(months ?? "").split(",")[date.getMonth()] ?? date.getMonth() + 1;
  return `${date.getDate()} ${month} ${time}`;
}

const ICON_ACTS = new Set(["copy", "quote", "branch"]);
const STATE_WORDS = ["side.sent", "side.queued", "side.sending"];
const TIME_W_TODAY = 38, TIME_W_OTHER_DAY = 82;
const PRESS_SLACK = 4, FOLD_WORDS_W = 100;
const PRESS_FRESH_MS = 3000, COPIED_MS = 1500;
const isToday = (time) => time.length <= "HH:MM".length;

function wordAct(what, T, short) {
  const label = String(T[`side.${what}${short ? "Short" : ""}`] ?? what);
  const letters = Math.max(...[label, ...STATE_WORDS.map((key) => String(T[key] ?? ""))].map((words) => words.length));
  return { what, w: Math.ceil(letters * CHAR_W) + 2 * ACT_PAD, before: ACT_TEXT_GAP, label };
}

const timePart = (text) => ({ what: "time", w: isToday(text) ? TIME_W_TODAY : TIME_W_OTHER_DAY, before: 0, text });

function barParts(acts, T, time, short) {
  const buttons = acts.map((what) => (ICON_ACTS.has(what) ? { what, w: ACT, before: ACT_GAP } : wordAct(what, T, short)));
  return time ? [timePart(time), ...buttons] : buttons;
}

const widthOf = (parts) => parts.reduce((all, { w, before }, i) => all + w + (i ? before : 0), 0);

function inARow(parts, left) {
  let end = left;
  return parts.map(({ before, ...part }, i) => {
    const x = end + (i ? before : 0);
    end = x + part.w;
    return { ...part, x };
  });
}

const fromRight = (chat) => (chat.press?.x === undefined ? Number.NaN : chat.edges().right - HEAD_PR - chat.press.x);

const flipOpened = (chat, row) => { if (!chat.opened.delete(row.id)) chat.opened.add(row.id); };

function diagramHead(chat, row, cx) {
  const off = fromRight(chat);
  if (!chat.diagrams?.get(row.of) || (off >= -PRESS_SLACK && off <= copyWidth(chat.tk.text, chat.tk.size.icon))) { chat.copy(row.code, row.id, cx); return; }
  flipOpened(chat, { id: row.of });
}

const ON_ROW = {
  tools: (chat, row, _rows, cx) => {
    if (onlyThought(row.steps ?? [])) return;
    flipOpened(chat, row);
    if (chat.opened.has(row.id)) chat.loadResults(row, cx);
  },
  codehead: (chat, row, _rows, cx) => {
    const off = fromRight(chat);
    if (off >= -PRESS_SLACK && off <= ACT) chat.setCodeWrap(chat.codeWrap === false);
    else chat.copy(row.code, row.id, cx);
  },
  quote: (chat, row, _rows, cx) => {
    const off = fromRight(chat);
    if (off >= -PRESS_SLACK && off <= CARD_COPY_W - HEAD_PR) chat.copy(plainWords(row.text), row.id, cx);
  },
  diagramhead: (chat, row, _rows, cx) => diagramHead(chat, row, cx),
  loading: (chat, row, _rows, cx) => (row.later ? chat.loadLater(cx) : chat.loadEarlier(cx)),
  pics: (chat, row, _rows, cx) => chat.pressPicture(row, cx),
  steppics: (chat, row, _rows, cx) => chat.pressPicture(row, cx),
  files: (chat, row, _rows, cx) => chat.pressFiles(row, cx),
  page: (chat, row) => chat.pressPage(row),
  worked: (chat, row) => chat.toggleWork(row),
  brief: flipOpened,
  toldmany: flipOpened,
  toldone: flipOpened,
  toldopen: (chat, row) => chat.openTold(row.note),
  report: flipOpened,
  reportopen: (chat, row) => (onOpenButton(chat) ? chat.openLetterSession(row.card) : flipOpened(chat, { id: row.of })),
  fold: (chat, row, rows) => {
    const off = (chat.press?.x ?? -1) - chat.edges().left;
    if (off >= -PRESS_SLACK && off <= FOLD_WORDS_W) chat.toggleFold(row, rows);
  },
};

const ON_BAR = {
  copy: (chat, bar, cx) => chat.copy(bar.text, bar.id, cx),
  quote: (chat, bar, cx) => chat.quote(bar, cx),
  branch: (chat, bar) => chat.replyInBranch(bar),
  idea: (chat, bar, cx) => chat.act("idea", bar, cx),
  main: (chat, bar, cx) => chat.act("main", bar, cx),
};

export const pressMethods = {
  edges() {
    const gutter = this.gutter(), words = Math.min(this.width - 2 * gutter, COLUMN);
    const left = (this.width - words) / 2;
    return { left, right: left + words };
  },

  barLayout({ acts, at, side, ...bar }) {
    const { left, right } = this.edges(), T = this.tk.text;
    const time = this.barAlways({ acts, at, side, ...bar }) ? "" : clock(at, T.months);
    const whole = barParts(acts, T, time, false);
    const parts = widthOf(whole) > right - left ? barParts(acts, T, time, true) : whole;
    const w = widthOf(parts), x = side === "user" ? right - w : left;
    return { x, w, parts: inARow(parts, x) };
  },

  hitBar(row) {
    const { x, at = 0 } = this.press ?? {};
    if (row.kind !== "band" || x === undefined || Date.now() - at > PRESS_FRESH_MS) return null;
    const under = this.barLayout(row.bar).parts.find((part) => x >= part.x && x <= part.x + part.w);
    return under && under.what !== "time" ? under.what : null;
  },

  clickRow(key, rows, cx) {
    const row = rows.find(({ id }) => id === key);
    if (!row) return;
    const act = this.hitBar(row);
    if (act) ON_BAR[act](this, row.bar, cx);
    else if (Object.hasOwn(ON_ROW, row.kind)) ON_ROW[row.kind](this, row, rows, cx);
    cx.notify();
  },

  setCodeWrap(on) {
    this.codeWrap = on;
    const was = shared(PREFS);
    setShared(PREFS, { ...(was && typeof was === "object" ? was : {}), codeWrap: on });
  },

  copy(words, id, cx) {
    cx.write_to_clipboard(words);
    this.copied = id;
    cx.timer.after(COPIED_MS, (later) => {
      if (this.copied !== id) return;
      this.copied = null;
      later.notify();
    });
  },
};
