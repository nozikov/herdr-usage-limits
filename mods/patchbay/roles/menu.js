import { props, setShared, openOverlay, closeOverlay } from "herdr";
import { LISTS, MENU, isChoice, levelRows, stepItem, menuHeight, rowsHeight, menuOrigin } from "../lib/menu.js";
import { levelMenuView, sessionMenuView, moveMenuView } from "../ui/menu.js";
import { tok, MENU_ACT } from "./shared.js";
import { levelOf } from "../lib/priority.js";
import { knownId } from "../lib/session-id.js";
import { menuTicket, propsOfOurMenu } from "./menu-ticket.js";

const BEFORE_FIRST_ROW = -1;
const litIndex = (at) => (at === "back" ? BEFORE_FIRST_ROW : at);

const KEY_HANDLED = Symbol("handled"), KEY_LEFT_LIST = Symbol("left-list"), KEY_NOT_OURS = Symbol("not-ours");

function menuViewKey(view, e, cx) {
  const m = view.mn;
  const name = m.items[m.at];
  if (e.key === "down") m.at = stepItem(m.items, m.at, 1);
  else if (e.key === "up") m.at = stepItem(m.items, Math.max(m.at, 0), -1);
  else if (e.key === "enter" && !name) return KEY_NOT_OURS;
  else if (e.key === "enter" && !LISTS.has(name)) view.menuChoose(name, {}, cx);
  else if ((e.key === "enter" || e.key === "right") && LISTS.has(name)) { m.press = null; view.openList(name); }
  else return KEY_NOT_OURS;
  return KEY_HANDLED;
}

function moveViewKey(view, e, cx) {
  const m = view.mn;
  const at = litIndex(m.at);
  if (e.key === "down") m.at = view.moveAt(m.rows, at + 1, 1);
  else if (e.key === "up") m.at = view.moveAt(m.rows, at - 1, -1);
  else if (e.key === "left" || (e.key === "enter" && m.at === "back")) { view.backToMenu(); cx.stop_propagation(); return KEY_LEFT_LIST; }
  else if (e.key === "enter") view.pickMove(m.rows[m.at]);
  else return KEY_NOT_OURS;
  return KEY_HANDLED;
}

export const menuCopyMethods = {
  initMenu(cx) {
    const p = propsOfOurMenu(props());
    const level = levelOf(p.level), given = Array.isArray(p.rows) ? p.rows : [];
    const rows = p.view === "priority" ? levelRows(level) : given;
    const items = Array.isArray(p.items) ? p.items : [];
    this.mn = { view: LISTS.has(p.view) ? p.view : "menu", level, given, kind: p.kind ?? "session", id: p.id ?? null, rows, items, lang: p.lang ?? "en",
      sessionId: typeof p.sessionId === "string" ? p.sessionId : null, copyId: knownId(p.copyId), update: p.update ?? null,
      dark: p.dark !== false, density: p.density, handle: cx.focus_handle(),
      at: LISTS.has(p.view) ? this.moveAt(rows, rows.findIndex((r) => r.checked), 0) : items.indexOf(p.lit), press: null,
      origin: p.origin ?? "pointer" };
    this.mn.handle.focus();
    cx.timer.after(0, () => this.mn.handle.focus());
  },

  moveAt(rows, i, step) {
    const n = rows.length;
    if (!n) return -1;
    for (let k = 0; k < n; k++) {
      const j = ((Math.max(i, 0) + k * (step || 1)) % n + n) % n;
      if (isChoice(rows[j])) return j;
    }
    return -1;
  },

  menuChoose(name, extra = {}, cx = null) {
    if (name === "copyId") {
      if (this.mn.copyId) cx?.write_to_clipboard(this.mn.copyId);
      closeOverlay(props().overlay);
      return;
    }
    const sid = this.mn.sessionId ? { sessionId: this.mn.sessionId } : {};
    setShared(MENU_ACT, { name, kind: this.mn.kind, id: this.mn.id, ...sid, ...extra, at: Date.now() });
    closeOverlay(props().overlay);
  },

  openList(name) {
    const m = this.mn, rows = name === "priority" ? levelRows(m.level) : m.rows;
    const own = props().overlay;
    const e = m.press;
    const rowH = tok(false, m.density).size.row;
    const row = e?.position ? { x: e.position.x - (e.local_position?.x ?? 0), y: e.position.y - (e.local_position?.y ?? 0) } : null;
    const origin = menuOrigin(row, m.items, name, rowH);
    openOverlay({ mod: "patchbay", kind: "popup", width: MENU.width, height: rowsHeight(rows, rowH), at: origin,
      props: { ...menuTicket(), role: "menu", view: name, kind: m.kind, id: m.id, level: m.level, ...(m.copyId ? { copyId: m.copyId } : {}), ...(m.update ? { update: m.update } : {}), rows: m.rows, items: m.items, origin, lang: m.lang, dark: m.dark, density: m.density } });
    closeOverlay(own);
  },

  backToMenu() {
    const m = this.mn;
    const own = props().overlay;
    openOverlay({ mod: "patchbay", kind: "popup", width: MENU.width, height: menuHeight(m.items, tok(false, m.density).size.row), at: m.origin,
      props: { ...menuTicket(), role: "menu", view: "menu", kind: m.kind, id: m.id, level: m.level, ...(m.copyId ? { copyId: m.copyId } : {}), ...(m.update ? { update: m.update } : {}), rows: m.given, items: m.items, lit: m.view, lang: m.lang, dark: m.dark, density: m.density } });
    closeOverlay(own);
  },

  pickMove(r) {
    if (!isChoice(r)) return;
    if (r.checked) { closeOverlay(props().overlay); return; }
    this.menuChoose(this.mn.view, r.kind === "level" ? { level: r.id } : { projectId: r.id });
  },

  menuKeys(e, cx) {
    if (e.key === "escape") closeOverlay(props().overlay);
    else {
      const outcome = this.mn.view === "menu" ? menuViewKey(this, e, cx) : moveViewKey(this, e, cx);
      if (outcome !== KEY_HANDLED) return;
    }
    cx.stop_propagation();
    cx.notify();
  },

  renderMenu() {
    const m = this.mn;
    const tk = tok(m.dark, m.density);
    const ui = { handle: m.handle, at: m.at };
    const onKeys = (e, cx) => this.menuKeys(e, cx);
    const pointerLights = (i, cx) => { if (m.at !== i) { m.at = i; cx.notify(); } };
    if (LISTS.has(m.view)) return (m.view === "move" ? moveMenuView : levelMenuView)(m.rows, ui, tk, m.lang, { over: pointerLights, back: () => this.backToMenu(), pick: (r) => this.pickMove(r), keys: onKeys });
    return sessionMenuView({ handle: m.handle, items: m.items, at: m.items[m.at], level: m.level, update: m.update }, tk, m.lang, {
      over: (name, cx) => pointerLights(m.items.indexOf(name), cx),
      pick: (name, cx) => this.menuChoose(name, {}, cx),
      press: (e) => { m.press = e; },
      list: (name) => this.openList(name),
      keys: onKeys,
    });
  },
};
