import { isHeld } from "../lib/hold.js";

const turn = () => new Promise((resolve) => setImmediate(resolve));
const isFileWork = (name) => name.startsWith("FSReq") || name === "CloseReq" || name === "FileHandleCloseReq";
export const isDiskBusy = () => process.getActiveResourcesInfo().some(isFileWork);
export const turns = async (count) => { for (let i = 0; i < count; i += 1) await turn(); };

export async function diskAtRest(rounds) {
  for (let quiet = 0; quiet < rounds;) {
    await turn();
    quiet = isDiskBusy() ? 0 : quiet + 1;
  }
}

export function diskWatch() {
  let windows = [], hung = new Set();
  const isBusy = () => windows.some((view) => !hung.has(view) && isHeld(view, "write reports"));
  return {
    add(view) { windows.push(view); return view; },
    neverEnds(view) { hung.add(view); return new Promise(() => {}); },
    async atRest(rounds = 120) { do await diskAtRest(rounds); while (isBusy()); },
    forget() { windows = []; hung = new Set(); },
  };
}
