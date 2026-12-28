# What every shell script of this folder starts with, and dev.sh of an example. Each sources this file, which nobody
# runs.

# The folder of the repository, found from this file, since the script that sources it may stand in another folder.
# Without the CDPATH of the caller, under which cd may find another folder and print it.
root=$(CDPATH= cd -- "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

# Ends the script with a complaint on stderr that names it.
fail() {
  echo "$(basename "$0"): $1" >&2
  exit 1
}

# Fails unless each tool of the arguments is on the PATH.
require_tools() {
  local tool
  for tool in "$@"; do
    command -v "$tool" >/dev/null || fail "no $tool on the PATH"
  done
}

# Whether this machine runs a program that bell built, which is one for x86-64 Linux.
runs_programs() {
  [ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ]
}

# Fails unless the built program $1 is there, for a command of dev.sh, which builds nothing.
require_build() {
  [ -x "$1" ] || fail "the program is not built yet: start dev.sh without an argument first"
}

# Prints 32 random bytes, as the command make-key of a program draws them.
draw_secret() {
  node -p 'require("node:crypto").randomBytes(32).toString("base64url")'
}

# Waits until a server answers, which the other arguments ask as one command. $1 names it in the complaint.
wait_for_server() {
  asked_server=$1
  shift
  attempts=0
  until "$@" >/dev/null 2>&1; do
    attempts=$((attempts + 1))
    [ "$attempts" -lt 90 ] || {
      echo "$asked_server: the server does not answer" >&2
      return 1
    }
    sleep 1
  done
}

# Prints each module of tests that main of tests/src/main.rt runs, by a call on a line of its own.
list_test_modules() {
  sed -nE 's/^    ([a-z0-9_]+)::run\(\);$/\1/p' "$root/tests/src/main.rt"
}

# Prints <number of the line>:<module> for each module of tests that the code of a line of tests/src/main.rt names.
list_lines_of_test_modules() {
  sed 's@//.*@@' "$root/tests/src/main.rt" | grep -nowFf <(list_test_modules) | sort -u
}

# Makes the folder $1 of the root anew: a project with the manifest and the lock of the test program, and an empty src.
# It lies beside tests/, so that the paths of both lead to the packages from there too.
make_project() {
  rm -rf "${root:?}/$1"
  mkdir -p "$root/$1/src"
  cp "$root/tests/rattlebell.json" "$root/tests/rattlebell.lock" "$root/$1"
}

# Sets bell to the bell that package.json pins, and fails unless node_modules holds exactly that version.
find_bell() {
  bell="$root/node_modules/.bin/bell"
  [ -x "$bell" ] || fail "no bell at node_modules/.bin/bell: run pnpm install --frozen-lockfile"
  local pinned installed
  pinned=$(node -p 'require(process.argv[1]).devDependencies.rattlebell' "$root/package.json")
  installed=$(node -p 'require(process.argv[1]).version' "$root/node_modules/rattlebell/package.json")
  [ "$installed" = "$pinned" ] ||
    fail "bell $installed is installed, but package.json pins $pinned: run pnpm install --frozen-lockfile"
}

# Builds the program rattlevel with the bell of find_bell, in a project that depends on its package as one of a user
# does, and sets rattlevel to its path.
build_rattlevel() {
  (cd "$root/examples/tour" && "$bell" install && "$bell" run rattlevel help)
  rattlevel="$root/examples/tour/.rattlebell/build/dependency-programs/rattlebell__rattlevel/rattlevel"
}
