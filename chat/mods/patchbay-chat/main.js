import { View } from "gpui-kit";
import { exec, settings, shared } from "herdr";
import { inRender, ownerAsks } from "./live.js";
import { LOG } from "./log-script.js";
import { LogTail } from "./tail.js";
import { hostUi, uiOf, worded } from "./lib.js";
import { headerMethods } from "./ui/header.js";
import { noticeMethods } from "./ui/notices.js";
import { screenOf, screenEl, frame } from "./ui/frame.js";
import { overBoxMethods } from "./ui/over-box.js";
import { footerMethods } from "./ui/footer.js";
import { rowMethods } from "./chat/rows.js";
import { sizeMethods } from "./chat/row-size.js";
import { pressMethods } from "./chat/press.js";
import { sideActMethods } from "./chat/side-acts.js";
import { sideListMethods } from "./chat/side-list.js";
import { rowDrawMethods } from "./ui/row.js";
import { listMethods, listBody } from "./ui/list.js";
import { composerMethods } from "./chat/composer.js";
import { draftMethods } from "./chat/draft-swap.js";
import { sendMethods } from "./chat/send.js";
import { unsentMethods } from "./chat/unsent.js";
import { queueKeepMethods } from "./chat/queue-keep.js";
import { restartMethods } from "./chat/model-restart.js";
import { liveSwitchMethods } from "./chat/live-switch.js";
import { nothingKnownOf, targetMethods } from "./chat/target.js";
import { watchMethods } from "./chat/watch.js";
import { locateMethods } from "./chat/locate.js";
import { followMethods } from "./chat/follow.js";
import { KeptSessions, keptMethods } from "./chat/kept.js";
import { firstPageMethods } from "./chat/first-page.js";
import { questionFormMethods } from "./ui/question-form.js";
import { infoLineMethods } from "./ui/info-line.js";
import { placeMethods } from "./chat/place.js";
import { queueEditMethods } from "./chat/queue-edit.js";
import { answerMethods } from "./chat/answer.js";
import { stopMethods } from "./chat/stop.js";
import { diagramMethods } from "./chat/diagrams.js";
import { fileMethods } from "./chat/files.js";
import { linkMethods } from "./chat/links.js";
import { pictureMethods } from "./chat/pictures.js";
import { daemonMethods } from "./chat/daemon.js";
import { wholeMethods } from "./chat/whole.js";
import { farMethods } from "./chat/far.js";
import { navMethods } from "./chat/nav.js";
import { findMethods } from "./chat/find.js";
import { asksMethods } from "./chat/asks.js";
import { toldMethods } from "./chat/told.js";
import { talksMethods } from "./chat/talks.js";
import { earlyEnterMethods } from "./chat/early-enter.js";
import { silentMethods } from "./chat/silent-agent.js";
import { refusedMethods } from "./chat/refused.js";
import { letterCardMethods } from "./chat/letter-cards.js";
import { beatMethods } from "./chat/beat.js";
import { followWatchMethods } from "./chat/follow-watch.js";
import { stillView } from "./ui/led.js";

const KEYS_AT_START_MS = [300, 700];

class Chat extends View {
  init(own, cx) {
    this.initState();
    this.initList();
    this.initAsks();
    this.readProps(own);
    this.shown = this.isShown();
    cx.spawn((later) => this.follow(later));
    this.composerInit(cx);
    this.startBeat(cx);
    for (const ms of KEYS_AT_START_MS) cx.timer.after(ms, () => { if (this.keysAtStart()) this.takeKeys(); });
  }

  initState() {
    Object.assign(this, nothingKnownOf(null), { far: null, rs: null, dflts: {}, noSwitch: new Set(), kept: new KeptSessions(), tk: uiOf(null), wakeUp() {} });
    this.tail = new LogTail((asked) => exec("sh", ["-c", LOG, "log", ...asked], { on: this.machine }));
  }

  async close() {
    this.letAllRowsGo();
    this.scroll.release();
  }

  render(cx) {
    this.drawnSinceLook = true;
    this.beatOnRedraw();
    return inRender(() => this.draw(cx));
  }

  draw(cx) {
    this.tk = worded(uiOf(shared("patchbay.ui") ?? hostUi(settings())), ownerAsks()?.words);
    this.retarget(cx);
    this.toldNow(cx);
    const screen = screenOf(this), listed = screen === "list", rows = listed ? this.rows() : [];
    this.picturesSoon(cx, rows);
    return frame(this, this.tk, listed ? listBody(this, rows, this.tk) : screenEl(this, this.tk, screen), cx);
  }
}

export function mixIn(Cls, ...parts) {
  for (const part of parts) {
    for (const key of Object.keys(part)) {
      if (Object.hasOwn(Cls.prototype, key)) throw new Error(`mixIn: ${key} twice`);
      Object.defineProperty(Cls.prototype, key, { value: part[key], writable: true, configurable: true, enumerable: false });
    }
  }
}

mixIn(Chat, headerMethods, noticeMethods, overBoxMethods, footerMethods, rowMethods, sizeMethods, pressMethods, sideActMethods, sideListMethods, rowDrawMethods, listMethods, composerMethods, draftMethods,
  sendMethods, unsentMethods, queueKeepMethods, restartMethods, liveSwitchMethods, targetMethods, watchMethods, locateMethods, followMethods, questionFormMethods, infoLineMethods, placeMethods, diagramMethods,
  answerMethods, stopMethods, queueEditMethods, pictureMethods, fileMethods, linkMethods, daemonMethods, asksMethods, toldMethods, talksMethods, earlyEnterMethods, silentMethods, refusedMethods, letterCardMethods, beatMethods, followWatchMethods, keptMethods, firstPageMethods, wholeMethods, farMethods, navMethods, findMethods);

export default stillView(Chat);
