import { WOKEN_MARK } from "./session-wake.js";
import { TOLD_MARK } from "./session-tell.js";
import { SLATE_BEGAN, SLATE_COMING, SLATE_NOT_YET } from "./clean-slate-texts.js";
import { PATCHBAY_MARK, START_TAIL, NO_WAIT } from "./coordinator-texts.js";

const PASTE_TAG = /<\/?pasted_content\b[^>]*>/g;
const NOTE_LINE = /<hc\b[^>]*\/>/g;
const NOTE = /<hc\b[^>]*>[\s\S]*?<\/hc>/g;
const SENDER_LINE = /^<hc\b[^>]*\bfrom="[^>]*\/>/;
const SENT_BY_OTHER = /<hc\b[^>]*\bfrom="[\s\S]*<\/hc>$/;
const SESSION_REPORT = /^\[[^\]\n]+ \/ [^\n]+?\] /;
const ANSWER_FROM_LIST = /(?:^|\n\n)\[Owner's answer to q\d+(?: \/ [^\n]+?)?\] /;
const INTERRUPTED = "[Request interrupted by user";
const SKILL_COMMAND = "<command-message>";
const PROGRAM_TAG = /^<[A-Za-z]/;

const typedByPatchbay = (text) => [PATCHBAY_MARK, SLATE_COMING, SLATE_NOT_YET, SLATE_BEGAN].some((start) => text.startsWith(start))
  || SESSION_REPORT.test(text) || (text.includes(START_TAIL) && text.endsWith(NO_WAIT));

const withoutWrap = (raw) => String(raw ?? "").replace(PASTE_TAG, "").trim();
export const isAnswerFromList = (raw) => ANSWER_FROM_LIST.test(withoutWrap(raw));

export function ownerWrote(raw) {
  const sent = withoutWrap(raw);
  if (SENDER_LINE.test(sent) || SENT_BY_OTHER.test(sent)) return false;
  const text = sent.replace(NOTE_LINE, "").replace(NOTE, "").trim();
  if (text.startsWith(WOKEN_MARK) || text.startsWith(TOLD_MARK)) return false;
  if (ANSWER_FROM_LIST.test(text)) return true;
  if (!text || text.startsWith(INTERRUPTED) || typedByPatchbay(text)) return false;
  return text.startsWith(SKILL_COMMAND) || !PROGRAM_TAG.test(text);
}

export const ownChatFact = ({ ownChatAt }) => (ownChatAt ? { ownChatAt } : {});

export function noteOwner(state, raw, at) {
  if (!Number.isFinite(at) || !ownerWrote(raw)) return;
  state.ownerAt = at;
  if (!isAnswerFromList(raw)) state.ownChatAt = at;
}
