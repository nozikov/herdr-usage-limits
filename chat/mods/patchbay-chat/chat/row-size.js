import { pictureRoom, picturesH, layPage, NOTE_H } from "../ui/picture-look.js";
import { foldedLine } from "../report-card.js";
import { CHIP_H, CHIP_PY } from "../ui/files.js";
import { COLUMN, CARD_CHROME, CARD_INSETS, LINE_H, DIFF_H, THUMB, diffLines, fitPicture, diagramRoom } from "../ui/look.js";

export const wrapLines = (text, width) => String(text ?? "").split("\n").reduce((n, l) => n + Math.max(1, Math.ceil((l.length * 7) / Math.max(120, width))), 0);

const kindPart = (x) => `${x.kind}${x.closed ? `.${x.closed}` : ""}`;
const diffPart = (x) => { const n = diffLines(x.steps); return n ? `d${n}` : ""; };
const openPart = (x, open, shown) => (open ? `o${x.steps?.length ?? 1}.${shown}${diffPart(x)}` : "");
const sizePart = (x) => x.text?.length ?? x.code?.length ?? 0;
const flagPart = (x) => `${x.from ? 1 : 0}${x.images ? 1 : 0}`;
const foldPart = (x) => `${x.clip ? `c${x.clip}` : ""}${x.open ? "o" : ""}${x.kind === "day" ? x.text : ""}`;
const edgePart = (x) => `${x.top0 ? "T" : ""}${x.bot0 ? "B" : ""}${x.h ?? ""}${x.kind === "turn" ? x.text : ""}`;

export function keyOf(x, { open, live, shown }) {
  if (live) return `${x.id}|tools|live${live}`;
  return [x.id, kindPart(x), openPart(x, open, shown), sizePart(x), flagPart(x), x.bar ? "b" : "", foldPart(x), edgePart(x)].join("|");
}

function picturePart(chat, x) {
  if (x.kind === "pics") return `|${picturesH(x.pics, pictureRoom(chat))}`;
  return x.kind === "page" ? `|${x.shot ? "s" : "n"}` : "";
}

function newerLookPart(chat, x) {
  if (x.kind === "report") return `|${x.card.saved ? "c" : ""}${x.last ? "l" : ""}`;
  if (x.kind === "code") return chat.codeWrap === false ? "|x" : "";
  if (x.kind === "user") return x.pics ? "|p" : "";
  if (x.kind !== "diagram") return picturePart(chat, x);
  const e = chat.diagrams?.get(x.id);
  if (chat.opened.has(x.id) && e) return "|o";
  return e ? `|p${Math.round(e.w)}x${Math.round(e.h)}` : "|s";
}

function diagramGuess(chat, x) {
  const e = chat.diagrams?.get(x.id);
  if (!e || chat.opened.has(x.id)) return 16 + (x.clip ?? String(x.code).split("\n").length * 19);
  return 24 + Math.round(fitPicture(e, diagramRoom(chat)).h);
}

const PARAGRAPH_GAP = 10;
function cardWordsH(text, w) {
  const lines = text.split("\n"), said = lines.filter((l) => l.trim());
  return wrapLines(said.join("\n"), w) * LINE_H + (lines.length - said.length) * PARAGRAPH_GAP;
}

const STEP_LINE_H = 22, TOLD_ROW_H = 28;
const CARD_SIDES = 70;
const GUESS_PX = {
  end: () => 10,
  top: () => 36,
  loading: () => 36,
  brief: (chat, x, w) => (chat.opened.has(x.id) ? 32 + wrapLines(x.text, w) * 19 : 20),
  report: (_chat, x, w) => 66 + (x.last ? 1 : 0) + wrapLines(x.open ? x.card.line : foldedLine(x.card), w - CARD_SIDES) * 20 + (x.count > 1 ? 26 : 0),
  toldmany: () => TOLD_ROW_H,
  toldone: () => TOLD_ROW_H,
  toldtext: (_chat, x, w) => 6 + wrapLines(x.text, w) * 19,
  toldopen: () => TOLD_ROW_H,
  reportopen: (_chat, x, w) => 58 + (x.text || x.card.state === "blocked" ? wrapLines(x.text, w - CARD_SIDES) * 20 : 0),
  codehead: () => 34,
  diagramhead: () => 34,
  diagram: diagramGuess,
  pics: (chat, x) => picturesH(x.pics, pictureRoom(chat)) + 8,
  picnote: () => NOTE_H + 4,
  page: (chat, x) => layPage(x.shot, pictureRoom(chat)).h + 8,
  files: () => CHIP_H + 2 * CHIP_PY,
  steppics: () => THUMB + 4,
  code: (_chat, x) => 16 + (x.clip ?? String(x.code).split("\n").length * 19),
  fold: () => 26,
  turn: () => 20,
  worked: () => 20,
  day: () => 18,
  new: () => 18,
  user: (_chat, x, w) => 30 + wrapLines(x.text, w * 0.8 - 24) * 20 + (x.images && !x.pics ? 20 : 0) + (x.head ? 20 : 0),
  quote: (_chat, x, w) => CARD_CHROME + (x.clip ?? cardWordsH(x.text, w - CARD_INSETS)),
  agent: (_chat, x, w) => 14 + (x.clip ?? wrapLines(x.text, w) * 21),
  tools: (chat, x) => {
    if (chat.opened.has(x.id)) {
      const d = diffLines(x.steps);
      return 26 + x.steps.length * STEP_LINE_H + (d ? 6 + d * DIFF_H : 0);
    }
    const live = chat.liveLines(x)?.length;
    return 20 + (live ? 6 + live * 19 : 0);
  },
};

export function guessBare(chat, x) {
  const w = Math.min(chat.width, COLUMN) - 2 * chat.gutter();
  return Object.hasOwn(GUESS_PX, x.kind) ? GUESS_PX[x.kind](chat, x, w) : 60;
}

const OPENED_BY_PRESS = new Set(["tools", "brief"]);

export const sizeMethods = {
  key(x) {
    const open = OPENED_BY_PRESS.has(x.kind) && this.opened.has(x.id);
    const live = this.liveLines(x)?.length ?? 0;
    const shown = open && x.steps ? x.steps.filter((s) => this.results.get(s.id) != null).length : 0;
    return keyOf(x, { open, live, shown }) + newerLookPart(this, x);
  },

  guess(x) {
    return x.kind === "band" || x.kind === "gap" ? x.h : guessBare(this, x);
  },
};
