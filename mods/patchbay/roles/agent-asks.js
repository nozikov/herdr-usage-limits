import { shared, watchFolder } from "herdr";
import { terminals } from "./now.js";
import { asksDir, makeAskFolders, askNames, readAsk, takeAsk, writeAnswer, removeOldAnswers, readTasks, readIdeas, askingTerminal } from "../io.js";
import { staleBoot, isStale } from "../lib/jump.js";
import { stateSummary } from "../lib/state-summary.js";
import { oneLine } from "../lib/state-lines.js";
import { neverFetched } from "../lib/tasks-store.js";
import { buildBoard, repoIndex, COLUMNS } from "../lib/tasks.js";
import { epicSessions } from "../lib/epics-share.js";
import { SESSIONS_BOARD, ROWS } from "./shared.js";
import { mayRun } from "./queue-lease.js";
import { missedFor } from "./reports-missed.js";
import { REPORT_RETRY_MS } from "../lib/coordinator-report.js";

const ASK_POLL_MS = 1000;
export const ASK_POLL_WATCHED_MS = 3000;
const ASK_RUN_ABANDONED_MS = 30000;
const ASK_METHODS = new Map([["state", "stateAnswer"], ["start", "startAnswer"], ["report", "reportAnswer"], ["close", "closeAnswer"], ["unblock", "unblockAnswer"], ["wake", "wakeAnswer"], ["tell", "tellAnswer"],
  ["question", "questionAnswer"], ["idea", "ideaAnswer"]]);
export const ANSWER_LATER = Symbol("answer-later");
export const NOT_LISTED = "Patchbay has not listed the sessions yet; try again in a few seconds.";

function taskBoard(view, snap, now) {
  if (!snap || neverFetched(snap)) return null;
  const published = shared(ROWS), config = view.config;
  const sessions = epicSessions(isStale(published, view.keysStart) ? [] : published.rows);
  return buildBoard(snap, { config, index: repoIndex(config, snap.remotes.map), sessions, now, world: null, expanded: new Set(COLUMNS) });
}

const NEEDS_THE_QUEUE = new Set(["start", "wake", "tell"]);
const isForOther = (view, ask) => NEEDS_THE_QUEUE.has(ask?.kind) && ask.until >= Date.now() && !mayRun(view);

async function answerFiles(view, cx) {
  for (const name of await askNames()) {
    const ask = await readAsk(name);
    if (isForOther(view, ask)) continue;
    if (!await takeAsk(name)) continue;
    if (!ask || !Number.isFinite(ask.until) || ask.until < Date.now()) continue;
    const answer = await view.agentAnswer(ask, cx, name);
    if (answer !== ANSWER_LATER) await writeAnswer(name, answer);
  }
  await removeOldAnswers(Date.now());
}

async function answerRun(view, cx) {
  do {
    view.agentAsksRunAt = Date.now();
    view.agentAsksAgain = false;
    try { await answerFiles(view, cx); } catch {}
  } while (view.agentAsksAgain);
}

function pollAsks(view, cx, every) {
  cx.timer.every(every, (cx) => {
    if (view.agentAsksBusy()) return;
    cx.spawn(async (cx) => { await view.answerAgentAsks(cx); });
  });
}

export const agentAsksMethods = {
  initAgentAsks(cx) {
    this.agentAsksRun = null;
    this.agentAsksRunAt = 0;
    this.agentAsksAgain = false;
    this.initQueue();
    this.lastStartAt = 0;
    this.initReports();
    this.initVerdicts();
    cx.timer.every(REPORT_RETRY_MS, (cx) => this.reportsTick(cx));
    cx.spawn(async (cx) => {
      await makeAskFolders();
      await this.loadQueue();
      await this.takeReportsFromDisk();
      await this.answerAgentAsks(cx);
      for (;;) {
        try { await watchFolder(asksDir()); } catch { pollAsks(this, cx, ASK_POLL_MS); return; }
        await cx.sleep(0);
        cx.spawn(async (cx) => { await this.answerAgentAsks(cx); });
      }
    });
    pollAsks(this, cx, ASK_POLL_WATCHED_MS);
  },

  agentAsksBusy() {
    return Boolean(this.agentAsksRun && Date.now() - this.agentAsksRunAt < ASK_RUN_ABANDONED_MS);
  },

  answerAgentAsks(cx) {
    const age = Date.now() - this.agentAsksRunAt;
    if (this.agentAsksBusy()) { this.agentAsksAgain = true; return null; }
    if (this.agentAsksRun) console.log(`patchbay: agent asks: answer run abandoned after ${Math.round(age / 1000)} s`);
    const run = answerRun(this, cx).finally(() => { if (this.agentAsksRun === run) this.agentAsksRun = null; });
    this.agentAsksRun = run;
    return run;
  },

  async agentAnswer(ask, cx, name) {
    try {
      const terminal = await askingTerminal(ask, terminals());
      const method = ASK_METHODS.get(ask.kind);
      return method ? await this[method]({ ...ask, terminal }, cx, name) : { ok: false, error: `Unknown ask "${oneLine(String(ask.kind))}".` };
    } catch (e) {
      return { ok: false, error: `Patchbay could not answer: ${oneLine(String(e?.message ?? e))}` };
    }
  },

  async stateAnswer(ask, cx) {
    const board = shared(SESSIONS_BOARD);
    if (!this.config || !Array.isArray(board?.cards) || staleBoot(board, this.keysStart)) return { ok: false, error: NOT_LISTED };
    const [snap, doc] = await Promise.all([readTasks(), readIdeas(), this.ownerAsksInTime(cx), this.queue || !mayRun(this) ? null : this.loadQueue()]);
    const now = Date.now();
    return stateSummary({ config: this.config, cards: board.cards, tasks: taskBoard(this, snap, now), ideas: doc.ideas,
      asker: { terminal: ask.terminal ?? null, cwd: ask.cwd ?? null }, project: ask.args?.project ?? null,
      allTasks: ask.args?.tasks === true, asksOf: (worldId) => this.ownerAskLines(worldId, now), missedOf: missedFor, queueOf: (worldId) => this.queueRows(worldId, board.cards, now), now });
  },
};
