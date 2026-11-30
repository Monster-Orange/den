#!/bin/bash

set -euo pipefail

CHANGELOG="CHANGELOG.md"

extract_notes() {
  local ver="$1"
  python3 -c "
import re, sys
with open('$CHANGELOG') as f:
    content = f.read()
lines = content.split('\n')
capture = False
result = []
for line in lines:
    if re.match(r'^## \[' + re.escape('$ver') + r'\]', line):
        capture = True
        continue
    if capture:
        if line.strip() == '---' or (re.match(r'^## \[', line) and len(result) > 0):
            break
        result.append(line)
# Strip leading/trailing blank lines
while result and not result[0].strip():
    result.pop(0)
while result and not result[-1].strip():
    result.pop()
print('\n'.join(result))
"
}

create_release() {
  local ver="$1"
  local target="${2:-}"
  local tag="v${ver}"

  if gh release view "$tag" &>/dev/null; then
    echo "  ✓ $tag already exists — skipping"
    return
  fi

  local notes
  notes=$(extract_notes "$ver")
  if [ -z "$notes" ]; then
    echo "  ✗ No changelog entry found for $ver"
    return 1
  fi

  local target_flag=""
  if [ -n "$target" ]; then
    target_flag="--target $target"
  fi

  local latest_flag=""
  local current_ver
  current_ver=$(node -p "require('./package.json').version")
  if [ "$ver" != "$current_ver" ]; then
    latest_flag="--latest=false"
  fi

  echo "  Creating $tag..."
  # shellcheck disable=SC2086
  gh release create "$tag" \
    --title "$tag" \
    --notes "$notes" \
    $target_flag \
    $latest_flag

  echo "  ✓ $tag created"
}

if [ "${1:-}" = "--backfill-all" ]; then
  echo "Backfilling releases from CHANGELOG.md..."
  echo ""

  versions=$(grep -oE '## \[[0-9]+\.[0-9]+\.[0-9]+\]' "$CHANGELOG" | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | tail -r)

  for ver in $versions; do
    sha=$(git log --all --oneline --grep="v${ver}" --format="%H" | head -1)
    if [ -z "$sha" ]; then
      sha=$(git log --all --oneline --grep="${ver}" --format="%H" | head -1)
    fi
    create_release "$ver" "${sha:-}"
  done

  echo ""
  echo "Done."
  exit 0
fi

VERSION="${1:-$(node -p "require('./package.json').version")}"
TARGET="${2:-}"

echo "Creating release for v${VERSION}..."
create_release "$VERSION" "$TARGET"
