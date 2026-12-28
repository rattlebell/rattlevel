#!/usr/bin/env bash
# Builds the tour and serves it, whose pages are at http://localhost:8000/ until Ctrl+C. With arguments it runs one
# command of the program instead, such as dev.sh queue:work, also beside a server at work, and builds nothing.
#
# It needs Node.js and pnpm, and Docker on a machine other than x86-64 Linux, where the program runs in a container. The
# first start writes the settings into the file .env, out of .env.example and with a key of their own, and each start
# migrates the database. The rows lie in the file tour.db beside this script on every machine.
set -eu
. "$(dirname "$0")/../../scripts/shared.sh"
here="$root/examples/tour"
settings="$here/.env"

require_tools node pnpm
runs_programs || require_tools docker

# The program with these arguments, which writes its database into its own folder. IS_BUILT leaves out the build.
run() {
  WRITABLE_FOLDER="$here" "$root/scripts/run-program.sh" examples/tour "$@"
}

if [ "$#" -gt 0 ]; then
  require_build "$here/.rattlebell/build/tour"
  # The server has the port, and a command takes no request.
  PUBLISHED_PORT="" IS_BUILT=true run "$@"
  exit
fi

# Builds the program and prints the line of a new key alone. What the build says goes to the standard error.
make_key() (
  set -o pipefail
  PUBLISHED_PORT="" run make-key | awk '/^APP_KEY=/ { print; next } { print > "/dev/stderr" }'
)

(cd "$root" && pnpm install --frozen-lockfile --silent)
if [ ! -e "$settings" ]; then
  key_line=$(make_key)
  example=$(cat "$here/.env.example")
  filled=${example/APP_KEY=/$key_line}
  (umask 077 && printf '%s\n' "$filled" >"$settings")
  export IS_BUILT=true
fi
PUBLISHED_PORT="" run migrate
IS_BUILT=true PUBLISHED_PORT=8000 run serve
