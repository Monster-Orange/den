#!/bin/sh
set -eu
version=${1:-}
sha=${2:-}
case "$version" in
  "" | *[!0-9A-Za-z.-]*) echo "::error::usage: release-tree.sh <version> <sha>"; exit 2 ;;
esac
[ -n "$sha" ] || { echo "::error::usage: release-tree.sh <version> <sha>"; exit 2; }
git rev-parse -q --verify "$sha^{commit}" > /dev/null || { echo "::error::$sha isn't a commit here"; exit 2; }
sha=$(git rev-parse "$sha^{commit}")

newest=""
best=-1
for t in $(git tag -l "v$version-dev.*"); do
  n=${t##*-dev.}
  case "$n" in "" | *[!0-9]*) continue ;; esac
  if [ "$n" -gt "$best" ]; then best=$n; newest=$t; fi
done
if [ -z "$newest" ]; then
  echo "::warning::no gated candidate tagged for $version (v$version-dev.N): no tree to compare"
  exit 0
fi
cand=$(git rev-parse "$newest^{commit}")
short=$(git rev-parse --short "$cand")

kit=$(git show "$sha:packages/den-ui/package.json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).version))')

here=$(cd "$(dirname "$0")" && pwd)
copy=$(mktemp -d)
trap 'git worktree remove --force "$copy" > /dev/null 2>&1 || rm -rf "$copy"' EXIT
git worktree add -q --detach "$copy" "$cand"
if ! (cd "$copy" && node "$here/release-dry-run.mjs" apply "$version" "$kit" 2000-01-01 2> /dev/null); then
  echo "::error::the release commit's edits (release-dry-run.mjs apply $version $kit) can't be applied to $newest ($short)"
  exit 1
fi

bad=""
for f in $(git -C "$copy" diff --name-only "$sha"); do
  [ "$f" = CHANGELOG.md ] || bad="$bad $f"
done
if [ -n "$bad" ]; then
  echo "::error::$sha differs from the gated candidate $newest ($short) with the release's version edits in:$bad. Release only what the gate ran: tag a new candidate with this work, or take it out of main"
  exit 1
fi
echo "$sha is $newest ($short) with the release's version edits (Den $version, kit $kit), apart from the changelog"
