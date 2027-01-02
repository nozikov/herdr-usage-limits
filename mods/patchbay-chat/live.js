import * as host from "herdr";
import { OWNER_ASKS, SESSIONS, TALKS, TOLD } from "./chat/shared.js";

const RENDER_TAKES_AT_MOST_MS = 250;
let render = null;

const drawing = () => render !== null && Date.now() < render.endsBy;

function sameThroughARender(read) {
  return () => {
    if (!drawing()) return read();
    if (!render.answers.has(read)) render.answers.set(read, read());
    return render.answers.get(read);
  };
}

export const agents = sameThroughARender(() => host.agents());
export const panes = sameThroughARender(() => host.panes());
export const terminals = sameThroughARender(() => host.terminals());
export const spaces = sameThroughARender(() => host.spaces());
export const sessionRows = sameThroughARender(() => host.shared(SESSIONS)?.rows ?? []);
export const ownerAsks = sameThroughARender(() => host.shared(OWNER_ASKS));

export const passedMessages = sameThroughARender(() => host.shared(TOLD));

export const worldTalks = sameThroughARender(() => host.shared(TALKS));

export function inRender(draw) {
  if (drawing()) return draw();
  render = { endsBy: Date.now() + RENDER_TAKES_AT_MOST_MS, answers: new Map() };
  try { return draw(); } finally { render = null; }
}
