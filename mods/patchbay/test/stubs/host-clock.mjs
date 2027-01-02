import { mock } from "node:test";
import { diskAtRest } from "../disk-at-rest.mjs";

export const HOST_TASK_LIMIT = 1024;
const STEP_MS = 100;
const TURNS = 6;
const settle = () => diskAtRest(TURNS);

export function hostClock() {
  const timers = [], sleeps = new Set(), failures = [];
  let outstanding = 0, peak = 0;

  const take = (what) => {
    if (outstanding >= HOST_TASK_LIMIT) throw new Error(`${what} exceeded the per-runtime outstanding host task limit of ${HOST_TASK_LIMIT}`);
    outstanding++;
    peak = Math.max(peak, outstanding);
    return () => { outstanding--; };
  };
  const guarded = (run) => { try { run(); } catch (e) { failures.push(e); } };

  const cx = {
    notify() {},
    sleep(ms = 0) {
      const free = take("cx.sleep(ms)");
      return new Promise((resolve) => sleeps.add({ at: Date.now() + ms, wake() { free(); resolve(); } }));
    },
    spawn(body) {
      const free = take("cx.spawn");
      Promise.resolve().then(() => body(cx)).catch((e) => failures.push(e)).finally(free);
    },
    timer: { every(ms, run) { timers.push({ ms, at: Date.now() + ms, run }); }, after() {} },
  };

  function wakeSleeps() {
    for (const s of [...sleeps]) if (s.at <= Date.now()) { sleeps.delete(s); s.wake(); }
  }

  function fireTimers() {
    for (const t of timers) if (t.at <= Date.now()) { t.at = Date.now() + t.ms; guarded(() => t.run(cx)); }
  }

  async function advance(ms, everyStep = () => {}) {
    for (let gone = 0; gone < ms; gone += STEP_MS) {
      mock.timers.tick(STEP_MS);
      everyStep();
      wakeSleeps();
      fireTimers();
      await settle();
    }
  }

  function takeEverythingLeft() {
    const frees = [];
    while (outstanding < HOST_TASK_LIMIT) frees.push(take("test"));
    return () => { for (const free of frees) free(); };
  }

  return { cx, advance, settle, takeEverythingLeft, failures, peak: () => peak };
}
