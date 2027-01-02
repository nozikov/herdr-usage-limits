import { EN_WORDS } from "./en-words.js";
import { ON_NEED_WORDS } from "./en-words-on-need.js";
import { channelOf } from "./oklch.js";
import { DEFAULT_LINK_BROWSERS } from "./browser-list.js";

export const FALLBACK = Object.freeze({
  dark: true,
  lang: "en",
  color: Object.freeze({
    canvas: "#1a1b1e", panel: "#1e1f22", block: "#33353a", blockQuiet: "#9c9fa7", side: "#2b2d30", line: "#393b40", lineSoft: "#313338", raise: "#393b40",
    fg: "#dfe1e5", fg2: "#a3a6ae", fg3: "#8b8f97",
    acc: "#548af7", btn: "#316dea", accFg: "#ffffff", sel: "#2e436e",
    wait: "#f75464", run: "#f2c55c", done: "#5fad65", unread: "#5e95fa", star: "#ffcb2e",
  }),
  light: Object.freeze({
    warm: Object.freeze({
      canvas: "#e9e7dc", panel: "#fcfbf7", block: "#fcfbf7", blockQuiet: "#6c6b66", side: "#f2f0e7", line: "#e3e1d7", lineSoft: "#ebe9df", raise: "#ebe9df",
      fg: "#141413", fg2: "#5e5d59", fg3: "#6c6b66",
      acc: "#c96442", btn: "#ae5630", accFg: "#ffffff", sel: "#dcd8c8",
      wait: "#b53333", run: "#a8650a", done: "#3d7a3a", unread: "#2f6cb5", star: "#b57a00",
    }),
    neutral: Object.freeze({
      canvas: "#ededed", panel: "#ffffff", block: "#ffffff", blockQuiet: "#636363", side: "#f6f6f6", line: "#dfdfdf", lineSoft: "#e9e9e9", raise: "#ededed",
      fg: "#333333", fg2: "#525252", fg3: "#636363",
      acc: "#2266a4", btn: "#262626", accFg: "#ffffff", sel: "#dbdbdb",
      wait: "#a30014", run: "#a04600", done: "#00703e", unread: "#2266a4", star: "#b57a00",
    }),
  }),
  size: Object.freeze({ row: 30, row2: 46, dense: 24, head: 36, status: 24, sidebar: 288, icon: 16, glyph: 14, pad: 20, r: 8, rBox: 10, led: 8, live: 20, tile: 28, tileR: 7 }),
  text: EN_WORDS,
  view: Object.freeze({
    terminal: "Terminal",
    chat: "Chat",
    hint: "Terminal or chat · ⌘J",
    noAgent: "No agent in this tab: no chat",
    needsYou: "Needs you",
    shell: "shell",
  }),
});

const WASH_ALPHA_14_PERCENT = "24";
const washOf = (hex) => `${hex}${WASH_ALPHA_14_PERCENT}`;

const obj = (v) => (v && typeof v === "object" ? v : {});

const NEUTRAL_THEME = "patchbay-light-neutral";
const lightOf = (host) => (host.theme_light === NEUTRAL_THEME ? FALLBACK.light.neutral : FALLBACK.light.warm);
export const hostUi = (host) => (host?.dark === false ? { dark: false, color: lightOf(host) } : null);

export function uiOf(published) {
  const p = obj(published);
  const pc = obj(p.color);
  const color = { ...FALLBACK.color, ...pc, btn: pc.btn ?? pc.acc ?? FALLBACK.color.btn };
  const dark = typeof p.dark === "boolean" ? p.dark : FALLBACK.dark;
  return {
    dark,
    lang: typeof p.lang === "string" ? p.lang : FALLBACK.lang,
    color,
    tint: { wait: washOf(color.wait), run: washOf(color.run), ...obj(p.tint) },
    size: { ...FALLBACK.size, ...obj(p.size) },
    links: Array.isArray(p.links) ? p.links : DEFAULT_LINK_BROWSERS,
    channel: channelOf(dark),
    worlds: Array.isArray(p.worlds) ? p.worlds : [],
    text: { ...ON_NEED_WORDS, ...FALLBACK.text, ...obj(obj(p.text).chat) },
    view: { ...FALLBACK.view, ...obj(obj(p.text).view) },
  };
}

export const worded = (ui, ...parts) => ({ ...ui, text: Object.assign({ ...ui.text }, ...parts.map(obj)) });
