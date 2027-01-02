#!/bin/zsh
set -euo pipefail
setopt null_glob

repo=${0:A:h:h}
home=${PATCHBAY_HOME-${HERDR_APP_HOME:-$HOME/.config/herdr-app}}
if [[ -z $home ]]; then
  print -u2 "PATCHBAY_HOME is set but empty"
  exit 1
fi
print "home: $home"
source "$repo/scripts/trial-home.sh"

if [[ ! -d $home ]]; then
  print -u2 "target home does not exist: $home"
  exit 1
fi

mods=()
for src in $repo/mods/*(/) $repo/usage-limits/mods/*(/); do [[ -f $src/mod.json ]] && mods+=("${src:t}"); done
layouts=()
for src in $repo/layouts/*.(json|svg)(.); do layouts+=("${src:t}"); done
themes=()
for src in $repo/themes/patchbay-*.json(.); do themes+=("${src:t}"); done

keep_everything() {
  print -u2 "$1"
  print -u2 "In a terminal inside Herdr run: herdr-app do layout.switch '{\"name\":\"main\"}' (or quit Herdr), then run this again: nothing was removed."
  exit 1
}
leave_our_layout() {
  local app=${commands[herdr-app]-$HOME/.local/bin/herdr-app} said current
  [[ -x $app ]] || return 0
  if ! said=$(HERDR_APP_HOME=$home "$app" status 2>&1); then
    [[ $said == *"no Herdr window"* ]] && return 0
    keep_everything "Herdr's window did not say which layout it shows: $said"
  fi
  current=$(print -r -- "$said" | sed -n 's/^[[:space:]]*"layout":[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)
  [[ -n $current ]] || keep_everything "Herdr's window did not say which layout it shows."
  (( ${layouts[(Ie)$current.json]} )) || grep -qs '"mod": *"patchbay' "$home/layouts/$current.json" || return 0
  HERDR_APP_HOME=$home "$app" do layout.switch '{"name":"main"}' > /dev/null ||
    keep_everything "Herdr's window shows the $current layout and could not be switched."
  print "Herdr's window switched to its own layout"
}
leave_our_layout

original=$home/.patchbay-backup/original
absent=$original/absent.txt
copy_of_this_repo() {
  local from
  for from in $repo/$1 $repo/usage-limits/$1; do
    [[ -e $from && -e $home/$1 ]] && diff -rq -x test -x jsconfig.json -x '*.d.ts' -x .DS_Store "$from" "$home/$1" > /dev/null && return 0
  done
  return 1
}
restore() {
  local kind=$1 name=$2
  local entry=$kind/$name
  [[ -n $name ]] || return 0
  if [[ -e $original/$entry ]]; then
    rm -rf "$home/$entry"
    mkdir -p "$home/$kind"
    cp -R "$original/$entry" "$home/$entry"
    rm -rf "$original/$entry"
    print "restored: $entry"
  elif [[ -f $absent ]] && grep -qxF -- "$entry" "$absent"; then
    rm -rf "$home/$entry"
    grep -vxF -- "$entry" "$absent" > "$absent.tmp" || true
    mv "$absent.tmp" "$absent"
    print "removed (did not exist before): $entry"
  elif copy_of_this_repo "$entry"; then
    rm -rf "$home/$entry"
    print "removed (the same as this repository's): $entry"
  else
    print "$entry: not installed by Patchbay, skipped"
  fi
}
for name in $mods; do restore mods "$name"; done
for name in $layouts; do restore layouts "$name"; done
for name in $themes; do restore themes "$name"; done
[[ -f $absent && ! -s $absent ]] && rm -f "$absent"
rmdir "$original/mods" "$original/layouts" "$original/themes" "$original" 2>/dev/null || true

put_back() {
  local kept=($home/.patchbay-backup/*/$1(N))
  (( $#kept )) || return 0
  [[ -e $2 || -L $2 ]] && return 0
  mkdir -p "${2:h}"
  mv "$kept[1]" "$2"
  print "restored: $2"
}

remove_command_links() {
  for cmd in patchbay-idea patchbay-beside patchbay-state patchbay-start patchbay-wake patchbay-tell patchbay-report patchbay-close patchbay-unblock patchbay-ask; do
    link=$HOME/.local/bin/$cmd
    if [[ -n $trial ]]; then
      print "$trial: the ~/.local/bin/$cmd link is not touched"
      continue
    fi
    if [[ -L $link && $(readlink "$link") == "$home/mods/patchbay"*/* ]]; then
      rm -f "$link"
      print "command link removed: $link"
    fi
    put_back "bin/$cmd" "$link"
  done
}
remove_command_links

remove_skill_links() {
  [[ -z $trial ]] || return 0
  for where in claude agents; do
    link=$HOME/.$where/skills/patchbay-sessions
    if [[ -L $link && $(readlink "$link") == "$home/mods/patchbay"* ]]; then
      rm -f "$link"
      print "skill link removed: $link"
    fi
    put_back "skills/$where/patchbay-sessions" "$link"
  done
}
remove_skill_links

remove_secrets() {
  if [[ -n $trial ]]; then
    print "$trial: the secrets issuer is not touched (run scripts/secrets-install.sh remove)"
    return 0
  fi
  [[ -d $home/data/patchbay/secrets ]] || return 0
  "$repo/scripts/secrets-install.sh" remove || secrets_status=$?
}
secrets_status=0
remove_secrets

stamp=$(date +%Y%m%d-%H%M%S)
backup=$home/.patchbay-backup/$stamp
n=0
while [[ -e $backup ]]; do
  n=$((n + 1))
  backup=$home/.patchbay-backup/$stamp-$n
done
node "$repo/scripts/keys.mjs" remove "$home/keys.json" "$backup"
if [[ -d $backup ]]; then print "backup: $backup"; fi
if (( secrets_status )); then
  print -u2 "WARNING: the secrets program was kept (see above): it still holds secrets, and removing it would make them unreadable for good. The rest is uninstalled."
  exit $secrets_status
fi
