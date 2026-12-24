#!/usr/bin/env bash
# Runs the statements of rattlevel_query on real databases, the same on a machine and in CI, with no argument: lets the
# test program write each of its cases as a script for the client of a database, runs the scripts, and compares the rows
# with the due ones. The databases are the service containers of the job check of .github/workflows/ci.yml, which are
# the oldest and the newest version of each server that packages/rattlevel_query/README.md names, each in every mode in
# which it reads quotes and backslashes another way, and the sqlite3 on the PATH.
#
# Each server is asked through the client of its image. scripts/servers.sh says where the servers come from. Exit 0 is a
# pass.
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
  case $dialect in
    postgres)
      docker exec --interactive --env PGOPTIONS=--client-min-messages=warning "$container" psql --host 127.0.0.1 \
        --username postgres --no-psqlrc --quiet --no-align --tuples-only --field-separator "$(printf '\t')" "$@"
      ;;
    *)
      docker exec --interactive --env MYSQL_PWD="$password" "$container" "$dialect" --host 127.0.0.1 --user root \
        --force --batch --raw --skip-column-names --default-character-set utf8mb4 "$@"
      ;;
  esac
}

# The statements that put a session of a server into each of its modes, one on each line.
list_modes() {
  case $1 in
    postgres)
      echo "set standard_conforming_strings = on;"
      echo "set standard_conforming_strings = off;"
      ;;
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

ask_for_one() {
  echo "select 1;" | run_client "$1" "$2"
}

check_server() {
  container=$1
  image=$(read_image "$container")
  case $image in
    postgis/postgis:*) dialect=postgres ;;
    *) dialect=${image%%:*} ;;
  esac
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
[ "$failed" = 0 ] || fail "a database refuses a statement or answers other rows"
echo "check-databases.sh: every database passed"
