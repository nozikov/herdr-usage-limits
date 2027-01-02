const RUN = Symbol.for("patchbay.run"), PRESSED = Symbol.for("patchbay.answers.pressed");

export const herdrRun = () => (globalThis[RUN] ??= `${Date.now()}-${Math.random()}`);

const pressed = () => (globalThis[PRESSED] ??= new Set());
const pressOf = (worldId, { id, at }) => `${worldId}/${id}/${at}`;

export const notePressed = (worldId, ask) => { pressed().add(pressOf(worldId, ask)); };
export const isPressedHere = ({ worldId, ask }) => pressed().has(pressOf(worldId, ask));
