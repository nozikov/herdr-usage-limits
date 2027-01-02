import { terminals } from "../live.js";
import { workFolds, answersOf } from "../turns.js";
import { turnEnds } from "../conversation.js";
import { lettersOf, letterGroups } from "../letters.js";
import { answeredHead } from "../ui/letters.js";
import { reportRows } from "./letter-cards.js";
import { onlyThought } from "../work-summary.js";
import { say, turnLine, quotePrefix } from "../phrases.js";
import { dayLabel, dayOf } from "../days.js";
import { spaced } from "../spacing.js";
import { partsOf } from "./parts.js";
import { foldMethods } from "./folds.js";
import { FileRows } from "./file-rows.js";
import { PictureRows, withoutPaths } from "./picture-rows.js";
import { sentRows } from "./sent-rows.js";
import { ToldRows, gotFrom } from "./told.js";
import { passedOn } from "../passed-on.js";
import { quietPictures } from "../pictures.js";

const LIVE_STEPS = 4;

const loading = () => ({ kind: "loading", id: "loading" });
const isEpochMs = (at) => at > 1e12;

function foldsOf({ chat, items }) {
  const first = new Map(), hidden = new Map(), last = new Set();
  if (chat.side) return { first, hidden, last };
  for (const f of workFolds(items, chat.lastTurnOpen())) {
    first.set(f.first, f);
    last.add(f.last);
    for (const id of f.hidden) hidden.set(id, f);
  }
  return { first, hidden, last };
}

function withBand(rows, x, side, acts) {
  const bar = { id: `b:${x.id}`, of: x.id, text: x.text, side, at: x.at, acts };
  return [...rows.slice(0, -1), { ...rows.at(-1), bar }, { kind: "band", id: `ab:${x.id}`, bar }];
}

class RowList {
  constructor(chat) {
    this.chat = chat;
    this.out = [];
    this.T = chat.tk.text;
    const { conv, tail } = chat.shownPart();
    this.items = conv?.items ?? [];
    this.start = tail?.start;
    this.working = !chat.far && chat.busy() === "working";
    this.ends = turnEnds(conv, chat.shownStatus());
    this.folds = foldsOf(this);
    this.lasts = answersOf(this.items, !chat.far && chat.lastTurnOpen());
    this.newestDay = -1;
    this.now = new Date();
    this.pictures = new PictureRows(chat);
    this.told = new ToldRows(chat);
    this.files = new FileRows(chat, this.pictures);
    this.quoted = chat.side ? quotePrefix(this.T, chat.branch?.quote) : "";
  }

  ownWords(x) {
    const at = this.quoted && String(x.text ?? "").startsWith(this.quoted) ? this.quoted.length : 0;
    return at ? { ...x, text: x.text.slice(at) } : x;
  }

  head() {
    const { chat, out } = this;
    if (chat.side) {
      if (chat.tail.start && chat.sideCut == null) out.push(loading());
      return;
    }
    if (this.start === 0 && this.items.length) out.push({ kind: "top", id: "top" });
    else if (this.start) out.push(loading());
  }

  dated(at) {
    const day = isEpochMs(at) && !this.chat.side ? dayOf(at) : -1;
    if (day <= this.newestDay) return;
    this.newestDay = day;
    this.out.push({ kind: "day", id: `day:${day}`, text: dayLabel(at, this.now, this.T) });
  }

  foot({ id, kind }) {
    const { chat, out, T } = this, end = this.ends.get(id);
    if (!end || chat.side || this.folds.last.has(id)) return;
    const side = kind === "user" ? "user" : "agent";
    out.push({ kind: "turn", id: `turn:${id}`, text: turnLine(end.ms, end.tokens, T, chat.tk.lang), blk: out.at(-1)?.blk, side });
  }

  block(blk, rows) {
    for (const row of rows) this.out.push({ ...row, blk });
  }

  brief(x) {
    this.out.push({ kind: "brief", id: x.id, label: say(this.T, "from", { name: this.chat.sender(x.from) }), text: x.text });
  }

  passed(x, { by, text }) {
    this.out.push({ kind: "brief", id: x.id, label: gotFrom(this.chat.tk, by), text });
  }

  letters(x, letters) {
    this.block(x.id, letterGroups(letters).flatMap((group, i) => {
      const id = i ? `${x.id}:l${i}` : x.id;
      if (group.list) return reportRows(this.chat, id, group.list, x.at);
      return [{ kind: "user", id, head: answeredHead(group), text: group.text, at: x.at }];
    }));
  }

  own(x) {
    const passed = passedOn(x.text);
    if (passed) { this.passed(x, passed); return; }
    const letters = lettersOf(x);
    if (letters) this.letters(x, letters);
    else this.user(this.ownWords(x));
  }

  user(x) {
    const pics = this.pictures.ownRows(x);
    const said = pics.length ? { ...x, text: withoutPaths(x.text), pics: true } : x;
    this.block(x.id, x.text ? withBand([...pics, said], x, "user", ["copy"]) : [...pics, said]);
  }

  part(x, part, n, clip) {
    const named = (letter) => `${x.id}:${letter}${n}`, { text, lang, code } = part;
    switch (part.type) {
      case "md": return this.files.words(part, { kind: "agent", id: named(""), text, clip });
      case "quote": return this.files.words(part, { kind: "quote", id: named("q"), text, clip });
      case "pics": return this.pictures.saidRows(x, part.refs, named("p"));
      case "diagram": return [{ kind: "diagramhead", id: named("h"), of: named("d"), code }, { kind: "diagram", id: named("d"), code, clip }];
      default: return [{ kind: "codehead", id: named("h"), lang, code }, { kind: "code", id: named("c"), lang, code, clip }];
    }
  }

  parts(x, parts, fold) {
    const clipOf = (n) => (n === fold?.last ? fold.clip : undefined);
    const [only] = parts;
    if (parts.length === 1 && only.type === "md") {
      const clip = clipOf(0);
      return this.files.words(only, only.text === x.text && !clip ? x : { ...x, text: only.text, ...(clip ? { clip } : {}) });
    }
    const shown = fold ? parts.slice(0, fold.last + 1) : parts;
    return shown.flatMap((part, n) => this.part(x, part, n, clipOf(n)));
  }

  agentActs() {
    if (this.chat.side) return ["copy", "idea", "main"];
    return this.chat.canBranch ? ["copy", "quote", "branch"] : ["copy", "quote"];
  }

  agent(x, i) {
    const { parts } = partsOf(x), fold = this.chat.foldOf(x, parts);
    this.files.answer(x, parts);
    const rows = this.parts(x, parts, fold);
    if (fold) rows.push({ kind: "fold", id: `fold:${x.id}`, of: x.id, open: fold.open });
    rows.push(...this.pictures.namedRows(x, parts, this.lasts.has(x.id)));
    if (!rows.length) rows.push(...this.pictures.placeOf(x));
    const stillWritten = this.working && i === this.items.length - 1;
    this.block(x.id, rows.length && !stillWritten ? withBand(rows, x, "agent", this.agentActs()) : rows);
  }

  sent(x) {
    const words = x.text ? [{ kind: "agent", id: x.id, text: quietPictures(x.text) }] : [];
    const rows = [...words, ...sentRows(this.chat, this.pictures, x)];
    this.pictures.sent.push(...x.files);
    this.block(x.id, rows.length ? rows : this.pictures.placeOf(x));
  }

  besideNote(i) {
    return Boolean(this.items[i - 1]?.note || this.items[i + 1]?.note);
  }

  steps(x, i) {
    if (onlyThought(x.steps) && this.besideNote(i)) return;
    this.out.push(x);
    if (this.chat.opened.has(x.id)) this.out.push(...this.pictures.stepRows(x));
  }

  worked(f) {
    const { chat, out, T } = this;
    if (f.hidden.has(chat.newAt)) this.news();
    const e = this.ends.get(f.last);
    const text = e ? say(T, "worked", { time: turnLine(e.ms, e.tokens, T, chat.tk.lang) }) : T["worked.plain"];
    out.push({ kind: "worked", id: f.id, text, open: chat.workOpen.has(f.id) });
  }

  news() {
    if (!this.out.some((r) => r.kind === "new")) this.out.push({ kind: "new", id: "new" });
  }

  isHidden(x) {
    const f = this.folds.first.get(x.id);
    if (f) this.worked(f);
    const within = this.folds.hidden.get(x.id);
    return Boolean(within) && !this.chat.workOpen.has(within.id);
  }

  list() {
    const { out } = this;
    this.head();
    if (this.start) this.told.skipBefore(this.items[0]?.at ?? 0);
    this.items.forEach((x, i) => {
      if (x.at) out.push(...this.told.until(x.at));
      this.dated(x.at);
      if (x.kind === "user") this.pictures.made = [];
      if (x.kind === "tools") this.pictures.collect(x.steps);
      if (this.isHidden(x)) return;
      if (this.chat.newAt != null && x.id === this.chat.newAt && !this.chat.side) this.news();
      if (x.kind === "user" && x.from) this.brief(x);
      else if (x.kind === "user") this.own(x);
      else if (x.kind === "agent") this.agent(x, i);
      else if (x.kind === "tools") this.steps(x, i);
      else if (x.kind === "sent") this.sent(x);
      else out.push(x);
      this.foot(x);
    });
    out.push(...this.told.until(Infinity));
    if (this.chat.far) out.push({ kind: "loading", id: "loading:later", later: true });
    if (out.length) out.push({ kind: "end", id: "end" });
    return spaced(out);
  }
}

export const rowMethods = {
  ...foldMethods,

  rows() {
    const list = new RowList(this), rows = list.list();
    this.pictureWants = list.pictures.wants;
    return rows;
  },

  toggleWork(row) {
    if (this.workOpen.has(row.id)) this.workOpen.delete(row.id);
    else { this.workOpen.add(row.id); this.pinned = false; }
  },

  openWorkOf(id) {
    const f = workFolds(this.shownPart().conv?.items ?? [], this.lastTurnOpen()).find((x) => x.hidden.has(id));
    if (f) this.workOpen.add(f.id);
  },

  sender(from) {
    const [address, name] = String(from ?? "").trim().split(/\s+(.*)/);
    if (name) return name;
    const onItsMachine = this.machine && address && !address.includes("/") ? `${this.machine}/${address}` : address;
    return terminals().find((terminal) => terminal.address === onItsMachine)?.name || this.tk.text.another;
  },

  liveLines(x) {
    const running = x.kind === "tools" && !x.card && this.busy() === "working" && this.conv?.items.at(-1)?.id === x.id;
    if (!running || this.opened.has(x.id)) return null;
    const lines = x.steps.flatMap((step) => (step.kind === "think" ? [] : step.lines));
    return lines.length ? lines.slice(-LIVE_STEPS) : null;
  },
};
