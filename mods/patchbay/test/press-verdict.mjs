import { H } from "./stubs/ui.mjs";

const OWNER_VERDICTS = "patchbay.owner.verdicts";
let presses = 0;

export function pressInChat(press) {
  H.shared[OWNER_VERDICTS] = [...(H.shared[OWNER_VERDICTS] ?? []), { key: `p${presses += 1}`, world: "fw", at: Date.now(), ...press }];
}

export function pressVerdict(view, cx, press) {
  pressInChat(press);
  view.isRedrawn = true;
  view.verdictsTick(cx);
}
