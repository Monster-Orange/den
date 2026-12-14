#!/bin/sh
set -eu

context=${RELEASE_BED_CONTEXT:-release/bed}
signers=${RELEASE_SIGNERS:-.github/release-signers}
creators=$(printf '%s' "${RELEASE_BED_CREATORS:-}" | tr ',' ' ')
out=${GITHUB_OUTPUT:-/dev/stdout}
repo=${GITHUB_REPOSITORY:-}

fail() {
  echo "::error::$*"
  exit 1
}

c=${1:-}
[ -n "$c" ] || { echo "::error::usage: release-promote.sh <commit>"; exit 2; }
[ -n "$repo" ] || { echo "::error::GITHUB_REPOSITORY isn't set"; exit 2; }
sha=$(git rev-parse -q --verify "$c^{commit}" 2> /dev/null) || {
  echo "::error::$c isn't a commit here"
  exit 2
}

pkg() { git show "$1:package.json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const p=JSON.parse(s);console.log(p[process.argv[1]]??"")})' "$2"; }
version=$(pkg "$sha" version)
name=$(pkg "$sha" name)
case "$version" in
  "" | *[!0-9A-Za-z.-]*) fail "$sha: no version in package.json" ;;
  *-*) fail "$version is a prerelease: only a release version is promoted" ;;
esac

parent=$(git rev-parse -q --verify "$sha^1" 2> /dev/null) || fail "$sha has no parent: it can't be a dev tag's version commit"
dev_tag=$(git tag --points-at "$parent" -l "v$version-dev.*" | sort -t. -k4,4n | tail -n 1)
[ -n "$dev_tag" ] || fail "$sha's parent $(git rev-parse --short "$parent") carries no dev tag v$version-dev.N: only a tested candidate's version commit is released"

printf '%s\n' "$dev_tag" | grep -Eq "^v$(printf '%s' "$version" | sed 's/\./\\./g')-dev\.[0-9]+\$" ||
  fail "$dev_tag isn't a dev tag of $version (v$version-dev.N)"

[ "$(git cat-file -t "refs/tags/$dev_tag")" = tag ] || fail "$dev_tag is a lightweight tag: a candidate is an annotated, signed tag"
own=$(git for-each-ref --format='%(tag)' "refs/tags/$dev_tag")
[ "$own" = "$dev_tag" ] || fail "the tag at refs/tags/$dev_tag was made as $own: a tag pushed under another name isn't a candidate"
[ -f "$signers" ] || fail "no allowed-signers file at $signers: no tag can be checked"
git -c gpg.ssh.allowedSignersFile="$signers" verify-tag "$dev_tag" > /dev/null 2>&1 ||
  fail "$dev_tag isn't signed by a key in $signers: a candidate's tag must be signed by an allowed key"

required=.github/release-required-items
wanted=
if [ -f "$required" ]; then
  wanted=$(tr -d '\r' < "$required")
  annotation=$(git for-each-ref --format='%(contents)' "refs/tags/$dev_tag")
  has=" $(echo $(printf '%s\n' "$annotation" | sed -n 's/^items://p' | head -n 1 | tr ',' ' ')) "
  for n in $wanted; do
    case "$n" in
      *[!0-9]*) fail "$required: a line isn't an issue number" ;;
    esac
    case "$has" in
      *" $n "*) ;;
      *) fail "$dev_tag lacks the required item #$n ($required): not published" ;;
    esac
  done
fi

[ -n "$(echo $creators)" ] || fail "the repository secret RELEASE_BED_CREATORS lists no tester: no PASS can count"
statuses=$(gh api "repos/$repo/commits/$parent/statuses?per_page=100" --paginate --slurp 2> /dev/null) || fail "GitHub couldn't be asked for $dev_tag's statuses"
set -- $(printf '%s' "$statuses" | CTX="$context" node -e '
let s = "";
process.stdin.on("data", (d) => (s += d)).on("end", () => {
  const all = JSON.parse(s).flat();
  const x = all.find((t) => t.context === process.env.CTX);
  console.log(x ? `${x.state} ${x.creator?.login ?? "?"}` : "none -");
});') || fail "GitHub's statuses for $dev_tag couldn't be read"
state=$1
by=$2
[ "$state" = success ] || fail "$dev_tag ($(git rev-parse --short "$parent")) has no PASS: its $context status is $state, not success"
case " $creators " in
  *" $by "*) ;;
  *) fail "$dev_tag's $context PASS isn't from a listed tester (RELEASE_BED_CREATORS)" ;;
esac

unproven=$(printf '%s' "$statuses" | WANTED="$wanted" TAG="$dev_tag" CREATORS="$creators" node -e '
let s = "";
process.stdin.on("data", (d) => (s += d)).on("end", () => {
  const all = JSON.parse(s).flat();
  const { TAG, WANTED, CREATORS } = process.env;
  const listed = CREATORS.split(/\s+/);
  const named = new RegExp("(^|\\s)" + TAG.replace(/\./g, "\\.") + "(?![\\w.-])");
  for (const n of WANTED.split(/\s+/).filter(Boolean)) {
    const x = all.find((t) => t.context === "release/bed-item/" + n);
    let code;
    if (!x) code = "bed-item-missing";
    else if (x.state !== "success") code = "bed-item-not-passed";
    else if (!listed.includes(x.creator?.login)) code = "bed-item-wrong-creator";
    else if (!named.test(String(x.description))) code = "bed-item-other-tag";
    if (code) return console.log(n + " " + code);
  }
});') || fail "GitHub's item statuses for $dev_tag couldn't be read"
if [ -n "$unproven" ]; then
  fail "the bed didn't prove required item #${unproven% *} for $dev_tag (code=${unproven#* }): not published"
fi

node "$(dirname "$0")/release-version-diff.mjs" "$parent" "$sha" "$version" || exit 1

tagged=$(git rev-parse -q --verify "refs/tags/v$version^{commit}" 2> /dev/null || true)
if [ -n "$tagged" ] && [ "$tagged" != "$sha" ]; then
  fail "v$version already tags $(git rev-parse --short "$tagged"), not $(git rev-parse --short "$sha"): not published again"
fi

err=$(mktemp)
trap 'rm -f "$err"' EXIT
if found=$(npm view "$name@$version" version 2> "$err"); then
  [ "$found" != "$version" ] || fail "$name@$version is already on npm"
elif ! grep -q E404 "$err"; then
  cat "$err"
  fail "npm couldn't be asked about $name@$version"
fi

node "$(dirname "$0")/kit-version.mjs" queue "$sha" || exit 1

{
  echo "release=true"
  echo "version=$version"
  echo "ref=$sha"
  echo "dev_tag=$dev_tag"
  echo "dev_sha=$parent"
} >> "$out"
echo "promote $sha as v$version: the tree of $dev_tag ($(git rev-parse --short "$parent")), which has its $context PASS"
