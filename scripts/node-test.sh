#!/bin/sh
# Usage: sh scripts/node-test.sh [node test args...]
# Runs: node --experimental-strip-types --test-skip-pattern=<each line of scripts/test-skip-patterns.txt> <args...>
# Preloads the test-only tsconfig path resolver for native @/ imports.
dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
n=$#
while IFS= read -r line || [ -n "$line" ]; do
  case $line in ''|'#'*) continue;; esac
  set -- "$@" "--test-skip-pattern=$line"
done < "$dir/test-skip-patterns.txt"
# move the caller's args after the skip flags
while [ "$n" -gt 0 ]; do a=$1; shift; set -- "$@" "$a"; n=$((n-1)); done
exec node --experimental-strip-types --import "$dir/../tests/helpers/register-test-paths.mjs" "$@"
