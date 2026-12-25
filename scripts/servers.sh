# How a check gets its servers, which are the service containers of one job of .github/workflows/ci.yml. A check sources
# this file after shared.sh, and nobody runs it.
#
# CI names the containers of the job in CONTAINERS, with a blank between two. Without them start_servers starts the
# images of that job itself, and they are removed at the end of the check, also after a signal.

# The folder of the check for its files, which goes with it.
work=$(mktemp -d)
mkdir "$work/started"
# The processes of the check beside it, which end with it.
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

containers=${CONTAINERS:-}
[ -n "$containers" ] || [ -z "${CI:-}" ] || fail "CONTAINERS is empty in CI, where ci.yml has to fill it"

# The images of the service containers of the job $1.
list_images() {
  awk -v job="  $1:" '/^  [^ #]/ { is_inside = $0 == job } is_inside && $1 == "image:" { print $2 }' \
    "$root/.github/workflows/ci.yml"
}

# That of each database, which ci.yml gives its servers too.
password="rattlevel"

# Fills containers, unless CI did, with one of each image of the job $1.
start_servers() {
  [ -z "$containers" ] || return 0
  images=$(list_images "$1")
  [ -n "$images" ] || fail "the job $1 of .github/workflows/ci.yml names no image"
  # One after the other in this shell, so that no container starts once the script is on its way out. A signal waits
  # for the container that is about to start, whose id is unknown until then.
  trap 'exit 143' TERM HUP
  for image in $images; do
    started="$work/started/${image//[:\/]/-}"
    docker run --detach --cidfile "$started" --env POSTGRES_PASSWORD="$password" \
      --env MYSQL_ROOT_PASSWORD="$password" --env MARIADB_ROOT_PASSWORD="$password" "$image" >/dev/null
    containers="$containers $(cat "$started")"
  done
}

# The image of the container $1, by which a check names its server.
read_image() {
  docker inspect --format '{{.Config.Image}}' "$1"
}

# The address of the container $1. It has one in each of its networks, a line for each, of which the first serves.
read_address() {
  addresses=$(docker inspect --format '{{range .NetworkSettings.Networks}}{{println .IPAddress}}{{end}}' "$1")
  head -n 1 <<<"$addresses"
}

# Makes the empty database toolshed on the server in the container $1, and prints its URL. A server of MySQL is reached
# by it in the network of its container alone, since a client without TLS may log in on the loopback interface only. For
# PostgreSQL it is the other way round: on that interface its image asks for no password, and the client wants to prove
# one.
make_database() {
  image=$(read_image "$1")
  statement="create database toolshed"
  case $image in
    postgis/postgis:*)
      docker exec "$1" psql --username postgres --command "$statement" >/dev/null || return 1
      login=postgres:$password
      echo "postgresql://$login@$(read_address "$1")/toolshed?sslmode=disable"
      ;;
    *)
      # Either image has a client of its name, which is the scheme of the URL too.
      server=${image%%:*}
      docker exec --env MYSQL_PWD="$password" "$1" "$server" --execute "$statement" >/dev/null || return 1
      login=root:$password
      echo "$server://$login@127.0.0.1/toolshed"
      ;;
  esac
}

# Waits until the server of the image $1 answers, which the other arguments ask as one command.
wait_for_server() {
  asked_image=$1
  shift
  attempts=0
  until "$@" >/dev/null 2>&1; do
    attempts=$((attempts + 1))
    [ "$attempts" -lt 90 ] || {
      echo "$asked_image: the server does not answer" >&2
      return 1
    }
    sleep 1
  done
}
