#!/usr/bin/env bash
# Builds the program in the folder $1, such as tests, and runs it with the other arguments, the same on a machine and in
# CI. A program that writes files gets the folder it writes them into as WRITABLE_FOLDER too, and one that needs a
# server the container of that server as SERVER_CONTAINER, whose loopback interface it then shares. The exit status is
# the one of the program.
set -eu
. "$(dirname "$0")/shared.sh"
bell="$root/node_modules/.bin/bell"

# The distroless image bell builds in: COMPILER_CONTAINER_IMAGE in apps/cli/src/toolchain/container.ts of
# rattlebell/rattlebell at the bell version package.json pins. No command of bell prints it, so the check below
# holds it to the copy in node_modules of that bell.
runner_image="gcr.io/distroless/static-debian13@sha256:7f8dc7b7524fd10b4b855490a1837aacb4fb0be153f80e181c56902210f6a94f"

[ "$#" -gt 0 ] || fail "usage: scripts/run-program.sh <folder> [<argument> ...]"
[ -x "$bell" ] || fail "no bell at node_modules/.bin/bell: run pnpm install --frozen-lockfile"
grep -Fq "$runner_image" "$root/node_modules/rattlebell/dist/bell.mjs" ||
  fail "runner_image is not COMPILER_CONTAINER_IMAGE of node_modules/rattlebell/dist/bell.mjs: copy that constant into it"

program="$root/$1"
shift
cd "$program"
"$bell" toolchain install
"$bell" install
"$bell" build

build="$program/.rattlebell/build"
name=$(node -p 'require(process.argv[1]).name' "$program/rattlebell.json")
# The program is one for x86-64 Linux, so elsewhere it runs in a container, and so it does everywhere in the network of
# another one. It reaches no host but the loopback interface, which stands without a network too.
if [ -z "${SERVER_CONTAINER:-}" ] && [ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ]; then
  "$build/$name" "$@"
else
  network=${SERVER_CONTAINER:+container:$SERVER_CONTAINER}
  docker run --rm --platform linux/amd64 --network "${network:-none}" --volume "$build:/build:ro" \
    ${WRITABLE_FOLDER:+--user "$(id -u):$(id -g)" --volume "$WRITABLE_FOLDER:$WRITABLE_FOLDER"} \
    "$runner_image" "/build/$name" "$@"
fi
