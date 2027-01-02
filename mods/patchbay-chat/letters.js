import { letterKey } from "./letter-key.js";
import { passedOn } from "./passed-on.js";

const REPORT = /^\[([^\n]+?) \/ ([^\n]+?)\] ([\s\S]+)$/;
const ANSWER = /^\[Owner's answer to q\d+(?: \/ ([^\n]+?))?\] ([^\n]+)\n([\s\S]+)$/;
const NOTICE = /^\[Patchbay\] ([\s\S]+)$/;
const STARTS_ONE = /\n\n(?=\[(?:Patchbay\]|Owner's answer to q\d|[^\n]+? \/ [^\n]+?\] ))/;
const AGAIN = "(Sent again: this may have reached you already.) ";
const NOT_LETTERS = null;

function reportIn(part, heading, text) {
  const again = text.startsWith(AGAIN);
  return { kind: "report", ...heading, again, text: again ? text.slice(AGAIN.length) : text, sent: again ? part.replace(AGAIN, "") : part };
}

function letterIn(part) {
  const answer = ANSWER.exec(part);
  if (answer) return { kind: "answer", name: answer[1] ?? null, question: answer[2], text: answer[3] };
  const notice = NOTICE.exec(part);
  if (notice) return reportIn(part, { name: "Patchbay", notice: true }, notice[1]);
  const report = REPORT.exec(part);
  return report ? reportIn(part, { project: report[1], name: report[2] }, report[3]) : null;
}

export function keyOfLetter(letter) {
  letter.key ??= letterKey(letter.sent);
  return letter.key;
}

export function lettersIn(text) {
  const words = String(text ?? "").trim();
  if (!words.startsWith("[") || passedOn(words)) return NOT_LETTERS;
  const letters = words.split(STARTS_ONE).map(letterIn);
  return letters.every(Boolean) ? letters : NOT_LETTERS;
}

const read = new WeakMap();

export function lettersOf(item) {
  if (read.get(item)?.text !== item.text) read.set(item, { text: item.text, letters: lettersIn(item.text) });
  return read.get(item).letters;
}

export function letterGroups(letters) {
  const groups = [];
  for (const letter of letters) {
    const last = groups.at(-1);
    if (letter.kind === "report" && last?.kind === "report") last.list.push(letter);
    else groups.push(letter.kind === "report" ? { kind: "report", list: [letter] } : letter);
  }
  return groups;
}

export const onlyReports = (text) => Boolean(lettersIn(text)?.every((l) => l.kind === "report"));
