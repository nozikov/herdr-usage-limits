import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { say } from "../phrases.js";
import { askAge, askState, isLift, liftUnder } from "../asks.js";
import { askedState, goesToSession, isHeld, isWorking } from "../talks.js";
import { ownAnswerKey } from "../chat/asks.js";
import { BOTH_REASONS, cardRoom, stripRoom } from "../asks-room.js";
import { designPx } from "../zoom.js";
import { BTN, chevron, rBox, tint } from "./look.js";
import { led } from "./led.js";
import { button } from "./question-form.js";
import { BAR_ROOM, scrollBox } from "./scroll-box.js";

const ITEM_GAP = 4, ITEM_PX = 10, ACTS_GAP = 6;
const OPEN_PY = 4, FIRST_LINE_BESIDE_BUTTON = 4;
const OWN_MIN_W = 180, OWN_ROW_MIN_W = 270, WHY_MAX_W = 620;
const SHORT_OPTION = 32, FEW_OPTIONS = 3;
const HEIGHT_NOISE = 0.5;

function headNote(T, { asks, folded, fresh, now }) {
  if (!folded) return T.foldForm.toLowerCase();
  if (fresh) return say(T, "asks.new", { name: fresh.session?.name ?? fresh.text });
  return say(T, "asks.oldest", { age: askAge(T, now - asks[0].at) });
}

function head(chat, tk, shown) {
  const c = tk.color, T = tk.text;
  return h_flex().id("pb-asks-head").w_full().h(tk.size.row).flex_none().px(12).gap(8).items_center().rounded(rBox(tk)).cursor_pointer().hover((s) => s.opacity(0.88))
    .on_click((_e, cx) => { cx.stop_propagation(); chat.foldAsks(!shown.folded); cx.notify(); })
    .child(led(c.wait))
    .child(div().flex_none().text_size(13).font_weight(600).text_color(c.fg).child(say(T, "asks.title", { n: shown.asks.length })))
    .child(div().flex_1().min_w(0).text_right().truncate().text_size(12).text_color(c.fg3).child(headNote(T, shown)))
    .child(svg(chevron(!shown.folded)).size(tk.size.icon).flex_none().text_color(c.fg3));
}

function under(tk, ask, { state, now, talk, open }) {
  const c = tk.color, T = tk.text;
  if (state) return div().w_full().truncate().text_size(12).text_color(state.failed ? c.wait : c.fg3).child(state.words);
  if (isLift(ask)) return div().w_full().when(!open, (el) => el.truncate()).text_size(12).text_color(c.fg3).child(liftUnder(T, ask, now));
  return div().w_full().when(!open, (el) => el.truncate()).text_size(12).text_color(c.fg3).child([ask.session?.name, askAge(T, now - ask.at), askedState(T, talk)].filter(Boolean).join(" · "));
}

const measured = (chat, id, part, el) => el.on_size_change(({ height }, cx) => {
  const seen = chat.askSizes.get(id) ?? {}, now = designPx(height);
  if (Math.abs((seen[part] ?? 0) - now) <= HEIGHT_NOISE) return;
  chat.askSizes.set(id, { ...seen, [part]: now });
  cx.notify();
});

function askLine(chat, tk, ask, { shown, state, talk }) {
  const c = tk.color;
  const open = shown.opened === ask.id;
  return h_flex().id(`pb-ask-${ask.id}`).w_full().px(ITEM_PX).gap(ITEM_PX).cursor_pointer().rounded(tk.size.r).hover((s) => s.opacity(0.88))
    .when(!open, (el) => el.h(tk.size.row2).items_center())
    .when(open, (el) => el.min_h(tk.size.row2).py(OPEN_PY).items_start())
    .on_click((_e, cx) => { cx.stop_propagation(); chat.chooseAsk(ask.id, shown.opened); cx.notify(); })
    .child(v_flex().flex_1().min_w(0).when(open, (el) => el.pt(FIRST_LINE_BESIDE_BUTTON))
      .child(div().w_full().when(!open, (el) => el.truncate()).text_size(13).font_weight(600).text_color(c.fg).child(ask.text))
      .child(under(tk, ask, { state, now: shown.now, talk, open })))
    .when(!open && !ask.answer, (el) => el.child(button(`pb-ask-reply-${ask.id}`, tk.text["asks.reply"], { kind: "plain", onClick: () => chat.chooseAsk(ask.id, shown.opened) }, tk)))
    .when(Boolean(ask.session) && ask.session.address !== chat.addr, (el) => el.child(button(`pb-ask-open-${ask.id}`, tk.text["asks.open"], { kind: "ghost", onClick: () => chat.openAskedSession(ask) }, tk)));
}

const actsRow = (children) => h_flex().w_full().flex_wrap().gap(ACTS_GAP).items_center().children(children);

const ownField = (tk, ask, input) => h_flex().flex_1().min_w(OWN_MIN_W).h(BTN).px(ITEM_PX).items_center().rounded(tk.size.r).bg(tk.color.raise)
  .child(input ? Input.new(input).flex_1().min_w(0).text_size(12).text_color(tk.color.fg)
    : div().flex_1().min_w(0).truncate().text_size(12).text_color(tk.color.fg3).child(tk.text[ownAnswerKey(ask)]));

const wordy = ({ options }) => options.length > FEW_OPTIONS || options.some((o) => o.length > SHORT_OPTION);

const liftActs = (chat, tk, ask) => actsRow(["lift", "keep"].map((action, i) => button(`pb-ask-${action}-${ask.id}`, tk.text[`asks.${action}`],
  { kind: i ? "plain" : "primary", onClick: (_e, cx) => chat.settleLift(action, ask, cx) }, tk)));

function answers(chat, tk, ask, { shown, room }) {
  if (isLift(ask)) return liftActs(chat, tk, ask);
  const ready = ask.options.map((o, i) => button(`pb-ask-${ask.id}-${i}`, o, { kind: i ? "plain" : "primary", wraps: true, onClick: (_e, cx) => chat.answerOwner(ask.id, o, cx) }, tk));
  const own = [ownField(tk, ask, shown.input),
    button(`pb-ask-drop-${ask.id}`, tk.text.remove, { kind: "ghost", onClick: (_e, cx) => chat.tellVerdict("dismiss", ask.id, "", cx) }, tk)];
  if (!wordy(ask)) return actsRow([...ready, h_flex().flex_1().min_w(OWN_ROW_MIN_W).gap(ACTS_GAP).items_center().children(own)]);
  return v_flex().w_full().gap(ACTS_GAP).child(scrollBox(`pb-ask-options-${ask.id}`, room.options, actsRow(ready).pr(BAR_ROOM)))
    .child(measured(chat, ask.id, "own", actsRow(own)));
}

function resend(chat, tk, ask, state) {
  const T = tk.text;
  const back = button(`pb-ask-back-${ask.id}`, T["asks.back"], { kind: "ghost", onClick: (_e, cx) => chat.tellVerdict("back", ask.id, "", cx) }, tk);
  if (!state.failed && !state.held) return actsRow([back]);
  return actsRow([button(`pb-ask-again-${ask.id}`, T.sendNow, { kind: "primary", onClick: (_e, cx) => chat.answerOwner(ask.id, state.text, cx) }, tk), back]);
}

const saidLine = (tk, state) => div().w_full().text_size(13).text_color(tk.color.fg).child(say(tk.text, "asks.yours", { text: state.text }));

const reason = (tk, { label, text, ink }) => div().w_full().max_w(WHY_MAX_W).text_size(13).text_color(ink)
  .child(div().text_size(12).text_color(tk.color.fg3).child(label)).child(text);

const liftReasons = (tk, { lift, why }) => [
  reason(tk, { label: tk.text["asks.yourReason"], text: lift.reason || tk.text["card.noReason"], ink: tk.color.fg2 }),
  reason(tk, { label: tk.text["asks.coordinatorWhy"], text: why, ink: tk.color.fg }),
];

function textToRead(tk, ask, state) {
  if (isLift(ask)) return liftReasons(tk, ask);
  const why = ask.why ? [div().max_w(WHY_MAX_W).text_size(13).text_color(tk.color.fg2).child(ask.why)] : [];
  return (state?.failed || state?.held) && state.text ? [...why, saidLine(tk, state)] : why;
}

function details(chat, tk, ask, { shown, state, room }) {
  const text = textToRead(tk, ask, state);
  const acts = ask.answer && state ? resend(chat, tk, ask, state) : answers(chat, tk, ask, { shown, room });
  return v_flex().w_full().flex_none().pb(ITEM_PX).gap(8)
    .when(text.length > 0, (el) => el.child(scrollBox(`pb-ask-text-${ask.id}`, room.text,
      div().child(measured(chat, ask.id, "text", v_flex().w_full().px(ITEM_PX).gap(8).children(text))))))
    .child(measured(chat, ask.id, "acts", v_flex().w_full().px(ITEM_PX).child(acts)));
}

function item(chat, tk, ask, { shown, room }) {
  const talk = chat.talkAsked(ask), itsTurn = goesToSession(ask) ? Boolean(talk && isWorking(talk)) : chat.busy() === "working";
  const state = askState(tk.text, ask, shown.posted(ask), { busy: itsTurn, asleep: talk?.asleep, held: isHeld(talk, ask) });
  return v_flex().flex_none().mx(ITEM_GAP).mb(ITEM_GAP).rounded(tk.size.r).bg(tk.color.panel)
    .child(room ? measured(chat, ask.id, "line", askLine(chat, tk, ask, { shown, state, talk })) : askLine(chat, tk, ask, { shown, state, talk }))
    .when(Boolean(room), (el) => el.child(details(chat, tk, ask, { shown, state, room })));
}

function listed(chat, tk, asks, { shown, id, most }) {
  return asks.length ? [scrollBox(id, most, v_flex().children(asks.map((ask) => item(chat, tk, ask, { shown }))))] : [];
}

function questions(chat, tk, shown) {
  const { asks, opened } = shown, at = asks.findIndex((ask) => ask.id === opened);
  if (at < 0) return listed(chat, tk, asks, { shown, id: "pb-asks-list", most: stripRoom(chat.height) });
  const before = asks.slice(0, at), after = asks.slice(at + 1), { text, ...sizes } = chat.askSizes.get(opened) ?? {};
  const room = cardRoom({ height: chat.height, row: tk.size.row2, ...sizes, text: asks[at].why || asks[at].answer ? text : 0, ...(isLift(asks[at]) ? { least: BOTH_REASONS } : {}), before: before.length, after: after.length });
  return [...listed(chat, tk, before, { shown, id: "pb-asks-before", most: room.before }),
    item(chat, tk, asks[at], { shown, room }),
    ...listed(chat, tk, after, { shown, id: "pb-asks-after", most: room.after })];
}

export function asksStrip(chat, tk, cx) {
  const shown = chat.asksShown(cx);
  if (!shown) return null;
  return v_flex().id("pb-asks").flex_none().w_full().mb(8).rounded(rBox(tk)).bg(tint(tk).wait)
    .child(head(chat, tk, shown))
    .when(!shown.folded, (el) => el.children(questions(chat, tk, shown)));
}
