import { t } from "./i18n.js";
import en from "./locales/en.js";

const ON_NEED = "onNeed.";
const keysOf = (part) => Object.keys(en).filter((key) => key.startsWith(`${ON_NEED}${part}.`));
const KEYS = { told: keysOf("told"), asks: keysOf("asks") };

export const wordsOnNeed = (language, part) => Object.fromEntries(KEYS[part].map((key) => [key.slice(ON_NEED.length), t(language, key)]));
