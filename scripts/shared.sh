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
