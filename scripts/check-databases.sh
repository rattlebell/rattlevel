#!/usr/bin/env bash
# Runs the statements of rattlevel_query on real databases, the same on a machine and in CI, with no argument: builds
# the test program, lets it write each of its cases as a script for the client of a database, runs the scripts, and
# compares the rows with the due ones. The databases are the oldest and the newest version of PostgreSQL, MySQL, and
# MariaDB that packages/rattlevel_query/README.md names, MySQL and MariaDB under each of their quoting modes, and the
# sqlite3 on the PATH.
#
# A server runs in a container, with the client of its image. CI names its service containers by their ids in the
# variables of the table below; for a variable that is not set, the script starts a container and removes it at the end.
# Exit 0 is a pass.
set -eu

# Without the CDPATH of the caller, under which cd may find another folder and print it.
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
bell="$root/node_modules/.bin/bell"
password="rattlevel"
work=$(mktemp -d)

# The dialect, the image, and the variable of the container.
servers="
postgres postgres:15 POSTGRES_OLDEST
postgres postgres:18 POSTGRES_NEWEST
mysql mysql:8.4 MYSQL_OLDEST
mysql mysql:9 MYSQL_NEWEST
mariadb mariadb:10.11 MARIADB_OLDEST
mariadb mariadb:11.8 MARIADB_NEWEST
"

finish() {
  status=$?
  if [ -s "$work/started" ]; then
    xargs docker rm --force --volumes <"$work/started" >/dev/null
  fi
  rm -rf "$work"
  exit "$status"
}
trap finish EXIT

fail() {
  echo "check-databases.sh: $1" >&2
  exit 1
}

# Writes the scripts of a dialect into its folder. The program is one for x86-64 Linux, so elsewhere it runs in a
# container, in the image scripts/check.sh runs the tests in.
write_scripts() {
  mkdir -p "$work/$1"
  if [ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ]; then
    "$root/tests/.rattlebell/build/rattlevel_tests" rattlevel_query "$1" "$work/$1"
  else
    runner_image=$(sed -n 's/^runner_image="\(.*\)"$/\1/p' "$root/scripts/check.sh")
    docker run --rm --platform linux/amd64 --network none --user "$(id -u):$(id -g)" \
      --volume "$root/tests/.rattlebell/build:/build:ro" --volume "$work/$1:/scripts" \
      "$runner_image" /build/rattlevel_tests rattlevel_query "$1" /scripts
  fi
}

# Runs the client of a server in its container. Over TCP, because the server an image fills its folder with at the
# first start listens on its socket alone.
run_client() {
  dialect=$1
  container=$2
  shift 2
  case $dialect in
    postgres)
      docker exec --interactive "$container" psql --host 127.0.0.1 --username postgres --no-psqlrc --quiet \
        --no-align --tuples-only --field-separator "$(printf '\t')" "$@"
      ;;
    *)
      docker exec --interactive --env MYSQL_PWD="$password" "$container" "$dialect" --host 127.0.0.1 --user root \
        --force --batch --raw --skip-column-names --default-character-set utf8mb4 "$@"
      ;;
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

check_server() {
  dialect=$1
  image=$2
  container=$3
  output="$work/${image//[:.]/-}"
  if [ -z "$container" ]; then
    container=$(docker run --detach --env POSTGRES_PASSWORD="$password" --env MYSQL_ROOT_PASSWORD="$password" \
      --env MARIADB_ROOT_PASSWORD="$password" "$image")
    echo "$container" >>"$work/started"
  fi
  attempts=0
  until echo "select 1;" | run_client "$dialect" "$container" >/dev/null 2>&1; do
    attempts=$((attempts + 1))
    [ "$attempts" -lt 90 ] || {
      echo "$image: the server does not answer" >&2
      return 1
    }
    sleep 1
  done
  echo "drop database if exists rattlevel_query; create database rattlevel_query;" |
    sed 's/; /;\n/' | run_client "$dialect" "$container" 2>/dev/null
  if [ "$dialect" = postgres ]; then
    run_client postgres "$container" --dbname rattlevel_query <"$work/postgres/tables.sql"
    run_client postgres "$container" --dbname rattlevel_query <"$work/postgres/cases.sql" \
      >"$output" 2>"$output.err" || true
    compare "$image" postgres "$output"
    return
  fi
  run_client "$dialect" "$container" rattlevel_query <"$work/$dialect/tables.sql"
  for mode in "" ANSI_QUOTES NO_BACKSLASH_ESCAPES; do
    {
      echo "set sql_mode = concat(@@sql_mode, ',$mode');"
      cat "$work/$dialect/cases.sql"
    } | run_client "$dialect" "$container" rattlevel_query >"$output$mode" 2>"$output$mode.err" || true
    compare "$image ${mode:-with its default mode}" "$dialect" "$output$mode"
  done
}

[ -x "$bell" ] || fail "no bell at node_modules/.bin/bell: run pnpm install --frozen-lockfile"
command -v sqlite3 >/dev/null || fail "no sqlite3 on the PATH"
sqlite_version=$(sqlite3 -version | cut -d ' ' -f 1)
[ "$(printf '3.45\n%s\n' "$sqlite_version" | sort -V | head -n 1)" = 3.45 ] ||
  fail "sqlite3 is $sqlite_version, and the package starts at 3.45"

(cd "$root/tests" && "$bell" toolchain install && "$bell" install && "$bell" build)
for dialect in postgres mysql mariadb sqlite; do
  write_scripts "$dialect"
done

failed=0
cat "$work/sqlite/tables.sql" "$work/sqlite/cases.sql" |
  sqlite3 :memory: >"$work/sqlite-output" 2>"$work/sqlite-output.err" || true
compare "sqlite $sqlite_version" sqlite "$work/sqlite-output" || failed=1

# Each server works for itself, so they run side by side. The errexit of a part ends that part alone.
touch "$work/started"
running=""
while read -r dialect image variable; do
  [ -n "$dialect" ] || continue
  (
    set -e
    check_server "$dialect" "$image" "${!variable:-}"
  ) &
  running="$running $!"
done <<<"$servers"
for process in $running; do
  wait "$process" || failed=1
done
[ "$failed" = 0 ] || fail "a database refuses a statement or answers other rows"
echo "check-databases.sh: every database passed"
