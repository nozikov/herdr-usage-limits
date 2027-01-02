import { setShared } from "../dom-stub.mjs";
import { both, text, tr, modImp, LANG, ago, publishedUi, measuredScene } from "./kit.mjs";
import { chatView } from "./chat.mjs";
import { user, asst } from "./chat-log.mjs";
import { CFG } from "./report-cards.mjs";

const D = text("borders"), { tell: TELL, session: SESSION, request: REQUEST } = D;
const { Conversation } = await modImp("patchbay-chat", "conversation.js");
const { tellText } = await modImp("patchbay", "lib/session-tell.js");
const { wordsOnNeed } = await modImp("patchbay", "lib/words-on-need.js");
const WORLD = CFG.worlds.find((world) => world.id === "fw"), COORDINATOR = tr("sidebar.coordinator");
const WIDTH = 760, NARROW = 460, RECORD_BYTES = 1000, SECOND = 1000, TOLD_AFTER = 20;
const say = (words, seconds) => asst(`b${seconds}`, seconds, [{ type: "text", text: words }], "end_turn");
const toldAt = (record) => Date.parse(record.timestamp) + TOLD_AFTER * SECOND;
const noteOf = (at) => ({ id, name, text: words, state, why }, i) => ({ key: id, at: at + i, text: words, state, why, to: { id, name, address: `t2${i}` } });

function chat(tk, dark, { records, name, coordinates, told = [], opened = [], waiting = [], asks = [], openedPassed = false, width = WIDTH, height }) {
  const c = chatView(tk, dark, { answered: true, width, lang: LANG });
  setShared("patchbay.ui", publishedUi(tk, dark, CFG));
  setShared("patchbay.sessions", { rows: [{ address: c.addr, id: "here", name, ...(coordinates ? { coordinates, world: WORLD.name } : {}) }] });
  setShared("patchbay.owner.asks", { worlds: { [WORLD.id]: asks }, words: wordsOnNeed(LANG, "asks") });
  setShared("patchbay.told", { waiting: [], changed: {}, words: wordsOnNeed(LANG, "told") });
  c.conv = new Conversation(c.kind);
  c.conv.feed(records.map((record, i) => ({ off: i * RECORD_BYTES, kind: "line", data: JSON.stringify(record) })));
  Object.assign(c, { height, toldNotes: told.map(noteOf(toldAt(records[0]))), toldWaiting: waiting });
  c.initAsks();
  if (asks.length) c.askChosen.set(WORLD.id, asks[0].id);
  for (const id of opened) c.opened.add(id);
  if (openedPassed) c.rows().filter((row) => row.kind === "brief").forEach((row) => c.opened.add(row.id));
  return c;
}

function scene(name, height, sample) {
  const width = sample.width ?? WIDTH;
  both(`borders_${name}`, { width, height, bg: (tk) => tk.color.panel, measure: "m0-" }, (tk, dark) => ({ about: D.about, note: D.notes[name],
    ...measuredScene((t, d) => chat(t, d, { ...sample, height }))(tk, dark) }));
}

const DAY_MINUTES = 1440, ASKED_MINUTES = 4, [MINE, OTHER] = [REQUEST.posters, D.question];
const lift = ({ reason, why, text: words }, days) => ({ id: "u1", text: words, why, options: [], at: ago(ASKED_MINUTES),
  lift: { parkedAt: ago(days * DAY_MINUTES), reason, project: "backend" }, session: { id: "s22", name: SESSION.title, address: "t22" } });
const other = { id: OTHER.id, text: OTHER.text, why: OTHER.why, options: OTHER.options, at: ago(1), session: { id: "s21", name: SESSION.title, address: "t21" } };
const lead = { name: COORDINATOR, coordinates: WORLD.id };
const asked = { ...lead, records: [user(0, D.lead.ask), say(D.lead.answer, 30)] };
scene("lift", 560, { ...asked, asks: [lift(MINE, 2), other] });
scene("lift-long", 760, { ...asked, width: NARROW, asks: [lift(REQUEST.long, 2), other] });

const STATES = [{}, {}, {}, { why: "draft" }, { why: "blocked" }], list = TELL.list.map((one, i) => ({ ...one, ...STATES[i] }));
const many = { ...lead, records: [user(0, TELL.ask), say(TELL.answer, 60)], told: list }, GROUP = `told:many:${list[0].id}`;
const ENDS = [["failed", "cancelled"], ["failed", "day"], ["unsure"], ["refused", "star"], ["refused", "asleep"]].map(([state, why], i) => ({ ...list[i], state, why }));
scene("told-many", 420, many);
scene("told-open", 540, { ...many, opened: [GROUP] });
scene("told-text", 720, { ...many, opened: [GROUP, `told:${list[0].id}`] });
scene("told-ends", 540, { ...many, told: ENDS, opened: [GROUP] });
scene("told-one", 360, { ...lead, records: [user(0, TELL.askOne), say(TELL.answerOne, 60)], told: [TELL.one] });

const passed = tellText({ card: { name: COORDINATOR, address: "t9" }, coordinator: true }, WORLD.name, list[0].text);
const got = { name: SESSION.title, records: [user(0, SESSION.ask), say(SESSION.answer, 30), user(60, passed), say(SESSION.then, 90)] };
scene("got", 460, got);
scene("got-open", 560, { ...got, openedPassed: true });

const waits = { name: D.failed.name, records: [user(0, SESSION.draftAsk), say(SESSION.draftAnswer, 30)] }, held = { key: "k1", by: null, text: D.failed.text, why: "draft" };
scene("waits", 380, { ...waits, waiting: [held] });
scene("waits-undo", 380, { ...waits, waiting: [{ ...held, cancelled: true }] });
