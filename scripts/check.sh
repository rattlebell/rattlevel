#!/usr/bin/env bash
# The check of the repository that builds and tests, the same on a machine and in CI, with no
# argument: the tests of the scripts pass, among them those of dev.sh, of the pages, and of the order of the slices
# of examples/toolshed; every package is linked under "The packages" in README.md, is wired into the test
# program, depends on nothing but packages of the scope rattlebell and beasync at its one version,
# carries the root LICENSE and proofs/Lib.antt, starts each module but src/lib.rt with the dialect line, holds
# no unsafe and no circle of modules, and passes the local rules of a publish; rattlevel gives on what the core
# packages show, and each Rust block of its README stands in a source that is compiled; then each example pins the
# toolchain of the test program, builds, and passes the check it runs on itself with the argument test, the test
# program builds and runs, on x86-64 Linux both start and end as processes of their own as
# scripts/check-processes.mjs asks, and each program in tests/refused is refused. Exit 0 is a pass.
# scripts/check-verified-build.sh, scripts/check-databases.sh, and scripts/check-redis.sh are the other checks.
set -eu
. "$(dirname "$0")/shared.sh"
bell="$root/node_modules/.bin/bell"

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
[ -x "$bell" ] || fail "no bell at node_modules/.bin/bell: run pnpm install --frozen-lockfile"

step="name every package in README.md"
# The section alone, since a later one can link a package too.
packages_section=$(awk '/^## / { is_inside = $0 == "## The packages" } is_inside' "$root/README.md")
for dir in "$root"/packages/*/; do
  name=$(basename "$dir")
  printf "%s\n" "$packages_section" | grep -F "](packages/$name/README.md)" >/dev/null ||
    fail "packages/$name: \"The packages\" in README.md does not link packages/$name/README.md"
done

step="wire every package into the test program"
test_modules=$(test_modules_of $(ls "$root/packages"))
for dir in "$root"/packages/*/; do
  name=$(basename "$dir")
  node -e '
    const [manifest, name] = process.argv.slice(1);
    const dependency = (require(manifest).dependencies ?? {})["rattlebell__" + name];
    process.exit(dependency?.path === "../packages/" + name ? 0 : 1);
  ' "$root/tests/rattlebell.json" "$name" ||
    fail "packages/$name: tests/rattlebell.json has no dependency rattlebell__$name with the path ../packages/$name"
  grep -Fqx "$name" <<<"$test_modules" ||
    fail "packages/$name: tests/src/main.rt has no line mod $name;"
done

step="wire every module of tests into the test program"
# The verified build knows such a module for the tests of a package by its name alone.
stray_modules=$(sed -nE 's/^mod (.+_of_.+);.*/\1/p' "$root/tests/src/main.rt" | grep -Fvx "$test_modules" || true)
[ -z "$stray_modules" ] ||
  fail "tests/src/main.rt: ${stray_modules//$'\n'/, } names no package after _of_, as <part>_of_<package> does"
for module in $test_modules; do
  # The whole line as main writes it, so a call in a comment or of a longer name does not count.
  grep -Fqx "    $module::run();" "$root/tests/src/main.rt" ||
    fail "tests/src/main.rt does not call $module::run(); on a line of its own"
  # The verified build of one module leaves out every other one, so a line whose code names two builds for neither. A
  # comment may name several, each of which keeps the line.
  ! sed 's@//.*@@' "$root/tests/src/main.rt" | grep -Fw "$module" |
    grep -Fw -f <(grep -Fvx "$module" <<<"$test_modules") ||
    fail "the line above of tests/src/main.rt names $module and another module of tests, so give each a line of its own"
done

step="keep what a module of tests uses in its verified build"
# The modules of tests whose verified build keeps the line of tests/src/main.rt: those it names, or all of them.
keeping() {
  { grep -owF "$test_modules" <<<"$1" || echo "$test_modules"; } | sort -u
}
while read -r line; do
  module=$(sed -E "s/^mod ([a-z0-9_]+);.*/\1/" <<<"$line")
  # The lines of the modules that use this one, and the other lines of main.rt that do.
  while read -r user; do
    lacking=$(comm -13 <(keeping "$line") <(keeping "$user") | paste -sd " " -)
    [ -z "$lacking" ] ||
      fail "tests/src/main.rt: \"$user\" uses \"$line\", which the verified build leaves out for: $lacking"
  done < <(
    grep -rlw "crate::$module" "$root/tests/src" --include="*.rt" |
      sed -E "s@^$root/tests/src/([a-z0-9_]+).*@^mod \1;@" | sort -u | grep -f - "$root/tests/src/main.rt" || true
    grep -vE "^(mod|//)" "$root/tests/src/main.rt" | grep -E "(^|[^a-z0-9_])$module::" || true
  )
done < <(grep "^mod " "$root/tests/src/main.rt")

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

step="hold each module of a package to the dialect and to no unsafe"
faults=$(node -e '
  const { globSync, readFileSync } = require("node:fs");
  const { join } = require("node:path");
  const root = process.argv[1];
  const unsafeUse = /\bunsafe\s*(?:[{(]|fn\b|impl\b|trait\b|extern\b)/;
  const found = [];
  for (const file of globSync("packages/*/src/**/*.rt", { cwd: root }).sort()) {
    const text = readFileSync(join(root, file), "utf8");
    // The plain root is src/lib.rt alone; every other module starts with the dialect line.
    const plainRoot = file.split("/").slice(2).join("/") === "src/lib.rt";
    if (!plainRoot && text.split("\n", 1)[0].replace(/\r$/, "") !== "#![dialect(Rust)]")
      found.push(`${file}: does not start with #![dialect(Rust)], which rule 1 asks of every module but src/lib.rt`);
    if (unsafeUse.test(text)) found.push(`${file}: holds unsafe, which rule 6 forbids`);
  }
  console.log(found.join("\n"));
' "$root")
[ -z "$faults" ] || { printf "%s\n" "$faults" >&2; fail "the modules named above break rules 1 and 6 of CONTRIBUTING.md"; }

step="refuse a circle of modules"
node "$root/scripts/check-modules.mjs" ||
  fail "the modules named above break rule 10 of CONTRIBUTING.md"

step="give on in rattlevel what the core packages show"
node "$root/scripts/check-given-on.mjs" ||
  fail "packages/rattlevel gives on every public name of the core packages, and examples/tour calls every macro"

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

step="build and run the test program"
"$root/scripts/run-program.sh" tests

step="start and end the programs as processes"
if [ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ]; then
  node "$root/scripts/check-processes.mjs" "$root/examples/hello/.rattlebell/build/hello" \
    "$root/tests/.rattlebell/build/rattlevel_tests"
else
  echo "check.sh: left out scripts/check-processes.mjs, which needs x86-64 Linux: CI runs it"
fi

step="hold the refused programs to their errors"
node "$root/scripts/check-refused.mjs"
echo "check.sh: every package passed"
