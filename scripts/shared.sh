# What every shell script of this folder starts with. Each sources this file, which nobody runs.

# The folder of the repository. Without the CDPATH of the caller, under which cd may find another folder and print it.
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)

# Ends the script with a complaint on stderr that names it.
fail() {
  echo "$(basename "$0"): $1" >&2
  exit 1
}
