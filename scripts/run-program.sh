#!/usr/bin/env bash
# Builds the program in the folder $1, such as tests, and runs it with the other arguments, the same on a machine and in
# CI. A program that writes files gets the folder it writes them into as WRITABLE_FOLDER too, which may be its own. The
# exit status is the one of the program.
#
# A program that serves pages gets the port of them as PUBLISHED_PORT. In a container it then listens there, by the
# variable APP_ADDRESS, and this machine alone reaches it, at 127.0.0.1. Where the machine runs the program itself, that
# one listens where its own settings say, and PUBLISHED_PORT changes nothing. Nor does it with SERVER_CONTAINER, since
# the container of the server publishes the ports of its network.
#
# Where the program speaks to a server in a container, SERVER_CONTAINER names that one. The program then runs in its
# network on every machine, and so reaches the server on the loopback interface and at the address of the container. A
# caller that runs the program several times at once has the first run build it, and sets IS_BUILT for the others, since
# two builds in one folder would run into each other.
#
# The test of an example finds its servers by TEST_DATABASE_URL and TEST_REDIS_URL, which the program in a container has
# too where they are set. SERVER_DATABASE_URL names the database on the server of SERVER_CONTAINER that the program there
# gets as its DATABASE_URL, in the place of the one in its .env. Of every other variable that one has none.
set -eu
. "$(dirname "$0")/shared.sh"

[ "$#" -gt 0 ] || fail "usage: scripts/run-program.sh <folder> [<argument> ...]"
find_bell

program="$root/$1"
shift
cd "$program"
if [ -z "${IS_BUILT:-}" ]; then
  "$bell" install
  "$bell" build
fi

build="$program/.rattlebell/build"
name=$(node -p 'require(process.argv[1]).name' "$program/rattlebell.json")
# The program is one for x86-64 Linux, so elsewhere it runs in a container, and so it does everywhere in the network of
# a server. Without a server and without a port it reaches no host but the loopback interface, which stands without a
# network too. Either way it runs in its own folder, where it finds the files beside it.
if [ -z "${SERVER_CONTAINER:-}" ] && runs_programs; then
  "$build/$name" "$@"
else
  # The compiler links the program statically, so it needs nothing of the image, which holds no shell and no library.
  runner_image=gcr.io/distroless/static-debian13@sha256:7f8dc7b7524fd10b4b855490a1837aacb4fb0be153f80e181c56902210f6a94f
  network=none
  published_port=""
  if [ -n "${SERVER_CONTAINER:-}" ]; then
    network=container:$SERVER_CONTAINER
  elif [ -n "${PUBLISHED_PORT:-}" ]; then
    network=bridge
    published_port=$PUBLISHED_PORT
  fi
  program_mount="$program:/program:ro"
  other_folder=${WRITABLE_FOLDER:-}
  if [ -n "$other_folder" ] && [ "$other_folder" -ef "$program" ]; then
    program_mount="$program:/program"
    other_folder=""
  fi
  docker run --rm --platform linux/amd64 --network "$network" \
    ${published_port:+--publish "127.0.0.1:$published_port:$published_port"} \
    ${published_port:+--env "APP_ADDRESS=0.0.0.0:$published_port"} \
    --volume "$program_mount" --workdir /program --env TEST_DATABASE_URL --env TEST_REDIS_URL \
    ${SERVER_DATABASE_URL:+--env "DATABASE_URL=$SERVER_DATABASE_URL"} \
    ${WRITABLE_FOLDER:+--user "$(id -u):$(id -g)"} ${other_folder:+--volume "$other_folder:$other_folder"} \
    "$runner_image" "/program/.rattlebell/build/$name" "$@"
fi
