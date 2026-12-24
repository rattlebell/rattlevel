#!/usr/bin/env bash
# The verified build of every package, of the tests of each package, and of each example: bell check in the image
# rattlebell.com checks a published version in, with the bell and the Bazel of that image and the toolchain each
# program pins. The checkout is mounted read-only: the build runs on a copy inside the container, with each
# rattlebell.lock as it stands. The arguments go to each bell check. Once the installs are through, the exit status is
# the one of the first bell check that fails, which https://rattlebell.com/docs/checking explains under "Exit status",
# or 0.
#
# The test program is checked a package at a time, each time with another main, since the proofs of all its tests at
# once take more than the 16 GB of memory a runner of CI has. So its own main, which picks a task by its arguments, is
# the one part this build leaves out.
set -eu
# Without an example, the loop below has the test program alone.
shopt -s nullglob

# Without the CDPATH of the caller, under which cd may find another folder and print it.
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)

# The digest the tag 0.1.2 of ghcr.io/rattlebell/checker names, as docker pull ghcr.io/rattlebell/checker:0.1.2 prints
# it. No page names the digest the registry pins, so this copy can lag the image of the platform: renew it with each
# newer tag of the image, and read "The verified build" in CONTRIBUTING.md again with the bell that tag brings.
checker_image="ghcr.io/rattlebell/checker@sha256:9f3c6e2e066d06b8dfd6108c7b5e5af178d397ad81385ded93b2f3f54484b47c"

cd -- "$root"

# Each program has a container of its own, which takes its build with it. One fills about 13 GB with the proof kit, and
# in one container each example would add 7 GB.
for program in tests examples/*/; do
  # TINI_KILL_PROCESS_GROUP makes the init of --init pass Ctrl-C on to bell below the shell, so it still reports what it
  # decided.
  docker run --rm --init --platform linux/amd64 --user checker --env HOME=/home/checker \
    --env TINI_KILL_PROCESS_GROUP=1 --env PROGRAM="$program" --volume "$root:/checkout:ro" --workdir /home/checker \
    --entrypoint sh "$checker_image" -euc '
      mkdir project
      # With no condition, so a checkout the container cannot read fails here in place of passing with nothing checked.
      cp -R /checkout/tests project/
      for folder in packages examples; do
        [ ! -d "/checkout/$folder" ] || cp -R "/checkout/$folder" project/
      done
      # Without what an earlier build on the machine left behind, the copy starts as a fresh checkout does.
      find project -name .rattlebell -prune -exec rm -rf {} +
      cd "project/$PROGRAM"
      bell toolchain install --proof-kit --frozen-lockfile
      bell install --frozen-lockfile
      if [ "$PROGRAM" != tests ]; then
        exec bell check "$@"
      fi
      # The modules the tests of several packages share: each one but main that has not the name of a package.
      shared=""
      for file in src/*.rt; do
        module=$(basename "$file" .rt)
        [ "$module" = main ] || [ -d "../packages/$module" ] || shared="$shared $module"
      done
      for folder in ../packages/*/; do
        package=$(basename "$folder")
        echo "The tests of $package:"
        {
          echo "#![dialect(Rust)]"
          printf "mod %s;\n" $shared "$package"
          printf "fn main() {\n    %s::run();\n}\n" "$package"
        } > src/main.rt
        bell check "$@"
      done
    ' sh "$@"
done
