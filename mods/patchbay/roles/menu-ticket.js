import { setShared, shared } from "herdr";
import { MENU_TICKET } from "./shared.js";

const RANDOM_BASE = 36;

export function menuTicket() {
  const ticket = `${Date.now()}-${Math.random().toString(RANDOM_BASE).slice(2)}`;
  setShared(MENU_TICKET, ticket);
  return { ticket };
}

export function propsOfOurMenu(given) {
  const isOurs = typeof given?.ticket === "string" && given.ticket === shared(MENU_TICKET);
  if (isOurs) setShared(MENU_TICKET, null);
  return isOurs ? given : {};
}
