import { BAND_IN, ACT, ACT_ROW, GAP, QUIET_INK_INSET } from "./ui/look.js";

const QUIET_KINDS = new Set(["tools", "steppics", "brief", "worked", "toldmany", "toldone", "toldtext", "toldopen"]);
const NO_INSET = { top: 0, bottom: 0 };

const isBand = (row) => row?.kind === "band";
const isQuiet = (row) => QUIET_KINDS.has(row.kind) || (row.kind === "turn" && !row.blk);
const blockName = (row) => row.blk ?? (isQuiet(row) ? "quiet" : row.id);
const inkInset = (row) => (isQuiet(row) ? QUIET_INK_INSET : NO_INSET);

function inBlocks(rows) {
  const blocks = [];
  let name;
  for (const row of rows) {
    if (blocks.length === 0 || blockName(row) !== name) blocks.push([]);
    name = blockName(row);
    blocks.at(-1).push(row);
  }
  return blocks;
}

function bandRow(row) {
  row.bar.box = { top: BAND_IN, h: ACT };
  return { ...row, h: ACT_ROW };
}

function withEdges(row, i, block) {
  if (isBand(row)) return bandRow(row);
  const top0 = i === 0, bot0 = i === block.length - 1 || isBand(block[i + 1]);
  return top0 || bot0 ? { ...row, top0, bot0 } : row;
}

function gapBetween(above, below) {
  const ownRoom = isBand(above) ? 0 : inkInset(above).bottom;
  return { kind: "gap", id: `g:${above.id}`, h: Math.max(0, GAP - ownRoom - inkInset(below).top) };
}

export function spaced(rows) {
  const blocks = inBlocks(rows);
  return blocks.flatMap((block, i) => {
    const below = blocks[i + 1];
    return [...block.map(withEdges), ...(below ? [gapBetween(block.at(-1), below[0])] : [])];
  });
}
