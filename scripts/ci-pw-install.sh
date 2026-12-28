#!/usr/bin/env bash
set -u

if [ "${1:-}" = version ]; then
  v=$(node -p 'require("./package-lock.json").packages["node_modules/playwright"].version') || exit 1
  echo "version=$v"
  echo "image=${ImageOS:-unknown}-${ImageVersion:-unknown}"
  exit 0
fi

browsers=("$@")
[ ${#browsers[@]} -gt 0 ] || browsers=(chromium webkit)
for b in "${browsers[@]}"; do
  case "$b" in
    chromium | webkit | firefox) ;;
    *)
      echo "::error::not a Playwright browser: $b (chromium, webkit or firefox)" >&2
      exit 2
      ;;
  esac
done

image="${ImageOS:-unknown} ${ImageVersion:-?}"
deps_s=${CI_PW_DEPS_SECONDS:-240}
install_s=${CI_PW_INSTALL_SECONDS:-90}
for pair in "CI_PW_DEPS_SECONDS=$deps_s" "CI_PW_INSTALL_SECONDS=$install_s"; do
  case "${pair#*=}" in
    '' | *[!0-9]* | 0)
      echo "::error::${pair%%=*} is a number of seconds (got \"${pair#*=}\")" >&2
      exit 2
      ;;
  esac
done

tree() {
  local c
  for c in $(pgrep -P "$1" 2>/dev/null); do
    echo "$c"
    tree "$c"
  done
}

stop_group() {
  local kids
  kids=$(tree "$1")
  $sudo_ kill -TERM -- "-$1" $kids 2>/dev/null
  sleep 2
  $sudo_ kill -KILL -- "-$1" $kids 2>/dev/null
}

run_limited() {
  local limit=$1 pid end
  shift
  set -m
  "$@" &
  pid=$!
  set +m
  end=$(($(date +%s) + limit))
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$(date +%s)" -ge "$end" ]; then
      stop_group "$pid"
      wait "$pid" 2>/dev/null
      return 124
    fi
    sleep 1
  done
  wait "$pid"
}

attempt() {
  local what=$1 limit=$2 setting=$3 n code start
  for n in 1 2; do
    start=$(date +%s)
    echo "ci-pw-install: npx playwright $what ${browsers[*]} (attempt $n, limit $limit s)"
    run_limited "$limit" npx playwright "$what" "${browsers[@]}"
    code=$?
    if [ "$code" -eq 0 ]; then
      echo "ci-pw-install: $what done in $(($(date +%s) - start)) s"
      return 0
    fi
    if [ "$what" = install-deps ] && command -v apt-cache >/dev/null 2>&1 &&
      ! apt-cache policy 2>/dev/null | grep -q 'o=Ubuntu,'; then
      echo "::error::playwright install-deps failed (exit $code) on runner image $image, and this runner has no Ubuntu apt sources (apt's sources: $(apt-cache policy 2>/dev/null | awk '/^ *[0-9]+ [a-z]+:/ {print $2}' | sort -u | tr '\n' ' ')). A retry reads the same sources, so none is made. Not a test failure: push a fresh head; never re-run the job."
      return 1
    fi
    if [ "$n" -eq 1 ]; then
      if [ "$code" -eq 124 ] || [ "$code" -eq 137 ]; then
        echo "::warning::playwright $what took over $limit s (cut off); retrying once"
      else
        echo "::warning::playwright $what failed (exit $code); retrying once"
      fi
      if [ "$what" = install-deps ]; then
        echo "ci-pw-install: stopping what is left of attempt 1 and repairing dpkg"
        $sudo_ dpkg --configure -a >/dev/null 2>&1 || true
      fi
    fi
  done
  echo "::error::playwright $what failed twice (limit $limit s each; exit $code). The mirror or the download is stuck on runner image $image: push a fix or a fresh head (never re-run the job), or raise $setting."
  return 1
}

apt_cache=${CI_PW_APT_CACHE:-$HOME/.cache/den-apt}
apt_archives=${CI_PW_APT_ARCHIVES:-/var/cache/apt/archives}
sudo_=${CI_PW_SUDO-sudo}
if [ "${RUNNER_ENVIRONMENT:-}" = github-hosted ]; then
  $sudo_ sysctl -q -w kernel.core_pattern=/dev/null ||
    echo "::warning::could not turn off crash dumps: a browser that crashes may keep the disk busy for up to a minute"
fi
mkdir -p "$apt_cache"
n_cached=$(find "$apt_cache" -maxdepth 1 -name '*.deb' | wc -l | tr -d ' ')
if [ "$n_cached" -gt 0 ]; then
  echo "ci-pw-install: $n_cached cached apt packages into $apt_archives"
  $sudo_ cp "$apt_cache"/*.deb "$apt_archives"/ || echo "::warning::could not copy the cached apt packages; apt fetches them"
fi
sources=${CI_PW_APT_SOURCES:-/etc/apt/sources.list.d}
aside=$(mktemp -d)
moved=()
put_back() {
  local f
  for f in "${moved[@]+"${moved[@]}"}"; do
    $sudo_ mv "$aside/$f" "$sources/$f" ||
      echo "::warning::could not put $sources/$f back: kept in $aside"
  done
  rmdir "$aside" 2>/dev/null || true
}
trap put_back EXIT
while IFS= read -r f; do
  [ -f "$f" ] || continue
  if $sudo_ mv "$f" "$aside/"; then
    moved+=("${f##*/}")
    echo "ci-pw-install: $f names packages.microsoft.com (not needed for Playwright): set aside until the end"
  fi
done < <(grep -lsF packages.microsoft.com "$sources"/* 2>/dev/null)
marker="$apt_cache/den-apt-complete"
offline=
if [ "$n_cached" -gt 0 ] && [ "$(cat "$marker" 2>/dev/null)" = "$image" ]; then
  if $sudo_ apt-get install -y --no-download "$apt_cache"/*.deb >/dev/null; then
    offline=yes
    echo "ci-pw-install: $n_cached apt packages installed from the cache for $image; the mirror is not asked"
    echo "::notice::Playwright's apt packages: offline, from the cache for $image"
  else
    echo "::warning::the cached apt packages for $image would not install; repairing apt, then running install-deps"
    run_limited "$deps_s" $sudo_ apt-get -f install -y >/dev/null ||
      echo "::warning::apt-get -f install failed; install-deps runs anyway"
  fi
fi
if [ -z "$offline" ]; then
  echo "::notice::Playwright's apt packages: install-deps, from the mirror, on $image"
  attempt install-deps "$deps_s" CI_PW_DEPS_SECONDS || exit 1
  cp "$apt_archives"/*.deb "$apt_cache"/ 2>/dev/null || true
  echo "$image" > "$marker"
fi
attempt install "$install_s" CI_PW_INSTALL_SECONDS || exit 1
