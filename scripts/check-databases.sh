#!/usr/bin/env bash
# Runs the statements of rattlevel_query on real databases, the same on a machine and in CI, with no argument, and
# compares the rows with the due ones. The databases are the service containers of the job check of
# .github/workflows/ci.yml, which are the oldest and the newest version of each server that
# packages/rattlevel_query/README.md names, each in every mode in which it reads quotes and backslashes another way, and
# the sqlite3 on the PATH.
#
# On a server the test program runs them itself, over the driver of rattlevel_postgres or rattlevel_mysql, and behind
# them the models of rattlevel_database and the tests of that driver. Then two processes of it at a time migrate one
# database, and two at a time share the jobs of one queue. At last examples/toolshed runs its checks there, and a project
# that `rattlevel new` wrote for this database migrates it.
#
# The driver of rattlevel_sqlite needs no server, so scripts/check.sh runs its tests. It stands on a port of SQLite, so
# here the test program writes the cases as a script too, and sqlite3 answers it with the same due rows.
#
# scripts/servers.sh says where the servers come from, and the test program waits for each. Exit 0 is a pass.
set -eu
. "$(dirname "$0")/shared.sh"
. "$(dirname "$0")/servers.sh"

# Runs the cases on sqlite3, without the .sqliterc of whoever runs it, and compares what it answers with the rows due.
check_sqlite() {
  label="sqlite $sqlite_version"
  output="$work/output"
  cat "$work/tables.sql" "$work/cases.sql" | sqlite3 -init /dev/null :memory: >"$output" 2>"$output.err" || true
  if [ -s "$output.err" ]; then
    echo "$label: sqlite3 reports" >&2
    head -n 40 "$output.err" >&2
    return 1
  fi
  if ! diff -u --label "due" --label "$label" "$work/rows.txt" "$output" >"$output.diff"; then
    head -n 80 "$output.diff" >&2
    return 1
  fi
  echo "$label: $(grep -c '^== ' "$output") cases passed"
}

# Runs the program in the folder $1 with the other arguments on the server of `check_server`, whose image stands before
# each line of it.
run_program() {
  IS_BUILT=true SERVER_CONTAINER="$container" "$root/scripts/run-program.sh" "$@" 2>&1 | sed "s|^|$image: |"
}

# Runs two processes of the task on one database at once, each by its part, and compares the status with which each ends
# with the one due.
run_at_once() {
  task=$1
  shift
  run_program tests "$task" "$address" "$1" &
  first=$!
  run_program tests "$task" "$address" "$3" &
  second=$!
  first_status=0
  second_status=0
  wait "$first" || first_status=$?
  wait "$second" || second_status=$?
  [ "$first_status $second_status" = "$2 $4" ] || {
    echo "$image: $task $1 and $3 ended with $first_status and $second_status, not with $2 and $4" >&2
    return 1
  }
}

# Runs the test program on the server in the container $1, which waits for the server and makes the databases it needs,
# and then the example and the new project, whose name is that of the driver.
check_server() {
  container=$1
  image=$(read_image "$container")
  case $image in
    postgis/postgis:*) driver=postgres ;;
    mysql:* | mariadb:*) driver=mysql ;;
    *)
      echo "$image: no database of rattlevel_query" >&2
      return 1
      ;;
  esac
  # Not the loopback interface, to whose callers the image of PostgreSQL gives a session without a password.
  address=$(read_address "$container")
  set -o pipefail
  run_program tests "$driver-driver" "$address"
  # The dying one ends itself in the middle of a migration or a job, with the status that tells it from a failed test.
  for task in "$driver-migrator" "$driver-worker"; do
    run_at_once "$task" twin 0 twin 0
    run_at_once "$task" dying 3 heir 0
  done
  url=$(make_database "$container" toolshed)
  TEST_DATABASE_URL="$url" run_program examples/toolshed test
  if runs_programs; then
    url=$(make_database "$container" club)
    SERVER_DATABASE_URL="$url" run_program ".new-projects/$driver" migrate
  fi
}

require_tools sqlite3
find_bell
sqlite_version=$(sqlite3 -version | cut -d ' ' -f 1)
[ "$(printf '3.45\n%s\n' "$sqlite_version" | sort -V | head -n 1)" = 3.45 ] ||
  fail "sqlite3 is $sqlite_version, and the package starts at 3.45"

# Each run builds its program too, which the servers then run at the same time.
WRITABLE_FOLDER="$work" "$root/scripts/run-program.sh" tests database-scripts "$work"
"$root/scripts/run-program.sh" examples/toolshed test
if runs_programs; then
  build_rattlevel
  node "$root/scripts/make-database-projects.mjs" "$bell" "$rattlevel"
else
  echo "check-databases.sh: left out the new projects, which need x86-64 Linux: CI runs them"
fi

failed=0
check_sqlite || failed=1

start_servers check

# Each server works for itself, so they run side by side. The errexit of a part ends that part alone.
for container in $containers; do
  (
    set -e
    check_server "$container"
  ) &
  running="$running $!"
done
for process in $running; do
  wait "$process" || failed=1
done
running=""
[ "$failed" = 0 ] || fail "a database did not pass"
echo "check-databases.sh: every database passed"
