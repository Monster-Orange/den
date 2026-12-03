#!/bin/sh
set -eu

context=${RELEASE_BED_CONTEXT:-release/bed}
sha=${1:-}
repo=${GITHUB_REPOSITORY:-}

[ -n "$sha" ] && [ -n "$repo" ] || {
  echo "::error::usage: GITHUB_REPOSITORY=<owner/name> bed-status.sh <commit sha>" >&2
  exit 2
}
fail() {
  echo "::error::status: $*" >&2
  exit 1
}

statuses=$(gh api "repos/$repo/commits/$sha/statuses?per_page=100" 2> /dev/null) ||
  fail "GitHub couldn't be asked for $sha's statuses"
state=$(printf '%s' "$statuses" | CTX="$context" node -e '
let s = "";
process.stdin.on("data", (d) => (s += d)).on("end", () => {
  let all;
  try { all = JSON.parse(s); } catch { console.log("unreadable"); return; }
  const x = Array.isArray(all) ? all.find((t) => t.context === process.env.CTX) : null;
  console.log(x ? x.state : "missing");
});')
[ "$state" = success ] ||
  fail "$sha's $context status is $state, not success: the bed hasn't passed this commit"
echo "$context success on $sha"
