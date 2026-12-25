#!/usr/bin/env bash
# Starts the application for whoever works on it: its database, the server of Vite, and the program itself, whose pages
# are at http://127.0.0.1:8000. Ctrl+C ends each of the three that it started. With arguments it runs one command of the
# program instead, such as dev.sh workflow:list, also beside a program at work. A command starts the database where it
# does not run, and leaves it running, since a server may have come to use it.
#
# It needs Docker, Node.js, and pnpm. The first start writes the file .env, and makes a container for the database that
# DATABASE_URL names there, PostgreSQL or MySQL. That container keeps its rows until somebody removes it. After a swap
# of DATABASE_URL the one of the other database is stopped first, since both take the port 8000. The program runs in the
# network of the container, the same on every machine, and so finds the database on the loopback interface.
set -eu
. "$(dirname "$0")/../../scripts/shared.sh"
here="$root/examples/toolshed"
settings="$here/.env"
photos="$here/photos"
# That of the databases, which nobody but the program reaches.
password=toolshed
postgres_login=postgres:$password
mysql_login=root:$password

for tool in docker node pnpm; do
  command -v "$tool" >/dev/null || fail "no $tool on the PATH"
done
[ "$#" -eq 0 ] || [ -x "$here/.rattlebell/build/toolshed" ] ||
  fail "the program is not built yet: start dev.sh without an argument first"

# 32 random bytes, as the command make-key of the program draws them.
draw_secret() {
  node -p 'require("node:crypto").randomBytes(32).toString("base64url")'
}

[ -e "$settings" ] || cat >"$settings" <<END
# The settings of this machine, which dev.sh wrote. The README says what each is.
APP_ENV=local
APP_KEY=$(draw_secret)
APP_URL=http://127.0.0.1:8000
APP_VITE=http://127.0.0.1:5173/build/
APP_PHOTOS=$photos
# Every address of the container of the database, whose port 8000 this machine alone reaches.
APP_ADDRESS=0.0.0.0:8000
DATABASE_URL=postgres://$postgres_login@127.0.0.1/toolshed
# For MySQL take this line in the place of the one above, and start again:
# DATABASE_URL=mysql://$mysql_login@127.0.0.1/toolshed
MAIL_FROM=Toolshed <toolshed@example.com>
BROADCAST_APP_ID=toolshed
BROADCAST_APP_KEY=toolshed
BROADCAST_APP_SECRET=$(draw_secret)
BROADCAST_ORIGINS=http://127.0.0.1:8000
END

# Each asks for the server that takes connections, which neither image has while it makes its database.
case $(sed -n 's/^DATABASE_URL=//p' "$settings") in
  postgres://* | postgresql://*)
    container=toolshed-dev-postgres
    other_container=toolshed-dev-mysql
    image=postgres:18
    is_ready="pg_isready --host 127.0.0.1"
    ;;
  mysql://*)
    container=toolshed-dev-mysql
    other_container=toolshed-dev-postgres
    image=mysql:9
    is_ready="mysqladmin --host 127.0.0.1 --protocol tcp ping"
    ;;
  *) fail "DATABASE_URL in $settings names neither PostgreSQL nor MySQL" ;;
esac

is_started=""
vite=""
finish() {
  [ -z "$vite" ] || kill "$vite" 2>/dev/null || true
  [ -z "$is_started" ] || docker stop "$container" >/dev/null
}
# A command starts no Vite, and leaves the container running.
[ "$#" -gt 0 ] || trap finish EXIT

# Whether the container is there and runs.
is_running() {
  [ "$(docker container inspect --format '{{.State.Running}}' "$1" 2>/dev/null)" = true ]
}

if ! is_running "$container"; then
  # Both publish the port 8000, so only one of them runs at a time.
  ! is_running "$other_container" || docker stop "$other_container" >/dev/null
  if docker container inspect "$container" >/dev/null 2>&1; then
    docker start "$container" >/dev/null
  else
    # Left to itself, the image of PostgreSQL asks nobody on the loopback interface for the password, and a client that
    # has one takes no session of a server that did not prove to know it.
    docker run --detach --name "$container" --publish 127.0.0.1:8000:8000 \
      --env POSTGRES_PASSWORD="$password" --env POSTGRES_DB=toolshed \
      --env POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 \
      --env MYSQL_ROOT_PASSWORD="$password" --env MYSQL_DATABASE=toolshed "$image" >/dev/null
  fi
  is_started=true
fi
wait_for_server "$container" docker exec "$container" $is_ready

# The program with these arguments. IS_BUILT leaves out the build.
run() {
  SERVER_CONTAINER="$container" WRITABLE_FOLDER="$photos" "$root/scripts/run-program.sh" examples/toolshed "$@"
}

mkdir -p "$photos"
if [ "$#" -gt 0 ]; then
  IS_BUILT=true run "$@"
  exit
fi

(cd "$root" && pnpm install --frozen-lockfile --silent)
(cd "$here/frontend" && pnpm install --frozen-lockfile --silent)
run migrate
IS_BUILT=true run seed
(cd "$here/frontend" && exec node_modules/.bin/vite) &
vite=$!
IS_BUILT=true run
