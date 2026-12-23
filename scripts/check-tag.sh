#!/usr/bin/env bash
# Checks a release tag <name>-v<version> and prints <name> alone on stdout when it holds: the tagged
# commit is on the first-parent line of origin/main, and the folder packages/<name> has a manifest of
# that version and a CHANGELOG.md with the section of that version, which names every pull request of
# the package merged up to that commit that the changelog reads. The clone has to be whole and to
# stand on the tagged commit. Every complaint goes to stderr.
set -eu

fail() {
  echo "check-tag.sh: $1" >&2
  exit 1
}

[ "$#" -eq 1 ] || fail "usage: scripts/check-tag.sh <name>-v<version>"
tag=$1
# Without the CDPATH of the caller, under which cd may find another folder and print it.
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)

case "$tag" in
  *-v*) ;;
  *) fail "tag $tag is not of the form <name>-v<version>" ;;
esac
name=${tag%%-v*}
version=${tag#*-v}

commit=$(git -C "$root" rev-parse --verify --quiet "refs/tags/$tag^{commit}") ||
  fail "tag $tag does not exist in this clone"
# The tip of a merged branch is an ancestor of main too, but its own first-parent line, on which the changelog looks for
# the merged pull requests, lacks those that reached the branch by a merge of main.
git -C "$root" rev-list --first-parent origin/main | grep -xF -- "$commit" >/dev/null ||
  fail "tag $tag: its commit $commit is not on the first-parent line of origin/main: tag the merge on main"

# The script reads git before it runs any module of the checkout, which catches the mistake of a releaser early. It
# guards against no hostile tag: the workflow and this script come from the tagged commit too, so the reviewer of
# the environment release does.
fault=$(node --input-type=module -e '
  import { pathToFileURL } from "node:url";
  const [module, packageName, version, commit] = process.argv.slice(1);
  const { findReleaseFault } = await import(pathToFileURL(module));
  process.stdout.write((await findReleaseFault({ packageName, version, commit })) ?? "");
' "$root/scripts/release/checkout.mjs" "$name" "$version" "$commit") ||
  fail "tag $tag: the check of its package did not finish"
[ -z "$fault" ] || fail "tag $tag: $fault"

echo "$name"
