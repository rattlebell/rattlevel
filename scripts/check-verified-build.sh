#!/usr/bin/env bash
# The verified build of every package, of the tests of each package, and of each example: bell check with the bell
# package.json pins, the image that bell names for a check, its Bazel, and the toolchain each program pins.
# rattlebell.com checks a published version in such an image too, but with the bell of the image, which may be older or
# newer: a pass here is no promise that the platform accepts. The checkout is mounted read-only: the build runs on a
# copy inside the container, with each rattlebell.lock as it stands.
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
# The test program is checked a module of tests at a time, since the proofs of all its tests at once outgrow the memory
# of one check: each time without the lines of its main.rt that name other ones and not that one. A line that names
# several is kept for each of them. Most packages have one module, and the doc of main.rt says when a package has more.
# Before the first one it is checked without the lines of any, and an example with an empty main before its own. That
# proves the packages themselves, which can take a runner most of the hour CI gives a check, so the rest has checks of
# its own.
set -eu
. "$(dirname "$0")/shared.sh"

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

# Behind jobs, which CI asks for before it installs anything.
find_bell
checker_image=$(read_image_of_bell BAZEL_CONTAINER_IMAGE)

cache_mount=()
if [ -n "$cache_folder" ]; then
  cache_mount=(--volume "$cache_folder:/bazel-disk-cache")
  docker run --rm --platform linux/amd64 --user root "${cache_mount[@]}" --entrypoint chown "$checker_image" \
    -R checker /bazel-disk-cache
fi

# What a container may take, in bytes. The rest is for the system, since a runner of CI without free memory is lost, and
# its log with it. In place of that rest a container may take as much swap, where the machine has some: a step starts no
# more work near the limit, but what it has begun can grow past it, and without swap the kernel ends the step. "The
# verified build" in CONTRIBUTING.md says how to read what a check held.
machine_memory=$(docker info --format '{{.MemTotal}}')
memory_limit=$((machine_memory * 4 / 5))
status=0

# Runs the checks of one program, whose names are the second argument, in a container of its own, which takes its build
# with it. One fills about 15 GB of the disk with the proof kit, and in one container each example would add 7 GB.
check_program() {
  program=$1
  checks=$2
  shift 2
  # TINI_KILL_PROCESS_GROUP makes the init of --init pass Ctrl-C on to bell below the shell, so it still reports what it
  # decided. --memory-swap is the sum of memory and swap.
  docker run --rm --init --platform linux/amd64 --user checker --env HOME=/home/checker \
    --memory "$memory_limit" --memory-swap "$machine_memory" --env MEMORY_LIMIT="$memory_limit" \
    --env TINI_KILL_PROCESS_GROUP=1 --env BELL="/checkout/${bell#"$root/"}" \
    --env PROGRAM="$program" --env CHECKS="$checks" --env MODULES="${modules:-}" \
    --volume "$root:/checkout:ro" ${cache_mount[@]+"${cache_mount[@]}"} --workdir /home/checker \
    --entrypoint sh "$checker_image" -euc '
      mkdir project
      # With no condition, so a checkout the container cannot read fails here in place of passing with nothing checked.
      cp -R /checkout/tests /checkout/packages /checkout/examples project/
      # Without what an earlier build on the machine left behind, the copy starts as a fresh checkout does.
      find project -name .rattlebell -prune -exec rm -rf {} +
      # bell hands Bazel neither of these, and Bazel reads this file beside what bell hands it.
      {
        # The proof kit of Rattle reserves 3,520 to 4,000 MB for a large step, which can take 12 GB. So many MB let one
        # of them run at a time, with small ones beside it.
        echo "build --local_resources=memory=6400"
        [ ! -d /bazel-disk-cache ] || echo "common --disk_cache=/bazel-disk-cache"
      } >"$HOME/.bazelrc"
      # Prints the bytes that the processes of the container hold in memory and in swap, without the page cache, which
      # the kernel takes back. Version 2 of the cgroups of Linux names them anon and, in a file of its own, a number
      # alone. Version 1, in another folder, names them total_rss and total_swap.
      read_held_memory() {
        cat /sys/fs/cgroup/memory.stat /sys/fs/cgroup/memory.swap.current \
          /sys/fs/cgroup/memory/memory.stat 2>/dev/null |
          awk "/^(anon |total_rss |total_swap |[0-9]+\$)/ { held += \$NF } END { print held }"
      }
      cd "project/$PROGRAM"
      "$BELL" toolchain install --proof-kit --frozen-lockfile
      "$BELL" install --frozen-lockfile
      cp src/main.rt "$HOME/main.rt"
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
        else
          cp "$HOME/main.rt" src/main.rt
        fi
        read_held_memory >"$HOME/held"
        while sleep 1; do read_held_memory; done >>"$HOME/held" 2>/dev/null &
        sampler=$!
        "$BELL" check "$@" || {
          status=$((status ? status : $?))
          echo "$check: the verified build failed" >&2
        }
        # wait answers with the status of the signal, and a sampler that ended before, on a full disk, with another one.
        { kill "$sampler" && wait "$sampler"; } 2>/dev/null || true
        held=$(sort -n "$HOME/held" | tail -n 1)
        echo "$check: held up to $((${held:-0} >> 20)) of $((MEMORY_LIMIT >> 20)) MB of memory"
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
  check_program "$example" "packages $example" "$@"
done
exit "$status"
