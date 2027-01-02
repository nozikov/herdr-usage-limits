import * as fs from "fs/promises";
import { exec } from "herdr";
import { PERMITS_FILE, PERMIT_FILES } from "../lib/coordinator-permits.js";
import { NOTES_ARCHIVE } from "../lib/notebook.js";

const WRITTEN_COPY = ".patchbay";
const KEPT = "kept ";
const CHANGED = "changed ";
const BEGAN = "began";

const SCRIPT = `set -e
dir=$1
notes=$2
notes_text=$3
permits=$4
shift 4
fresh=
trap '[ -z "$fresh" ] || rm -f "$fresh"' EXIT
put() {
  fresh=$1.patchbay-new
  printf '%s' "$2" > "$fresh"
  mv -f "$fresh" "$1"
  fresh=
}
[ -e "$dir" ] || echo ${BEGAN}
mkdir -p "$dir/${NOTES_ARCHIVE}"
notes_dir=\${notes%/*}
[ "$notes_dir" = "$notes" ] || mkdir -p "$dir/$notes_dir"
while [ "$#" -gt 0 ]; do
  name=$1
  text=$2
  shift 2
  case $name in */*) mkdir -p "$dir/\${name%/*}" ;; esac
  written=
  case " $permits " in *" $name "*) written=$name${WRITTEN_COPY} ;; esac
  if [ -n "$written" ] && [ -e "$dir/$name" ] && ! cmp -s "$dir/$name" "$dir/$written"; then
    printf '%s' "$text" | cmp -s - "$dir/$name" || { echo "${KEPT}$name"; continue; }
  fi
  if [ ! -e "$dir/$name" ]; then
    put "$dir/$name" "$text"
  elif ! printf '%s' "$text" | cmp -s - "$dir/$name"; then
    put "$dir/$name" "$text"
    echo "changed $name"
  fi
  [ -z "$written" ] || put "$dir/$written" "$text"
done
[ -e "$dir/$notes" ] || printf '%s' "$notes_text" > "$dir/$notes"`;

const namesAfter = (lines, mark) => lines.filter((line) => line.startsWith(mark)).map((line) => line.slice(mark.length));

function outcomeOf(r) {
  const stderr = String(r?.stderr ?? "").trim();
  const stdout = String(r?.stdout ?? "").trim();
  const lines = stdout.split("\n");
  const names = namesAfter(lines, CHANGED), kept = namesAfter(lines, KEPT);
  const changed = names.length ? { changed: names } : {};
  if (r?.code !== 0) return { ok: false, error: stderr || stdout || `exit ${r?.code}`, ...changed };
  return { ok: true, ...(kept.length ? { kept } : {}), ...(lines.includes(BEGAN) ? { began: true } : {}), ...changed };
}

export async function asksByItsList(folder) {
  try { return JSON.parse(await fs.readFile(`${folder}/${PERMITS_FILE}`, "utf8")).permissions.ask.length > 0; } catch { return false; }
}

export async function writeCoordinatorFiles(folder, files, notes) {
  const pairs = Object.entries(files).flat();
  try {
    const r = await exec("sh", ["-c", SCRIPT, "sh", folder, notes.path, notes.text, PERMIT_FILES.join(" "), ...pairs], { timeout: 10000 });
    return outcomeOf(r);
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}
