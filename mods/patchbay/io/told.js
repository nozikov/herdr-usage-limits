import * as fs from "fs/promises";
import { exec } from "herdr";
import { dataFile, makePrivateFolders, readText } from "./data.js";

const FOLDER = "told";
const KEPT_DAYS = 90;
const NOT_IN_A_NAME = /[^\w.-]/g;
const cleaning = { begun: false };
const fileOf = (id) => dataFile(`${FOLDER}/${String(id).replace(NOT_IN_A_NAME, "_")}.json`);

async function dropOldOnce() {
  if (cleaning.begun) return;
  cleaning.begun = true;
  await exec("find", [dataFile(FOLDER), "-type", "f", "-mtime", `+${KEPT_DAYS}`, "-delete"], { timeout: 5000 }).catch(() => null);
}

export const readTold = (id) => readText(fileOf(id));

export async function writeTold(id, text) {
  const path = fileOf(id), tmp = `${path}.tmp`;
  try {
    await makePrivateFolders(dataFile(FOLDER));
    await fs.writeFile(tmp, text);
    await exec("mv", [tmp, path], { timeout: 5000 });
  } catch (e) { console.log(`patchbay: what was passed on was not saved: ${e?.message ?? e}`); }
  await dropOldOnce();
}
