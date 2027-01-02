const SHARE = 0.4, LEAST = 160;
const AROUND_THE_STRIP = 180, HEAD = 30;
const ROW_GAP = 4, CARD_GAPS = 28;
const TEXT_TIGHT = 40, TEXT_LEAST = 60, TEXT_GOOD = 100, TEXT_UNKNOWN = TEXT_GOOD;
export const BOTH_REASONS = 120;
const PEEK = 28, OPTIONS_LEAST = 84;

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));

export const stripRoom = (height) => Math.max(LEAST, Math.round((height ?? 0) * SHARE));

function shareRows(room, before, after, least) {
  if (room >= before + after) return { before, after };
  const first = before ? clamp(Math.round((room * before) / (before + after)), Math.min(least, before), before) : 0;
  return { before: first, after: clamp(room - first, after ? Math.min(least, after) : 0, after) };
}

export function cardRoom({ height, row, line = row, acts = 0, own = 0, text = TEXT_UNKNOWN, least: textAim = TEXT_LEAST, before, after }) {
  const full = { before: before * (row + ROW_GAP), after: after * (row + ROW_GAP) }, sides = (before ? 1 : 0) + (after ? 1 : 0);
  const tallest = Math.max(LEAST, (height ?? 0) - AROUND_THE_STRIP) - HEAD - line - CARD_GAPS;
  const textLeast = Math.min(text, clamp(tallest - acts - sides * PEEK, TEXT_TIGHT, textAim));
  const options = Math.max(OPTIONS_LEAST, tallest - own - textLeast - sides * (row + ROW_GAP));
  const rigid = Math.min(acts, options + own);
  const least = sides ? clamp((tallest - rigid - textLeast) / sides, PEEK, row + ROW_GAP) : 0;
  const free = stripRoom(height) - line - rigid - CARD_GAPS;
  const rows = clamp(free - Math.min(text, Math.max(TEXT_GOOD, textAim)), sides * least, full.before + full.after);
  return { options, text: Math.max(textLeast, Math.round(free - rows)), ...shareRows(Math.round(rows), full.before, full.after, Math.round(least)) };
}
