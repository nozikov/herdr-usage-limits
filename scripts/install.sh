#!/bin/zsh
set -euo pipefail
setopt null_glob

check=1
secrets=0
for arg in "$@"; do
  case "$arg" in
    --no-check) check=0 ;;
    --with-secrets) secrets=1 ;;
    *) print -u2 "unknown argument: $arg"; exit 2 ;;
  esac
done

repo=${0:A:h:h}
home=${PATCHBAY_HOME-${HERDR_APP_HOME:-$HOME/.config/herdr-app}}
if [[ -z $home ]]; then
  print -u2 "PATCHBAY_HOME is set but empty"
  exit 1
fi
print "home: $home"
source "$repo/scripts/trial-home.sh"

need() {
  print -u2 "install stopped, nothing changed: $1"
  exit 1
}

require_programs() {
  command -v node > /dev/null || need "Patchbay needs Node.js 22.15 or newer (brew install node, or nodejs.org)."
  node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 15) ? 0 : 1)' ||
    need "Patchbay needs Node.js 22.15 or newer; this is $(node --version) (brew upgrade node, or nodejs.org)."
  git --version > /dev/null 2>&1 || need "Patchbay needs git (xcode-select --install)."
  [[ -n ${PATCHBAY_HOME-} || -d $home ]] || need "there is no $home: install the Herdr app (herdr.dev), start Herdr once, then run install again."
}
require_programs
command -v rg > /dev/null || print -u2 "note: ripgrep is not installed; history search and code jumps need it (brew install ripgrep)."

keys=1
check_owner_keys() {
  local rc=0
  node "$repo/scripts/keys.mjs" check "$home/keys.json" 2>/dev/null || rc=$?
  case $rc in
    0) ;;
    3) keys=0 ;;
    *)
      print -u2 "install stopped, nothing changed: $home/keys.json is not valid JSON (or node failed, exit $rc)."
      node "$repo/scripts/keys.mjs" check "$home/keys.json" || true
      print -u2 "Fix the file, then run install again."
      exit 1 ;;
  esac
}
check_owner_keys
node "$repo/scripts/access.mjs" "$home" || exit 1

stamp=$(date +%Y%m%d-%H%M%S)
backup=$home/.patchbay-backup/$stamp
n=0
while [[ -e $backup ]]; do
  n=$((n + 1))
  backup=$home/.patchbay-backup/$stamp-$n
done

mkdir -p "$home/mods" "$home/layouts" "$home/themes"

original=$home/.patchbay-backup/original
snapshot() {
  local kind=$1 name=$2
  local entry=$kind/$name
  [[ -e $original/$entry ]] && return 0
  [[ -f $original/absent.txt ]] && grep -qxF -- "$entry" "$original/absent.txt" && return 0
  mkdir -p "$original/$kind"
  if [[ -e $home/$entry ]]; then
    rm -rf "$original/$entry.partial"
    cp -R "$home/$entry" "$original/$entry.partial"
    mv "$original/$entry.partial" "$original/$entry"
  else
    print -r -- "$entry" >> "$original/absent.txt"
  fi
}

same_mod() {
  [[ -d $2 ]] && diff -rq -x test -x jsconfig.json -x '*.d.ts' -x .DS_Store "$1" "$2" > /dev/null
}

staging=$home/.patchbay-staging.$$
trap 'rm -rf "$staging"' EXIT

swap_mod() {
  local src=$1 dst=$2 name=${2:t}
  mkdir -p "$staging"
  cp -R "$src" "$staging/$name"
  rm -rf "$staging/$name/test"
  if [[ -e $dst ]]; then
    mkdir -p "$backup/mods"
    mv "$dst" "$backup/mods/$name"
  fi
  if ! mv "$staging/$name" "$dst"; then
    [[ -e $backup/mods/$name ]] && cp -R "$backup/mods/$name" "$dst"
    print -u2 "mod not installed, the old one is back: $name"
    exit 1
  fi
}

installed=()
for src in $repo/mods/*(/) $repo/usage-limits/mods/*(/); do
  [[ -f $src/mod.json ]] || continue
  name=${src:t}
  dst=$home/mods/$name
  snapshot mods "$name"
  if same_mod "$src" "$dst"; then
    print "mod unchanged: $name"
    continue
  fi
  swap_mod "$src" "$dst"
  installed+=("$name")
  print "mod installed: $name"
done

COMMANDS=(patchbay/patchbay-idea patchbay/patchbay-beside patchbay/patchbay-state patchbay/patchbay-start patchbay/patchbay-wake patchbay/patchbay-tell patchbay/patchbay-report patchbay/patchbay-close patchbay/patchbay-unblock patchbay/patchbay-ask)

link_commands() {
  for entry in $COMMANDS; do
    mod=${entry%%/*} cmd=${entry#*/}
    bin=$home/mods/$mod/bin/$cmd
    if [[ -f $bin ]] && [[ -n $trial ]]; then
      chmod +x "$bin"
      print "$trial: the ~/.local/bin/$cmd link is not touched (run $bin directly)"
    elif [[ -f $bin ]]; then
      chmod +x "$bin"
      mkdir -p "$HOME/.local/bin"
      link=$HOME/.local/bin/$cmd
      if [[ -e $link || -L $link ]] && ! { [[ -L $link ]] && [[ $(readlink "$link") == "$home/mods/patchbay"*/* ]]; }; then
        mkdir -p "$backup/bin"
        mv "$link" "$backup/bin/$cmd"
      fi
      ln -sfn "$bin" "$link"
      print "command linked: $link -> $bin"
    fi
  done
}
link_commands

say_if_commands_are_hidden() {
  [[ -z $trial ]] && (( ! ${path[(Ie)$HOME/.local/bin]} )) || return 0
  print "NOTE: $HOME/.local/bin is not on your PATH, so agents will not find the patchbay-* commands."
  print "      Add this line to ~/.zprofile, then start Herdr again:  export PATH=\"\$HOME/.local/bin:\$PATH\""
}
say_if_commands_are_hidden

SKILLS=(patchbay-sessions)

link_skills() {
  for name in $SKILLS; do
    src=$home/mods/patchbay/skills/$name
    [[ -d $src ]] || continue
    if [[ -n $trial ]]; then
      print "$trial: the ~/.claude/skills/$name and ~/.agents/skills/$name links are not touched"
      continue
    fi
    for where in claude agents; do
      dest=$HOME/.$where/skills
      mkdir -p "$dest"
      link=$dest/$name
      if [[ -e $link || -L $link ]] && ! { [[ -L $link ]] && [[ $(readlink "$link") == "$home/mods/patchbay"* ]]; }; then
        mkdir -p "$backup/skills/$where"
        mv "$link" "$backup/skills/$where/$name"
      fi
      ln -sfn "$src" "$link"
      print "skill linked: $link -> $src"
    done
  done
}
link_skills

for src in $repo/layouts/*.(json|svg)(.); do
  name=${src:t}
  dst=$home/layouts/$name
  snapshot layouts "$name"
  if cmp -s "$src" "$dst"; then
    print "layout unchanged: $name"
    continue
  fi
  if [[ -e $dst ]]; then
    mkdir -p "$backup/layouts"
    cp -R "$dst" "$backup/layouts/$name"
  fi
  cp "$src" "$dst"
  print "layout installed: $name"
done

for src in $repo/themes/patchbay-*.json(.); do
  name=${src:t}
  dst=$home/themes/$name
  snapshot themes "$name"
  if cmp -s "$src" "$dst"; then
    print "theme unchanged: $name"
    continue
  fi
  if [[ -e $dst ]]; then
    mkdir -p "$backup/themes"
    cp -R "$dst" "$backup/themes/$name"
  fi
  cp "$src" "$dst"
  print "theme installed: $name"
done

install_keys() {
  if (( keys )); then
    node "$repo/scripts/keys.mjs" merge "$home/keys.json" "$backup"
  else
    print -u2 "WARNING: $home/keys.json does not exist: Patchbay's keys (⌘⇧F ⌘K ⌘E ⌘[ ⌘] ⌘T ⌘N ⌘W ⌘J ⌘, ⌘⇧K ⌘⇧J ⌘. ⌘⇧. ⌘I ⌘G ⌘⇧H ⌘⇧A ⌘⇧U) were NOT installed."
    print -u2 "         Start Herdr once so it writes its keys.json, then run install again."
  fi
}
install_keys

source "$repo/scripts/secrets-warning.sh"
secrets_status=0
install_secrets() {
  if (( ! secrets )) && [[ ! -d $home/data/patchbay/secrets/bin ]]; then
    print "secrets program not installed (optional; scripts/install.sh --with-secrets, see docs/secrets.md)"
    return 0
  fi
  if [[ -n $trial ]]; then
    print "$trial: the secrets issuer is not installed (run scripts/secrets-install.sh)"
    return 0
  fi
  "$repo/scripts/secrets-install.sh" || secrets_status=$?
  secrets_warning "$secrets_status"
}
install_secrets

[[ -d $backup ]] && print "backup: $backup"

app=${commands[herdr-app]-$HOME/.local/bin/herdr-app}
if (( check )) && [[ ! -x $app ]]; then
  print "NOTE: herdr-app is not on your PATH, so the installed mods were not checked. Everything is installed."
elif (( check )); then
  for name in $installed; do
    report=$($app check "$home/mods/$name" 2>&1) || { print -ru2 -- "$report"; print -u2 "check failed: $name"; exit 1; }
    print "check passed: $name"
  done
fi

secrets_warning "$secrets_status"
