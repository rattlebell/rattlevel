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

# Prints the modules of tests/src/main.rt that hold the tests of the packages it is given by their names: for each the
# one of that name, and every <part>_of_<name>.
test_modules_of() {
  local IFS='|'
  sed -nE "s/^mod (([a-z0-9_]+_of_)?($*));.*/\1/p" "$root/tests/src/main.rt"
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

# Prints the image that the constant $1 in the code of the installed bell names. No command of bell prints it.
read_image_of_bell() {
  local image
  image=$(sed -nE "s/^[[:space:]]*$1 = \"(.*)\";\$/\1/p" "$root/node_modules/rattlebell/dist/bell.mjs")
  [ -n "$image" ] || fail "the installed bell names no $1"
  echo "$image"
}
