#!/bin/sh
set -eu

auto=${DEN_BED_AUTO:-$HOME/Library/Logs/den-probe/auto}
signers=${RELEASE_SIGNERS:-.github/release-signers}

usage() {
  echo "::error::usage: dev-tag.sh [--check] <X.Y.Z> <n> <commit> [<message-file>]" >&2
  exit 2
}
fail() {
  echo "::error::$1: $2" >&2
  exit 1
}

check=0
[ "${1:-}" = "--check" ] && { check=1; shift; }
[ $# -ge 3 ] || usage
version=$1 n=$2 c=$3 msg=${4:-}
printf '%s\n' "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || usage
printf '%s\n' "$n" | grep -Eq '^[0-9]+$' || usage
[ $check = 1 ] || [ -f "$msg" ] || usage
sha=$(git rev-parse -q --verify "$c^{commit}" 2> /dev/null) || usage
tag="v$version-dev.$n"
tree=$(git rev-parse "$sha^{tree}")

git rev-parse -q --verify "refs/tags/$tag" > /dev/null && fail exists "$tag is already cut"

have=$(git show "$sha:package.json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).version??""))')
[ "$have" = "$version-dev.$n" ] || fail version "$sha's package.json says $have, not $version-dev.$n"

[ -f "$signers" ] || fail unsigned "no allowed-signers file at $signers"
git -c gpg.ssh.allowedSignersFile="$signers" verify-commit "$sha" > /dev/null 2>&1 ||
  fail unsigned "$sha isn't signed by a key in $signers"

found=$(node -e '
const fs = require("fs"), path = require("path");
const [auto, sha, tree] = process.argv.slice(1);
let dirs = [];
try { dirs = fs.readdirSync(auto); } catch {}
const mine = [];
for (const d of dirs) {
  const f = path.join(auto, d, "verdict.json");
  let v;
  try { v = JSON.parse(fs.readFileSync(f, "utf8")); } catch { continue; }
  if (v.sha === sha) mine.push({ dir: path.join(auto, d), v });
}
if (!mine.length) { console.log("no-verdict"); process.exit(); }
const bad = mine.find((m) => m.v.overall !== "PASS");
if (bad) { console.log(`not-pass ${bad.dir} ${String(bad.v.overall).split(" ")[0]}`); process.exit(); }
const ok = mine.find((m) => m.v.tree === tree);
console.log(ok ? `ok ${ok.dir}` : `tree ${mine[0].dir} ${mine[0].v.tree ?? "none"}`);
' "$auto" "$sha" "$tree")

set -- $found
case "$1" in
  no-verdict) fail no-verdict "the bed has no verdict for $sha in $auto" ;;
  not-pass) fail not-pass "the bed's verdict for $sha at $2 is $3, not PASS: fix it in a new commit" ;;
  tree) fail tree "the bed's PASS for $sha at $2 names tree $3, not $tree" ;;
esac
echo "bed PASS for $sha, tree $tree: $2"
repo=${GITHUB_REPOSITORY:-$(git remote get-url origin 2> /dev/null | sed -E 's#^.*github\.com[:/]##; s#\.git$##')}
GITHUB_REPOSITORY=$repo sh "$(dirname "$0")/bed-status.sh" "$sha" || exit 1

[ $check = 1 ] && exit 0
key=${DEV_TAG_SIGNING_KEY:-}
if [ -n "$key" ]; then
  git -c gpg.format=ssh -c user.signingkey="$key" tag -s -F "$msg" "$tag" "$sha"
else
  git tag -s -F "$msg" "$tag" "$sha"
fi
git -c gpg.ssh.allowedSignersFile="$signers" verify-tag "$tag" > /dev/null 2>&1 || {
  git tag -d "$tag" > /dev/null
  fail unsigned "$tag wasn't signed by a key in $signers, so it was removed"
}
echo "cut $tag on $sha (not pushed)"
