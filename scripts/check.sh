#!/usr/bin/env bash
# The check of the repository that builds and tests, the same on a machine and in CI, with no argument. The lines
# `step=` name what it holds, each where it holds it, and a failure tells its step. Exit 0 is a pass.
# scripts/check-verified-build.sh, scripts/check-databases.sh, and scripts/check-redis.sh are the other checks.
set -eu
. "$(dirname "$0")/shared.sh"

finish() {
  status=$?
  if [ "$status" -ne 0 ]; then
    echo "check.sh: step \"$step\" failed" >&2
  fi
  exit "$status"
}
trap finish EXIT

step="test the scripts"
node --test "$root"/scripts/*.test.mjs "$root"/scripts/release/*.test.mjs

step="find bell"
find_bell

step="name every package in README.md"
# The section alone, since a later one can link a package too.
packages_section=$(awk '/^## / { is_inside = $0 == "## The packages" } is_inside' "$root/README.md")
for dir in "$root"/packages/*/; do
  name=$(basename "$dir")
  printf "%s\n" "$packages_section" | grep -F "](packages/$name/README.md)" >/dev/null ||
    fail "packages/$name: \"The packages\" in README.md does not link packages/$name/README.md"
done

step="wire every package into the test program"
test_modules=$(list_test_modules)
for dir in "$root"/packages/*/; do
  name=$(basename "$dir")
  node -e '
    const [manifest, name] = process.argv.slice(1);
    const dependency = (require(manifest).dependencies ?? {})["rattlebell__" + name];
    process.exit(dependency?.path === "../packages/" + name ? 0 : 1);
  ' "$root/tests/rattlebell.json" "$name" ||
    fail "packages/$name: tests/rattlebell.json has no dependency rattlebell__$name with the path ../packages/$name"
done
for name in $(ls "$root/packages") $(cd "$root/tests/src" && grep -l "^pub fn run() {" -- *.rt | sed 's/\.rt$//'); do
  grep -Fqx "$name" <<<"$test_modules" ||
    fail "tests/src/main.rt does not call $name::run(); on a line of its own"
done

step="keep the modules of tests apart from each other"
# A share of the verified build holds some of them, and each line of main.rt but those that name another one.
for module in $test_modules; do
  users=$(grep -rlwF "crate::$module" "$root/tests/src" --include="*.rt" |
    grep -vE "/tests/src/$module(/|\.rt$)" | paste -sd " " -)
  [ -z "$users" ] ||
    fail "$module holds the tests of a package, so nothing beside them uses it, as here: ${users//"$root/"/}"
done
doubled_lines=$(list_lines_of_test_modules | cut -d: -f1 | uniq -d | paste -sd " " -)
[ -z "$doubled_lines" ] ||
  fail "tests/src/main.rt names two modules of tests in one line, so give each a line of its own: $doubled_lines"

step="hold each package to the dependencies CONTRIBUTING.md allows"
for dir in "$root"/packages/*/; do
  refused=$(node -e '
    // bell publishes the entries of both keys as the dependencies of the package.
    const { dependencies = {}, unsafeDependencies = {} } = require(process.argv[1]);
    const isAllowed = ([name, wanted]) =>
      name.startsWith("rattlebell__") || (name === "beasync" && wanted === "0.1.0");
    const refused = [...Object.entries(dependencies), ...Object.entries(unsafeDependencies)].filter(
      (dependency) => !isAllowed(dependency),
    );
    console.log(refused.map(([name, wanted]) => `${name} at ${JSON.stringify(wanted)}`).join(", "));
  ' "$dir/rattlebell.json")
  [ -z "$refused" ] ||
    fail "packages/$(basename "$dir") may depend on rattlebell__* and on beasync at \"0.1.0\" alone, not on $refused"
done

step="compare the files every package carries with those of the root"
for dir in "$root"/packages/*/; do
  for file in LICENSE proofs/Lib.antt; do
    cmp -s "$root/$file" "$dir/$file" ||
      fail "packages/$(basename "$dir")/$file is missing or differs from the root $file"
  done
done
for dir in "$root"/packages/*/bins/*/; do
  cmp -s "$root/proofs/Lib.antt" "$dir/proofs/Lib.antt" ||
    fail "${dir#"$root/"}proofs/Lib.antt is missing or differs from the root proofs/Lib.antt"
done

step="hold each module of a package to its rules"
node "$root/scripts/check-modules.mjs" ||
  fail "the modules named above break the rules of CONTRIBUTING.md that each line names"

step="keep room for a new case in each public enum"
node "$root/scripts/check-growing-enums.mjs" ||
  fail "a public enum carries #[non_exhaustive], or scripts/check-growing-enums.mjs names it as closed on purpose"

step="give on in rattlevel what the core packages show"
node "$root/scripts/check-given-on.mjs" ||
  fail "packages/rattlevel gives on every public name of the core packages, and examples/tour calls every macro"

step="hold the starters in the program rattlevel to their files"
node "$root/scripts/write-starters.mjs" --check ||
  fail "a module of the program rattlevel is behind its source: run node scripts/write-starters.mjs"

step="hold the code in the README of rattlevel to a source"
node "$root/scripts/check-readme-code.mjs" ||
  fail "packages/rattlevel/README.md shows the code named above, which no source holds word for word"

# Packs each package in memory and checks it by the rules of a publish, with no login, no request, and no file.
step="check each package as a publish would"
for dir in "$root"/packages/*/; do
  (cd "$dir" && "$bell" publish --dry-run)
done

for dir in "$root"/examples/*/; do
  program=${dir#"$root/"}
  program=${program%/}
  step="hold $program to the toolchain of the test program"
  node -e '
    const [manifest, tests] = process.argv.slice(1);
    process.exit(require(manifest).rattle === require(tests).rattle ? 0 : 1);
  ' "$dir/rattlebell.json" "$root/tests/rattlebell.json" ||
    fail "$program/rattlebell.json pins another toolchain than tests/rattlebell.json"
  step="build $program and run it with the argument test"
  "$root/scripts/run-program.sh" "$program" test
done

# Before the refused programs, whose script empties the folder .rattlebell that holds the copy.
step="make a part of each kind in a copy of the tour"
program_start=by-bell
if runs_programs; then
  program_start=directly
fi
node "$root/scripts/check-make.mjs" "$bell" "$program_start"
step="build the copy of the tour and run it with the argument test"
"$root/scripts/run-program.sh" .rattlebell/made test

step="build and run the test program"
"$root/scripts/run-program.sh" tests

step="build the program rattlevel in a project that depends on its package"
build_rattlevel

if runs_programs; then
  step="start and end the programs as processes"
  node "$root/scripts/check-processes.mjs" "$root/examples/hello/.rattlebell/build/hello" \
    "$root/tests/.rattlebell/build/rattlevel_tests" "$rattlevel"
  step="make a new project of each choice, build it, and ask its first page"
  node "$root/scripts/check-new-projects.mjs" "$bell" "$rattlevel"
  step="hold examples/tour to a new project"
  node "$root/scripts/check-tour.mjs" "$rattlevel" ||
    fail "examples/tour is the project that rattlevel new writes, and what the README of rattlevel adds to it"
else
  echo "check.sh: left out scripts/check-processes.mjs, scripts/check-new-projects.mjs, and scripts/check-tour.mjs," \
    "which need x86-64 Linux: CI runs them"
fi

step="hold the refused programs to their errors"
make_project .rattlebell
(cd "$root/.rattlebell" && "$bell" install --frozen-lockfile)
node "$root/scripts/check-refused.mjs" "$bell"
echo "check.sh: every package passed"
