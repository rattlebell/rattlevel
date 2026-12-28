#!/usr/bin/env bash
# Builds the tour and serves it, whose pages are at http://localhost:8000/ until Ctrl+C. With arguments it runs one
# command of the program instead, such as dev.sh queue:work, also beside a server at work, and builds nothing.
#
# It needs Node.js and pnpm, and Docker on a machine other than x86-64 Linux, where the program runs in a container. The
# rows lie in the file tour.db beside this script either way, and the settings, where there are any, in the file .env.
set -eu
. "$(dirname "$0")/../../scripts/shared.sh"
here="$root/examples/tour"

require_tools node pnpm
runs_programs || require_tools docker

# The program with these arguments, which writes its database into its own folder.
run() {
  WRITABLE_FOLDER="$here" "$root/scripts/run-program.sh" examples/tour "$@"
}

if [ "$#" -gt 0 ]; then
  require_build "$here/.rattlebell/build/tour"
  # The server has the port, and a command takes no request.
  PUBLISHED_PORT="" IS_BUILT=true run "$@"
  exit
fi

(cd "$root" && pnpm install --frozen-lockfile --silent)
PUBLISHED_PORT=8000 run serve
