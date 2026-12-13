#!/bin/sh
brain=$1
pid=$2
NO_LSOF=1
presence=${brain%/*}/presence
CONVERSATION_ID='^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'

open_paths() {
  if [ -n "${HERDR_USAGE_PROC_OPEN_DIRS+set}" ]; then
    printf '%s\n' "$HERDR_USAGE_PROC_OPEN_DIRS"
  elif ! command -v lsof >/dev/null 2>&1; then
    exit "$NO_LSOF"
  else
    set -- +d "$brain"
    [ ! -d "$presence" ] || set -- "$@" +d "$presence"
    [ -z "$pid" ] || set -- -a -p "$pid" "$@"
    LC_ALL=C lsof -w "$@" -Fn 2>/dev/null | sed -n 's/^n//p'
  fi
}

paths=$(open_paths) || exit "$NO_LSOF"
printf '%s\n' "$paths" | sed -e 's#.*/##' -e 's#\.lock$##' | grep -E "$CONVERSATION_ID" | sort -u
exit 0
