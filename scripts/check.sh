#!/usr/bin/env bash
# The check of the repository that builds and tests, the same on a machine and in CI, with no
# argument: the tests of the release scripts in scripts/release pass; every package is wired into the
# test program, depends on nothing but packages of the scope rattlebell and beasync at its one version,
# carries the root LICENSE and proofs/Lib.antt, starts each module but src/lib.rt with the dialect line,
# holds no unsafe and no circle of modules, and passes the local rules of a publish; then each example pins
# the toolchain of the test program and builds, and the test program builds and runs. Exit 0 is a pass.
# scripts/check-verified-build.sh is the other check.
set -eu

# Without the CDPATH of the caller, under which cd may find another folder and print it.
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
bell="$root/node_modules/.bin/bell"

# The distroless image bell builds in: COMPILER_CONTAINER_IMAGE in apps/cli/src/toolchain/container.ts of
# rattlebell/rattlebell at the bell version package.json pins. No command of bell prints it, so the step
# that compares the runner image with the one of bell holds it to the copy in node_modules of that bell.
runner_image="gcr.io/distroless/static-debian13@sha256:7f8dc7b7524fd10b4b855490a1837aacb4fb0be153f80e181c56902210f6a94f"

finish() {
  status=$?
  if [ "$status" -ne 0 ]; then
    echo "check.sh: step \"$step\" failed" >&2
  fi
  exit "$status"
}
trap finish EXIT

fail() {
  echo "check.sh: $1" >&2
  exit 1
}

step="test the release scripts"
node --test "$root"/scripts/release/*.test.mjs

step="find bell"
[ -x "$bell" ] || fail "no bell at node_modules/.bin/bell: run pnpm install --frozen-lockfile"

step="compare the runner image with the one of bell"
grep -Fq "$runner_image" "$root/node_modules/rattlebell/dist/bell.mjs" ||
  fail "runner_image is not COMPILER_CONTAINER_IMAGE of node_modules/rattlebell/dist/bell.mjs: copy that constant into it"

step="wire every package into the test program"
for dir in "$root"/packages/*/; do
  [ -d "$dir" ] || continue
  name=$(basename "$dir")
  node -e '
    const [manifest, name] = process.argv.slice(1);
    const dependency = (require(manifest).dependencies ?? {})["rattlebell__" + name];
    process.exit(dependency?.path === "../packages/" + name ? 0 : 1);
  ' "$root/tests/rattlebell.json" "$name" ||
    fail "packages/$name: tests/rattlebell.json has no dependency rattlebell__$name with the path ../packages/$name"
  # The whole line as main writes it, so a call in a comment or of a longer name does not count. The build
  # refuses the call without its mod line.
  grep -Fqx "    $name::run();" "$root/tests/src/main.rt" ||
    fail "packages/$name: tests/src/main.rt does not call $name::run(); on a line of its own"
done

step="hold each package to the dependencies CONTRIBUTING.md allows"
for dir in "$root"/packages/*/; do
  [ -d "$dir" ] || continue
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
  [ -d "$dir" ] || continue
  for file in LICENSE proofs/Lib.antt; do
    cmp -s "$root/$file" "$dir/$file" ||
      fail "packages/$(basename "$dir")/$file is missing or differs from the root $file"
  done
done

step="hold each module of a package to the dialect, to no unsafe, and to no circle"
faults=$(node -e '
  const { globSync, readFileSync } = require("node:fs");
  const { dirname, join } = require("node:path");
  const root = process.argv[1];
  const unsafeUse = /\bunsafe\s*(?:[{(]|fn\b|impl\b|trait\b|extern\b)/;
  const modulesInOneUse = /\buse crate::(?:\{|[\w:]*\{[^}]*::)/;
  const files = globSync("packages/*/src/**/*.rt", { cwd: root }).sort();
  const found = [];
  // The file of the module a path below `crate` lies in: the longest start of the path that is a file.
  const findModule = (source, path) => {
    const names = path.split("::");
    while (names.length > 0 && !files.includes(`${source}/${names.join("/")}.rt`)) names.pop();
    return `${source}/${names.join("/")}.rt`;
  };
  const usedBy = new Map();
  for (const file of files) {
    const text = readFileSync(join(root, file), "utf8");
    // The plain root is src/lib.rt alone; every other module starts with the dialect line.
    const plainRoot = file.split("/").slice(2).join("/") === "src/lib.rt";
    if (!plainRoot && text.split("\n", 1)[0].replace(/\r$/, "") !== "#![dialect(Rust)]")
      found.push(`${file}: does not start with #![dialect(Rust)], which rule 1 asks of every module but src/lib.rt`);
    if (unsafeUse.test(text)) found.push(`${file}: holds unsafe, which rule 6 forbids`);
    if (modulesInOneUse.test(text))
      found.push(`${file}: names several modules in one use line, where rule 10 asks for a line each`);
    const source = file.split("/").slice(0, 3).join("/");
    const paths = [...text.matchAll(/(?<!\$)\bcrate::([\w:]+)/g)].map((match) => match[1]);
    const modules = new Set(paths.map((path) => findModule(source, path)));
    // A module may use the one that lists it, which stands beside its folder.
    usedBy.set(file, [...modules].filter((module) => module !== file && module !== `${dirname(file)}.rt`));
  }
  const done = new Set();
  const follow = (file, trail) => {
    if (trail.includes(file)) {
      const circle = [...trail.slice(trail.indexOf(file)), file];
      found.push(`${circle.join(" uses ")}, a circle, which rule 10 forbids`);
      return;
    }
    if (done.has(file)) return;
    for (const module of usedBy.get(file) ?? []) follow(module, [...trail, file]);
    done.add(file);
  };
  for (const file of files) follow(file, []);
  console.log(found.join("\n"));
' "$root")
[ -z "$faults" ] || { printf "%s\n" "$faults" >&2; fail "the modules named above break rules 1, 6, and 10 of CONTRIBUTING.md"; }

# Packs each package in memory and checks it by the rules of a publish, with no login, no request, and no file.
step="check each package as a publish would"
for dir in "$root"/packages/*/; do
  [ -d "$dir" ] || continue
  (cd "$dir" && "$bell" publish --dry-run)
done

for dir in "$root"/examples/*/ "$root"/tests/; do
  [ -d "$dir" ] || continue
  program=${dir#"$root/"}
  program=${program%/}
  step="hold $program to the toolchain of the test program"
  node -e '
    const [manifest, tests] = process.argv.slice(1);
    process.exit(require(manifest).rattle === require(tests).rattle ? 0 : 1);
  ' "$dir/rattlebell.json" "$root/tests/rattlebell.json" ||
    fail "$program/rattlebell.json pins another toolchain than tests/rattlebell.json"
  cd "$dir"
  step="bell toolchain install in $program"
  "$bell" toolchain install
  step="bell install in $program"
  "$bell" install
  step="bell build in $program"
  "$bell" build
done

# The tests reach no host but the loopback interface, which stands without a network too.
step="run the test program"
build="$root/tests/.rattlebell/build"
if [ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ]; then
  "$build/rattlevel_tests"
else
  docker run --rm --platform linux/amd64 --network none \
    --volume "$build:/build:ro" "$runner_image" /build/rattlevel_tests
fi
echo "check.sh: every package passed"
