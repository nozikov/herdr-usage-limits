import * as fs from "fs/promises";
import { appHome } from "herdr";
import { passedMessages, sessionRows } from "../live.js";
import { say } from "../phrases.js";
import { worded } from "../lib.js";
import { toldIn } from "../passed-on.js";
import { postVerdict } from "./asks.js";

const NOT_IN_A_NAME = /[^\w.-]/g;
const notesOf = (id) => `${appHome()}/data/patchbay/told/${String(id).replace(NOT_IN_A_NAME, "_")}.json`;
const sessionHere = (chat) => sessionRows().find((row) => row.address === chat.addr)?.id ?? null;
const waitsHere = (chat, { to, address }) => (address ? address === chat.addr : to === sessionHere(chat));

export function gotFrom(ui, by) {
  const { text } = worded(ui, passedMessages()?.words);
  return by === null ? text["told.got"] : say(text, "told.gotBy", { name: by });
}

function toldBefore(notes, from, at) {
  let end = from;
  while (end < notes.length && notes[end].at < at) end += 1;
  return end;
}

export class ToldRows {
  constructor(chat) {
    this.chat = chat;
    this.notes = chat.side || chat.far ? [] : chat.toldNotes ?? [];
    this.from = 0;
  }

  skipBefore(at) {
    this.from = toldBefore(this.notes, this.from, at);
  }

  until(at) {
    const end = toldBefore(this.notes, this.from, at), list = this.notes.slice(this.from, end);
    this.from = end;
    return list.length ? this.rowsOf(list) : [];
  }

  one(note, isAlone) {
    const id = `told:${note.key}`, open = this.chat.opened.has(id);
    const row = { kind: "toldone", id, note, alone: isAlone, open };
    return open ? [row, { kind: "toldtext", id: `${id}:text`, text: note.text }, { kind: "toldopen", id: `${id}:open`, note }] : [row];
  }

  rowsOf(list) {
    if (list.length === 1) return this.one(list[0], true);
    const id = `told:many:${list[0].key}`, open = this.chat.opened.has(id);
    return [{ kind: "toldmany", id, list, open }, ...(open ? list.flatMap((note) => this.one(note, false)) : [])];
  }
}

export const toldMethods = {
  toldNow(cx) {
    if (this.side || this.shown === false) return;
    const told = passedMessages(), waiting = (told?.waiting ?? []).filter((one) => waitsHere(this, one)), now = JSON.stringify(waiting);
    this.tk = worded(this.tk, told?.words);
    this.toldNotesSoon(told?.changed ?? {}, cx);
    if (now !== (this.toldSeen ?? "[]")) Object.assign(this, { toldSeen: now, toldWaiting: waiting });
  },

  toldNotesSoon(changed, cx) {
    const id = sessionHere(this), stamp = `${id} ${changed[id] ?? ""}`;
    if (id === null || stamp === this.toldStamp) return;
    this.toldStamp = stamp;
    cx.spawn(async (cx) => {
      const notes = toldIn(await fs.readFile(notesOf(id), "utf8").catch(() => null));
      if (this.toldStamp !== stamp || (!notes.length && !this.toldNotes?.length)) return;
      this.toldNotes = notes;
      cx.notify();
    });
  },

  pressTold(action, { key }, cx) {
    postVerdict(null, { action, id: key, at: Date.now() });
    this.toldWaiting = this.toldWaiting.map((one) => (one.key === key ? { ...one, cancelled: action === "untell" } : one));
    cx.notify();
  },

  openTold({ to }) {
    this.openLetterSession({ session: { id: to.id, address: to.address ?? null, name: to.name } });
  },
};
