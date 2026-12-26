#!/usr/bin/env bash
# The verified build of the packages with their tests, or of the examples: bell check with the bell package.json pins,
# the compiler each program pins, and each rattlebell.lock as it stands. rattlebell.com proves a published version with
# that compiler too, but below a program of its own and with the versions that are newest then: a pass here is no
# promise that the platform accepts.
#
#   scripts/check-verified-build.sh tests|examples <n>/<total> [<argument of bell check>...]
#   scripts/check-verified-build.sh tests|examples <name>... [<argument of bell check>...]
#
# tests proves the test program, and every package with it. The proof of all its tests at once outgrows the memory of a
# runner, so a call takes a share of them, such as 2/5, or modules of tests by their names, such as rattlevel_http. The
# program is checked without the lines of its main.rt that name others, in the folder .share-of-tests of the root, which
# no commit holds and each call makes anew, so one call at a time. examples checks each example of its share, or those
# with these names, in its own folder.
#
# The shares of one total hold each name once. The largest name goes first, by the size of its source, each to the share
# that holds the least so far.
#
# Each program gets its verdict, also behind one that failed. The exit status is the one of the first program that
# failed, which https://rattlebell.com/docs/checking explains under "Exit status", or 0; Ctrl-C ends the script with
# 130.
set -eu
. "$(dirname "$0")/shared.sh"

# Prints what the folder $1 holds, one name a line.
list_names() {
  case $1 in
    tests) list_test_modules ;;
    examples) (cd "$root/examples" && ls -d -- */src/main.rt | cut -d/ -f1) ;;
  esac
}

# Prints the bytes of the source of the name $2 in the folder $1.
count_source_bytes() {
  case $1 in
    tests) (cd "$root/tests/src" && find . \( -path "./$2.rt" -o -path "./$2/*.rt" \) -exec cat {} +) ;;
    examples) (cd "$root/examples/$2/src" && find . -name '*.rt' -exec cat {} +) ;;
  esac | wc -c
}

# Prints the names of the folder $1 that go to the share $2 of $3.
list_share() {
  local name
  list_names "$1" |
    while read -r name; do
      echo "$(count_source_bytes "$1" "$name") $name"
    done |
    sort -k1,1nr -k2 |
    awk -v share="$2" -v total="$3" '
      {
        least = 1
        for (i = 2; i <= total; i++) if (held[i] < held[least]) least = i
        held[least] += $1
        if (least == share) print $2
      }
    '
}

folder=${1:-}
[[ $folder = tests || $folder = examples ]] ||
  fail "usage: scripts/check-verified-build.sh tests|examples <n>/<total>|<name>... [<argument of bell check>...]"
shift

names=()
if [[ ${1:-} =~ ^([1-9][0-9]*)/([1-9][0-9]*)$ ]]; then
  while read -r name; do names+=("$name"); done < <(list_share "$folder" "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}")
  [ "${#names[@]}" -gt 0 ] || fail "$folder: the share $1 holds nothing"
  shift
else
  known_names=$(list_names "$folder")
  while [[ ${1:-} =~ ^[^-] ]]; do
    grep -Fqx -- "$1" <<<"$known_names" || fail "$folder: there is no $1"
    names+=("$1")
    shift
  done
  [ "${#names[@]}" -gt 0 ] || fail "$folder: give a share, such as 1/5, or some of ${known_names//$'\n'/, }"
fi

find_bell

# Makes the folder .share-of-tests, the test program with these modules of tests alone. It lies beside tests/, so that
# the paths of the manifest and the lock lead to the packages from there too.
make_share_of_tests() {
  local share=$root/.share-of-tests names_of_share deletions
  names_of_share=$(IFS='|' && echo "$*")
  # A command of sed for each line, such as 12d.
  deletions=$(list_lines_of_test_modules | grep -vE ":($names_of_share)\$" | sed 's/:.*/d/')
  rm -rf "$share"
  mkdir "$share"
  cp -R "$root/tests/rattlebell.json" "$root/tests/rattlebell.lock" "$root/tests/src" "$share"
  sed "$deletions" "$root/tests/src/main.rt" >"$share/src/main.rt"
}

if [ "$folder" = tests ]; then
  echo "check-verified-build.sh: the tests of ${names[*]}"
  make_share_of_tests "${names[@]}"
  programs=(.share-of-tests)
else
  programs=("${names[@]/#/examples/}")
fi

# bell takes Ctrl-C itself, reports what it decided, and exits as after a failure, so the next check would start.
trap 'exit 130' INT

# GNU time prints what a check took. Its proofs run one behind the other, each in a process of its own, so the largest
# one is what the check needs. macOS has another time, and some machines have none.
if env time --quiet --format= true 2>/dev/null; then
  run_measured() {
    env time --quiet --format "check-verified-build.sh: $program: %e s, at most %M KB in one process" "$@"
  }
else
  run_measured() { "$@"; }
fi

check_program() {
  cd "$root/$program" && "$bell" install --frozen-lockfile && run_measured "$bell" check "$@"
}

first_failure=0
for program in "${programs[@]}"; do
  # Before the check, so the log names a program whose check takes the machine down.
  echo "check-verified-build.sh: $program"
  check_program "$@" || {
    failure=$?
    [ "$first_failure" -ne 0 ] || first_failure=$failure
  }
done
exit "$first_failure"
