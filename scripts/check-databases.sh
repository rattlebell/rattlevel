#!/usr/bin/env bash
# Runs the statements of rattlevel_query on real databases, the same on a machine and in CI, with no argument, and
# compares the rows with the due ones. The databases are the service containers of the job check of
# .github/workflows/ci.yml, which are the oldest and the newest version of each server that
# packages/rattlevel_query/README.md names, each in every mode in which it reads quotes and backslashes another way, and
# the sqlite3 on the PATH.
#
# On PostgreSQL the test program runs them itself, over the driver of rattlevel_postgres, and behind them the models of
# rattlevel_database and the tests of that driver. Then two processes of it at a time migrate one database, and two at a
# time share the jobs of one queue. For a database without a driver it writes each case as a script, and the client of
# the image runs that.
#
# scripts/servers.sh says where the servers come from. Exit 0 is a pass.
set -eu
. "$(dirname "$0")/shared.sh"
. "$(dirname "$0")/servers.sh"

# The one ci.yml gives its servers.
password="rattlevel"

# Runs the client of a server in its container. Over TCP, because the server an image fills its folder with at the
# first start listens on its socket alone.
run_client() {
  dialect=$1
  container=$2
  shift 2
  docker exec --interactive --env MYSQL_PWD="$password" "$container" "$dialect" --host 127.0.0.1 --user root \
    --force --batch --raw --skip-column-names --default-character-set utf8mb4 "$@"
}

# The statements that put a session of a server into each of its modes, one on each line.
list_modes() {
  case $1 in
    mysql | mariadb)
      echo "set sql_mode = @@global.sql_mode;"
      echo "set sql_mode = concat(@@global.sql_mode, ',ANSI_QUOTES');"
      echo "set sql_mode = concat(@@global.sql_mode, ',NO_BACKSLASH_ESCAPES');"
      ;;
    *) return 1 ;;
  esac
}

# Compares what a client answered with the rows due.
compare() {
  label=$1
  dialect=$2
  output=$3
  if [ -s "$output.err" ]; then
    echo "$label: the client reports" >&2
    head -n 40 "$output.err" >&2
    return 1
  fi
  if ! diff -u --label "due" --label "$label" "$work/$dialect/rows.txt" "$output" >"$output.diff"; then
    head -n 80 "$output.diff" >&2
    return 1
  fi
  echo "$label: $(grep -c '^== ' "$output") cases passed"
}

# Runs the test program with the arguments on the server of `check_driver`, whose image stands before each line of it.
run_tests() {
  IS_BUILT=true SERVER_CONTAINER="$container" "$root/scripts/run-program.sh" tests "$@" 2>&1 | sed "s|^|$image: |"
}

# Runs two processes of the task on one database at once, each by its part, and compares the status with which each ends
# with the one due.
run_at_once() {
  task=$1
  shift
  run_tests "$task" "$address" "$1" &
  first=$!
  run_tests "$task" "$address" "$3" &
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

# Runs the test program on a server of PostgreSQL. It waits for the server, and makes the databases it needs.
check_driver() {
  container=$1
  image=$2
  # Not the loopback interface, to whose callers the image gives a session without a password. A container has an
  # address in each of its networks, a line for each, of which the first serves.
  addresses=$(docker inspect --format '{{range .NetworkSettings.Networks}}{{println .IPAddress}}{{end}}' "$container")
  read -r address <<<"$addresses"
  set -o pipefail
  run_tests postgres-driver "$address"
  # The dying one ends itself in the middle of a migration or a job, with the status that tells it from a failed test.
  for task in postgres-migrator postgres-worker; do
    run_at_once "$task" twin 0 twin 0
    run_at_once "$task" dying 3 heir 0
  done
}

ask_for_one() {
  echo "select 1;" | run_client "$1" "$2"
}

check_server() {
  container=$1
  image=$(read_image "$container")
  case $image in
    postgis/postgis:*)
      check_driver "$container" "$image"
      return
      ;;
  esac
  dialect=${image%%:*}
  modes=$(list_modes "$dialect") || {
    echo "$image: no database of rattlevel_query" >&2
    return 1
  }
  wait_for_server "$image" ask_for_one "$dialect" "$container"
  printf '%s\n' "drop database if exists rattlevel_query;" "create database rattlevel_query;" |
    run_client "$dialect" "$container"
  run_client "$dialect" "$container" rattlevel_query <"$work/$dialect/tables.sql"
  output="$work/$container-output"
  while read -r mode; do
    { echo "$mode" && cat "$work/$dialect/cases.sql"; } |
      run_client "$dialect" "$container" rattlevel_query >"$output" 2>"$output.err" || true
    compare "$image after $mode" "$dialect" "$output"
  done <<<"$modes"
}

command -v sqlite3 >/dev/null || fail "no sqlite3 on the PATH"
sqlite_version=$(sqlite3 -version | cut -d ' ' -f 1)
[ "$(printf '3.45\n%s\n' "$sqlite_version" | sort -V | head -n 1)" = 3.45 ] ||
  fail "sqlite3 is $sqlite_version, and the package starts at 3.45"

# It builds the program too, which the servers of PostgreSQL then run at the same time.
WRITABLE_FOLDER="$work" "$root/scripts/run-program.sh" tests database-scripts "$work"

failed=0
# Without the .sqliterc of whoever runs it.
cat "$work/sqlite/tables.sql" "$work/sqlite/cases.sql" |
  sqlite3 -init /dev/null :memory: >"$work/sqlite-output" 2>"$work/sqlite-output.err" || true
compare "sqlite $sqlite_version" sqlite "$work/sqlite-output" || failed=1

start_servers check --env POSTGRES_PASSWORD="$password" --env MYSQL_ROOT_PASSWORD="$password" \
  --env MARIADB_ROOT_PASSWORD="$password"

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
