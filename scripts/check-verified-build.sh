#!/usr/bin/env bash
# The verified build of every package, of the tests of each package, and of each example: bell check in the image
# rattlebell.com checks a published version in, with the bell and the Bazel of that image and the toolchain each
# program pins. The checkout is mounted read-only: the build runs on a copy inside the container, with each
# rattlebell.lock as it stands.
#
#   scripts/check-verified-build.sh [<part>...] [<argument of bell check>...]
#   scripts/check-verified-build.sh jobs <limit>
#
# A part is a folder of the checkout: packages/<name> stands for the tests of that package, whose check holds the
# package too, and examples/<name> for that example. Without a part, all of them are checked. Each part gets its
# verdict, also after one that failed. The exit status is the one of the first bell check that fails, which
# https://rattlebell.com/docs/checking explains under "Exit status", or 0; an install that fails ends its program and
# counts the same.
#
# jobs prints the parts, dealt out in turn to at most <limit> lines, for CI to make a job of each line. The first line
# starts with a package: its test program links every package, so the cache of CI, which the first job writes, holds the
# proofs of them all.
#
# BAZEL_DISK_CACHE names a folder in which Bazel keeps the result of each step that passed, under the hash of all the
# step read, and looks for it before it runs one. The folder is given to the user of the image.
#
# The test program is checked a module of tests at a time, since the proofs of all its tests at once outgrow the 16 GB of
# memory a runner of CI has: each time without the lines of its main.rt that name other ones and not that one. A line
# that names several is kept for each of them. Most packages have one module, and the doc of main.rt says when a package
# has more. Before the first one it is checked without the lines of any, which proves the packages themselves: a proof
# takes the memory it finds free, so the one of the tests of a large package would run out of it beside the one of that
# package. An example is checked with an empty main before its own for the same reason: the proof of a whole application
# takes up to 10 GB.
set -eu
. "$(dirname "$0")/shared.sh"

# The digest the tag 0.1.2 of ghcr.io/rattlebell/checker names, as docker pull ghcr.io/rattlebell/checker:0.1.2 prints
# it. No page names the digest the registry pins, so this copy can lag the image of the platform: renew it with each
# newer tag of the image, and read "The verified build" in CONTRIBUTING.md again with the bell that tag brings.
checker_image="ghcr.io/rattlebell/checker@sha256:9f3c6e2e066d06b8dfd6108c7b5e5af178d397ad81385ded93b2f3f54484b47c"

# Docker takes a relative path for the name of a volume, so the folder of the cache goes there with that of the caller.
cache_folder=${BAZEL_DISK_CACHE:-}
[[ -z $cache_folder || $cache_folder == /* ]] || cache_folder=$PWD/$cache_folder

cd -- "$root"

shopt -s nullglob
parts=(packages/*/ examples/*/)
[ "${#parts[@]}" -gt 0 ] || fail "the checkout holds no package and no example"
parts=("${parts[@]%/}")

if [ "${1:-}" = jobs ]; then
  [[ $# -eq 2 && $2 =~ ^[1-9][0-9]*$ ]] || fail "usage: scripts/check-verified-build.sh jobs <limit>"
  printf '%s\n' "${parts[@]}" | awk -v limit="$2" '
    { job = (NR - 1) % limit; jobs[job] = NR > limit ? jobs[job] " " $0 : $0 }
    END { for (job = 0; job in jobs; job++) print jobs[job] }
  '
  exit
fi

asked=()
while [[ ${1:-} == packages/* || ${1:-} == examples/* ]]; do
  printf '%s\n' "${parts[@]}" | grep -Fx -- "${1%/}" >/dev/null ||
    fail "$1 is no package and no example of the checkout"
  asked+=("${1%/}")
  shift
done
[ "${#asked[@]}" -eq 0 ] || parts=("${asked[@]}")

cache_mount=()
if [ -n "$cache_folder" ]; then
  cache_mount=(--volume "$cache_folder:/bazel-disk-cache")
  docker run --rm --platform linux/amd64 --user root "${cache_mount[@]}" --entrypoint chown "$checker_image" \
    -R checker /bazel-disk-cache
fi

status=0

# Runs the checks of one program, whose names are the second argument, in a container of its own, which takes its build
# with it. One fills about 15 GB with the proof kit, and in one container each example would add 7 GB.
check_program() {
  program=$1
  checks=$2
  shift 2
  # TINI_KILL_PROCESS_GROUP makes the init of --init pass Ctrl-C on to bell below the shell, so it still reports what it
  # decided.
  docker run --rm --init --platform linux/amd64 --user checker --env HOME=/home/checker \
    --env TINI_KILL_PROCESS_GROUP=1 --env PROGRAM="$program" --env CHECKS="$checks" --env MODULES="${modules:-}" \
    --volume "$root:/checkout:ro" ${cache_mount[@]+"${cache_mount[@]}"} --workdir /home/checker \
    --entrypoint sh "$checker_image" -euc '
      mkdir project
      # With no condition, so a checkout the container cannot read fails here in place of passing with nothing checked.
      cp -R /checkout/tests /checkout/packages /checkout/examples project/
      # Without what an earlier build on the machine left behind, the copy starts as a fresh checkout does.
      find project -name .rattlebell -prune -exec rm -rf {} +
      # bell hands Bazel no cache, and Bazel reads this file beside what bell hands it.
      [ ! -d /bazel-disk-cache ] || echo "common --disk_cache=/bazel-disk-cache" >"$HOME/.bazelrc"
      cd "project/$PROGRAM"
      bell toolchain install --proof-kit --frozen-lockfile
      bell install --frozen-lockfile
      [ ! -e src/main.rt ] || cp src/main.rt "$HOME/main.rt"
      status=0
      for check in $CHECKS; do
        echo "$check:"
        if [ "$PROGRAM" = tests ]; then
          for module in $MODULES; do
            [ "$module" = "$check" ] || echo "$module"
          done >"$HOME/others"
          # The number of each line keeps them in order, and a line that both commands print is kept once.
          {
            grep -nvwFf "$HOME/others" "$HOME/main.rt" || true
            grep -nwF "$check" "$HOME/main.rt" || true
          } | sort -nu | cut -d: -f2- >src/main.rt
        elif [ "$check" = packages ]; then
          echo "fn main() {}" >src/main.rt
        elif [ -e "$HOME/main.rt" ]; then
          cp "$HOME/main.rt" src/main.rt
        fi
        bell check "$@" || {
          status=$((status ? status : $?))
          echo "$check: the verified build failed" >&2
        }
      done
      exit "$status"
    ' sh "$@" || status=$((status ? status : $?))
}

# Ctrl-C ends the program that runs, and without this the next one would start.
trap 'exit 130' INT
packages=$(printf '%s\n' "${parts[@]}" | sed -n 's|^packages/||p')
if [ -n "$packages" ]; then
  modules=$(test_modules_of $(ls packages))
  # No module has the name packages, so that check leaves out the lines of each.
  check_program tests "packages $(test_modules_of $packages)" "$@"
fi
for example in $(printf '%s\n' "${parts[@]}" | grep '^examples/'); do
  # The manifest of one without src/main.rt names another root, which stands as it is.
  if [ -e "$example/src/main.rt" ]; then checks="packages $example"; else checks=$example; fi
  check_program "$example" "$checks" "$@"
done
exit "$status"
