#!/usr/bin/env bash
# Builds the program in the folder $1, such as tests, and runs it with the other arguments, the same on a machine and in
# CI. A program that writes files gets the folder it writes them into as WRITABLE_FOLDER too. The exit status is the one
# of the program.
#
# Where the program speaks to a server in a container, SERVER_CONTAINER names that one. The program then runs in its
# network on every machine, and so reaches the server on the loopback interface and at the address of the container. A
# caller that runs the program several times at once has the first run build it, and sets IS_BUILT for the others, since
# two builds in one folder would run into each other.
#
# The test of an example finds its servers by TEST_DATABASE_URL and TEST_REDIS_URL, which the program in a container has
# too where they are set. Of every other variable that one has none.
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
if [ -z "${IS_BUILT:-}" ]; then
  "$bell" toolchain install
  "$bell" install
  "$bell" build
fi

build="$program/.rattlebell/build"
name=$(node -p 'require(process.argv[1]).name' "$program/rattlebell.json")
# The program is one for x86-64 Linux, so elsewhere it runs in a container, and so it does everywhere in the network of a
# server. Without a server it reaches no host but the loopback interface, which stands without a network too. Either way
# it runs in its own folder, where it finds the files beside it.
if [ -z "${SERVER_CONTAINER:-}" ] && [ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ]; then
  "$build/$name" "$@"
else
  network=${SERVER_CONTAINER:+container:$SERVER_CONTAINER}
  docker run --rm --platform linux/amd64 --network "${network:-none}" \
    --volume "$program:/program:ro" --workdir /program --env TEST_DATABASE_URL --env TEST_REDIS_URL \
    ${WRITABLE_FOLDER:+--user "$(id -u):$(id -g)" --volume "$WRITABLE_FOLDER:$WRITABLE_FOLDER"} \
    "$runner_image" "/program/.rattlebell/build/$name" "$@"
fi
