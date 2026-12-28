#!/usr/bin/env bash
# Runs the tests of rattlevel_redis that need a server, the same on a machine and in CI, with no argument: the test
# program with the argument redis-server once for each server, one after the other, in the network of its container, so
# that it reaches the server on the loopback interface. Behind it examples/toolshed runs its checks there, among them
# those of several processes that share the server. The servers are the service containers of the job redis of
# .github/workflows/ci.yml, which are the oldest and the newest version of Redis and of Valkey that
# packages/rattlevel_redis/README.md names, and one PostgreSQL for the rows of the example.
#
# scripts/servers.sh says where the servers come from. The tests change the settings of a server, so each has to be
# there for them alone. Exit 0 is a pass.
set -eu
. "$(dirname "$0")/shared.sh"
. "$(dirname "$0")/servers.sh"

# A server that still loads its data answers an error, which ends the client with 0 all the same.
ask_for_pong() {
  [ "$(docker exec "$1" "$2" ping)" = PONG ]
}

check_server() {
  container=$1
  image=$(read_image "$container")
  case $image in
    redis:*) client=redis-cli ;;
    valkey/valkey:*) client=valkey-cli ;;
    *)
      echo "$image: no server of rattlevel_redis" >&2
      return 1
      ;;
  esac
  wait_for_server "$image" ask_for_pong "$container" "$client"
  export SERVER_CONTAINER="$container"
  "$root/scripts/run-program.sh" tests redis-server &&
    TEST_REDIS_URL=redis://127.0.0.1/0 "$root/scripts/run-program.sh" examples/toolshed test || {
    echo "$image: a test failed" >&2
    return 1
  }
  echo "$image: every test passed"
}

start_servers redis

stores=""
database=""
for container in $containers; do
  case $(read_image "$container") in
    postgis/postgis:*) database=$container ;;
    *) stores="$stores $container" ;;
  esac
done
[ -n "$database" ] || fail "no container of PostgreSQL, where the example keeps its rows"
# While its image makes the first database, the server takes no connection from a network, and then starts again.
wait_for_server PostgreSQL docker exec "$database" pg_isready --host 127.0.0.1
# Each run of the example empties the database before its checks.
TEST_DATABASE_URL=$(make_database "$database" toolshed)
export TEST_DATABASE_URL

failed=0
for container in $stores; do
  # Beside this shell, which a signal then ends at once and not after the tests. The errexit of a part ends that part
  # alone.
  (
    set -e
    check_server "$container"
  ) &
  running=$!
  wait "$running" || failed=1
  running=""
done
[ "$failed" = 0 ] || fail "the tests do not pass on each server"
echo "check-redis.sh: every server passed"
