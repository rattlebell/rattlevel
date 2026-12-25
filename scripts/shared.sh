# What every shell script of this folder starts with. Each sources this file, which nobody runs.

# The folder of the repository. Without the CDPATH of the caller, under which cd may find another folder and print it.
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)

# Ends the script with a complaint on stderr that names it.
fail() {
  echo "$(basename "$0"): $1" >&2
  exit 1
}

# Prints the modules of tests/src/main.rt that hold the tests of the packages it is given by their names: for each the
# one of that name, and every <part>_of_<name>.
test_modules_of() {
  local IFS='|'
  sed -nE "s/^mod (([a-z0-9_]+_of_)?($*));.*/\1/p" "$root/tests/src/main.rt"
}
