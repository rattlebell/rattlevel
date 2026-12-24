#!/usr/bin/env bash
# Runs the statements of rattlevel_query on real databases, the same on a machine and in CI, with no argument, and
# compares the rows with the due ones. The databases are the service containers of .github/workflows/ci.yml, which are
# the oldest and the newest version of each server that packages/rattlevel_query/README.md names, each in every mode in
# which it reads quotes and backslashes another way, and the sqlite3 on the PATH.
#
# On PostgreSQL the test program runs them itself, over the driver of rattlevel_postgres, and the tests of that driver
# behind them. Then two processes of it at a time migrate one database. For a database without a driver it writes each
# case as a script, and the client of the image runs that.
#
# CI names its service containers in CONTAINERS, with a blank between two; without them the script starts the images of
# ci.yml itself and removes them at the end. Exit 0 is a pass.
set -eu

# Without the CDPATH of the caller, under which cd may find another folder and print it.
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
# The one ci.yml gives its servers.
password="rattlevel"
work=$(mktemp -d)
mkdir "$work/started"
running=""

finish() {
  status=$?
  # They ignore an interrupt of the script, and would go on without their servers.
  [ -z "$running" ] || kill $running 2>/dev/null || true
  for started in "$work"/started/*; do
    [ ! -s "$started" ] || docker rm --force --volumes "$(cat "$started")" >/dev/null
  done
  rm -rf "$work"
  exit "$status"
}
trap finish EXIT

fail() {
  echo "check-databases.sh: $1" >&2
  exit 1
}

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

# Runs two processes that migrate one database at once, each by its part, and compares the status with which each ends
# with the one due.
migrate_at_once() {
  run_tests postgres-migrator "$address" "$1" &
  first=$!
  run_tests postgres-migrator "$address" "$3" &
  second=$!
  first_status=0
  second_status=0
  wait "$first" || first_status=$?
  wait "$second" || second_status=$?
  [ "$first_status $second_status" = "$2 $4" ] || {
    echo "$image: the processes $1 and $3 ended with $first_status and $second_status, not with $2 and $4" >&2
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
  migrate_at_once twin 0 twin 0
  # The first one ends itself in the middle of a migration, with the status that tells it from a failed test.
  migrate_at_once dying 3 heir 0
}

check_server() {
  container=$1
  image=$(docker inspect --format '{{.Config.Image}}' "$container")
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
  attempts=0
  until echo "select 1;" | run_client "$dialect" "$container" >/dev/null 2>&1; do
    attempts=$((attempts + 1))
    [ "$attempts" -lt 90 ] || {
      echo "$image: the server does not answer" >&2
      return 1
    }
    sleep 1
  done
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
containers=${CONTAINERS:-}
[ -n "$containers" ] || [ -z "${CI:-}" ] || fail "CONTAINERS is empty in CI, where ci.yml has to fill it"

# It builds the program too, which the servers of PostgreSQL then run at the same time.
WRITABLE_FOLDER="$work" "$root/scripts/run-program.sh" tests database-scripts "$work"

failed=0
# Without the .sqliterc of whoever runs it.
cat "$work/sqlite/tables.sql" "$work/sqlite/cases.sql" |
  sqlite3 -init /dev/null :memory: >"$work/sqlite-output" 2>"$work/sqlite-output.err" || true
compare "sqlite $sqlite_version" sqlite "$work/sqlite-output" || failed=1

if [ -z "$containers" ]; then
  images=$(sed -n 's/^ *image: //p' "$root/.github/workflows/ci.yml")
  [ -n "$images" ] || fail ".github/workflows/ci.yml names no image"
  # One after the other in this shell, so that no container starts once the script is on its way out. A signal waits
  # for the container that is about to start, whose id is unknown until then.
  trap 'exit 143' TERM HUP
  for image in $images; do
    started="$work/started/${image//[:\/]/-}"
    docker run --detach --cidfile "$started" --env POSTGRES_PASSWORD="$password" \
      --env MYSQL_ROOT_PASSWORD="$password" --env MARIADB_ROOT_PASSWORD="$password" "$image" >/dev/null
    containers="$containers $(cat "$started")"
  done
fi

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
