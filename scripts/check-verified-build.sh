#!/usr/bin/env bash
# The verified build of the packages with their tests, of the programs beside them, or of single packages as
# rattlebell.com proves them: bell check with the bell package.json pins, the compiler each program pins, and its
# rattlebell.lock.
#
#   scripts/check-verified-build.sh tests|programs|packages <n>/<total> [<argument of bell check>...]
#   scripts/check-verified-build.sh tests|programs|packages <name>... [<argument of bell check>...]
#
# tests proves the test program, and every package with it. The proof of all its tests at once outgrows the memory of a
# runner, so a call takes a share of them, such as 2/5, or modules of tests by their names, such as rattlevel_http. The
# program is checked without the lines of its main.rt that name others.
#
# programs checks each program of its share, or those with these names. An example, such as examples/hello, is checked in
# its own folder. A program of a package, such as packages/rattlevel/bins/rattlevel, depends on its package and on what
# that depends on. It takes the compiler and the locked versions of the test program, since a package pins neither.
#
# packages proves each package of its share, or those with these names, such as rattlevel_sqlite, the way the platform
# proves a published version, as scripts/lay-out-package.mjs lays it out. The platform runs on another machine and on
# another day, so a pass here is no promise that it accepts.
#
# What is not checked in its own folder is checked in .verified-build of the root, which no commit holds and each check
# makes anew, so one call at a time.
#
# The shares of one total hold each name once. The largest name goes first, by the size of its source, each to the share
# that holds the least so far.
#
# Each program gets its verdict, also behind one that failed. The exit status is the one of the first program that
# failed, which https://rattlebell.com/docs/checking explains under "Exit status", or 0; Ctrl-C ends the script with
# 130. A package that bell accepts on trust alone counts as one it cannot decide, with 3.
set -eu
. "$(dirname "$0")/shared.sh"

# Prints what $1 stands for, one name a line.
list_names() {
  case $1 in
    tests) list_test_modules ;;
    programs) (cd "$root" && ls -d -- examples/*/src/main.rt packages/*/bins/*/src/main.rt | sed 's@/src/main\.rt$@@') ;;
    packages) (cd "$root/packages" && ls -d -- */rattlebell.json | cut -d/ -f1) ;;
  esac
}

# Prints the bytes of the source of the name $2 of $1.
count_source_bytes() {
  case $1 in
    tests) (cd "$root/tests/src" && find . \( -path "./$2.rt" -o -path "./$2/*.rt" \) -exec cat {} +) ;;
    programs) (cd "$root/$2/src" && find . -name '*.rt' -exec cat {} +) ;;
    packages) (cd "$root/packages/$2/src" && find . -name '*.rt' -exec cat {} +) ;;
  esac | wc -c
}

# Prints the names of $1 that go to the share $2 of $3.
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

kind=${1:-}
[[ $kind = tests || $kind = programs || $kind = packages ]] ||
  fail "usage: scripts/check-verified-build.sh tests|programs|packages <n>/<total>|<name>... [<bell check argument>...]"
shift

names=()
if [[ ${1:-} =~ ^([1-9][0-9]*)/([1-9][0-9]*)$ ]]; then
  while read -r name; do names+=("$name"); done < <(list_share "$kind" "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}")
  [ "${#names[@]}" -gt 0 ] || fail "$kind: the share $1 holds nothing"
  shift
else
  known_names=$(list_names "$kind")
  while [[ ${1:-} =~ ^[^-] ]]; do
    grep -Fqx -- "$1" <<<"$known_names" || fail "$kind: there is no $1"
    names+=("$1")
    shift
  done
  [ "${#names[@]}" -gt 0 ] || fail "$kind: give a share, such as 1/5, or some of ${known_names//$'\n'/, }"
fi

[[ " $* " != *" --json"* ]] || fail "--json hides an answer on trust, which this script reads in the text of bell"

find_bell

# Makes .verified-build of the program $1 of a package, with all its folder holds. It depends on that package, and on
# what the package depends on, as a published program does.
make_program_of_package() {
  make_project .verified-build
  cp -R "$root/$1/." "$root/.verified-build"
  node -e '
    const [manifestPath, packagePath] = process.argv.slice(1);
    const manifest = require(manifestPath);
    const { name, dependencies, unsafeDependencies } = require(packagePath);
    const wanted = new Map(Object.entries({ ...dependencies, ...unsafeDependencies, [name]: undefined }));
    // The test program lists every package, so the package itself needs no version above. What it lists keeps its path,
    // which holds here too, and its key, since one below unsafeDependencies needs no proof. What it does not list goes
    // below dependencies and is proved, since only a program can waive a proof.
    for (const key of Object.keys(manifest).filter((key) => /dependencies$/i.test(key))) {
      manifest[key] = Object.fromEntries(Object.entries(manifest[key]).filter(([entry]) => wanted.has(entry)));
      for (const entry of Object.keys(manifest[key])) wanted.delete(entry);
    }
    Object.assign(manifest.dependencies, Object.fromEntries(wanted));
    require("node:fs").writeFileSync(manifestPath, JSON.stringify(manifest));
  ' "$root/.verified-build/rattlebell.json" "$root/${1%/bins/*}/rattlebell.json"
}

# Makes .verified-build of the test program with these modules of tests alone.
make_share_of_tests() {
  local names_of_share deletions
  names_of_share=$(IFS='|' && echo "$*")
  # A command of sed for each line, such as 12d.
  deletions=$(list_lines_of_test_modules | grep -vE ":($names_of_share)\$" | sed 's/:.*/d/')
  make_project .verified-build
  cp -R "$root/tests/src" "$root/.verified-build"
  sed "$deletions" "$root/tests/src/main.rt" >"$root/.verified-build/src/main.rt"
}

case $kind in
  tests)
    echo "check-verified-build.sh: the tests of ${names[*]}"
    make_share_of_tests "${names[@]}"
    programs=(.verified-build)
    ;;
  programs) programs=("${names[@]}") ;;
  packages) programs=("${names[@]/#/packages/}") ;;
esac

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

# Passes on what bell says of a check, and fails where bell accepts a package on trust, which it says behind the word
# "accepted". "The verified build" in CONTRIBUTING.md names what brings such an answer here.
refuse_trust() {
  awk '
    { print; fflush() }
    /: accepted, / { is_on_trust = 1 }
    END { exit is_on_trust ? 3 : 0 }
  '
}

check_program() (
  folder=.verified-build
  install_option=--frozen-lockfile
  case $program in
    examples/*) folder=$program ;;
    packages/*/bins/*)
      make_program_of_package "$program" || exit
      # The lock loses what the tests alone depend on. The other versions stay.
      install_option=--no-frozen-lockfile
      ;;
    packages/*)
      rm -rf "$root/.verified-build"
      node "$root/scripts/lay-out-package.mjs" "$bell" "$root/$program" "$root/.verified-build" || exit
      ;;
  esac
  cd "$root/$folder" && "$bell" install "$install_option" || exit
  # Ctrl-C is for bell alone, so what reads its last words has to start without it.
  trap '' INT
  (trap - INT && run_measured "$bell" check "$@") | refuse_trust
  statuses=("${PIPESTATUS[@]}")
  # A check that fails says more than an answer on trust beside it.
  [ "${statuses[0]}" -eq 0 ] || exit "${statuses[0]}"
  exit "${statuses[1]}"
)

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
