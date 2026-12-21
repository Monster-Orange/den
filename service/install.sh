#!/usr/bin/env bash
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ENGINE="$(cd "$HERE/.." && pwd)"
if [ -n "${DEN_ROOT:-}" ]; then
  DIST="$(cd "$DEN_ROOT" && pwd)"
elif [ -f "$ENGINE/den.yml" ]; then
  DIST="$ENGINE"
else
  echo "✗ set DEN_ROOT to your distribution's root (the directory with den.yml)" >&2
  exit 1
fi
[ -f "$DIST/den.yml" ] || { echo "✗ $DIST has no den.yml" >&2; exit 1; }
NAME="$(basename "$DIST")"
LABEL="${DEN_SERVICE_LABEL:-local.$NAME.web}"
HOST_LABEL="${DEN_SERVICE_HOST_LABEL:-${LABEL%.web}.sessions}"
LOGS="${DEN_SERVICE_LOGS:-$HOME/Library/Logs/$NAME}"
SVC_MODE="${DEN_SERVICE_MODE:-login}"
case "$SVC_MODE" in
  login|always) ;;
  *) echo "✗ DEN_SERVICE_MODE must be login or always, not \"$SVC_MODE\"" >&2; exit 2 ;;
esac
UID_N="$(id -u)"
USER_N="$(id -un)"
AGENT_DIR="$HOME/Library/LaunchAgents"
DAEMON_DIR="${DEN_SERVICE_DAEMON_DIR:-/Library/LaunchDaemons}"
SUDO="${DEN_SERVICE_SUDO-sudo}"
GUI="gui/$UID_N"

plist_for() { # $1 label $2 mode
  if [ "$2" = always ]; then echo "$DAEMON_DIR/$1.plist"; else echo "$AGENT_DIR/$1.plist"; fi
}
domain_for() { if [ "$1" = always ]; then echo system; else echo "$GUI"; fi; }
other_mode() { if [ "$1" = always ]; then echo login; else echo always; fi; }
as_mode() { # $1 mode, then the command
  local m="$1"; shift
  if [ "$m" = always ] && [ -n "$SUDO" ]; then "$SUDO" "$@"; else "$@"; fi
}

find_tsx() {
  local d="$ENGINE"
  while :; do
    if [ -f "$d/node_modules/tsx/package.json" ]; then echo "$d/node_modules/tsx"; return 0; fi
    [ "$d" = "/" ] && return 1
    d="$(dirname "$d")"
  done
}

STABLE_NODES="${DEN_SERVICE_STABLE_NODES:-/opt/homebrew/bin/node /usr/local/bin/node}"
node_major() { "$1" -p "process.versions.node.split('.')[0]" 2>/dev/null; }
stable_node() { # $1 node: Homebrew's Cellar/<formula>/<version> path -> its opt/<formula> link
  case "$1" in
    */Cellar/node/*/bin/node|*/Cellar/node@*/*/bin/node)
      local prefix formula link
      prefix="${1%%/Cellar/*}"
      formula="${1#*/Cellar/}"; formula="${formula%%/*}"
      link="$prefix/opt/$formula/bin/node"
      if [ -x "$link" ]; then echo "$link"; return; fi ;;
  esac
  echo "$1"
}
pick_node() { stable_node "$(pick_node_raw "$@")"; }
pick_node_raw() {
  if [ -n "${DEN_SERVICE_NODE:-}" ]; then
    [ -x "$DEN_SERVICE_NODE" ] || { echo "✗ DEN_SERVICE_NODE ($DEN_SERVICE_NODE) is not executable" >&2; exit 1; }
    echo "$DEN_SERVICE_NODE"; return
  fi
  local node; node="$(command -v node)" || { echo "✗ node is not on PATH" >&2; exit 1; }
  case "$node" in
    */.nvm/*|*/fnm/*|*/.fnm/*|*/.volta/*|*/.asdf/*|*/mise/*) ;;
    *) echo "$node"; return ;;
  esac
  local want c; want="$(node_major "$node")"
  for c in $STABLE_NODES; do
    if [ -x "$c" ] && [ "$(node_major "$c")" = "$want" ]; then echo "$c"; return; fi
  done
  if [ "${1:-}" = install ]; then
    echo "⚠ the web job will run $node, a version manager's node: it stops starting" >&2
    echo "  when that version is removed (the session host runs Den's own copy of node)." >&2
    echo "  Re-run install after switching, or set DEN_SERVICE_NODE." >&2
  fi
  echo "$node"
}

requirement() { codesign -d -r- "$1" 2>&1 | sed -n 's/^designated => //p' || true; }

self_contained() {
  ! { command -v otool >/dev/null 2>&1 && otool -L "$1" 2>/dev/null | grep -q '@rpath/\|/opt/homebrew/\|/usr/local/opt/'; }
}

host_exe() { # $1 node
  local node="$1" exe="${DEN_SERVICE_HOST_EXE:-}" c src=""
  if [ -z "$exe" ]; then echo "$node"; return; fi
  for c in "$node" $([ -z "${DEN_SERVICE_NODE:-}" ] && command -v node 2>/dev/null); do
    if self_contained "$c"; then src="$c"; break; fi
  done
  if [ -z "$src" ]; then
    echo "⚠ $node is not self-contained (it loads libraries beside it), so the session host" >&2
    echo "  runs it directly: grant Full Disk Access to $node, and again after each node" >&2
    echo "  upgrade. An official node build (nodejs.org, nvm) avoids that: set DEN_SERVICE_NODE." >&2
    echo "$node"; return
  fi
  node="$src"
  if [ -f "$exe" ] && cmp -s "$node" "$exe"; then echo "$exe"; return; fi
  local before="" after
  [ -f "$exe" ] && before="$(requirement "$exe")"
  mkdir -p "$(dirname "$exe")"
  chmod 700 "$(dirname "$exe")"
  cp "$node" "$exe.new"
  chmod 700 "$exe.new"
  mv -f "$exe.new" "$exe"
  after="$(requirement "$exe")"
  case "$after" in
    "" | cdhash*)
      echo "⚠ $exe is a copy of $node, which has no stable code signature: Full Disk" >&2
      echo "  Access must be granted to it again after every node change. An official" >&2
      echo "  node build (nodejs.org, nvm) keeps the grant: set DEN_SERVICE_NODE." >&2 ;;
    *)
      if [ -n "$before" ] && [ "$before" != "$after" ]; then
        echo "⚠ $exe changed signer: grant it Full Disk Access again" >&2
        echo "  (System Settings → Privacy & Security → Full Disk Access)." >&2
      fi ;;
  esac
  echo "$exe"
}

write_plist() { # $1 = output file, $2 = web|host, $3 = mode
  NODE="$(pick_node "$([ "$2" = web ] && echo "$MODE")")"
  TSX="$(find_tsx)" || { echo "✗ tsx not installed: run npm ci in $DIST" >&2; exit 1; }
  local exe="$NODE" label="$LABEL" log="web.log"
  if [ "$2" = host ]; then
    if [ "$MODE" = install ]; then exe="$(host_exe "$NODE")"; else exe="${DEN_SERVICE_HOST_EXE:-$NODE}"; fi
    label="$HOST_LABEL"; log="sessions-host.log"
  fi
  DOCKER_DIR="$(dirname "$(command -v docker || echo /usr/local/bin/docker)")"
  SVC_PATH="$(dirname "$NODE"):$DOCKER_DIR:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
  python3 -I - "$1" "$2" "$3" "$label" "$exe" "$TSX" "$ENGINE" "$DIST" "$SVC_PATH" "$HOME" "$LOGS/$log" "$USER_N" <<'PY'
import plistlib, sys
out, kind, mode, label, exe, tsx, engine, dist, path, home, log, user = sys.argv[1:]
entry = (f"{engine}/src/ui/server/index.ts", "--silent") if kind == "web" \
    else (f"{engine}/src/ui/cli/index.ts", "sessions", "host", "--stand-by")
data = {
    "Label": label,
    "ProgramArguments": [exe, "--import", f"{tsx}/dist/loader.mjs", *entry],
    "WorkingDirectory": dist,
    "EnvironmentVariables": {"PATH": path, "HOME": home, "USER": user,
                             "LOGNAME": user,
                             "DEN_ROOT": dist, "DEN_ENGINE_ROOT": engine},
    "RunAtLoad": True,
    "KeepAlive": True,
    "ThrottleInterval": 10,
    # Interactive, not Background: macOS gives Background agents efficiency
    # cores and throttled I/O, and the UI stalled for seconds under load.
    "ProcessType": "Interactive",
    "StandardOutPath": log,
    "StandardErrorPath": log,
}
if mode == "always":
    # A LaunchDaemon runs as root unless told otherwise: run as the person.
    data["UserName"] = user
    # Issue 163 (b): agents started under it sign in with the long-lived
    # token from the install's secrets store, read at each start, never
    # the desktop keychain. Only this marker is written: never a token.
    data["EnvironmentVariables"]["DEN_AGENT_SIGNIN"] = "token"
if out == "-":
    sys.stdout.buffer.write(plistlib.dumps(data))
else:
    with open(out, "wb") as f:
        plistlib.dump(data, f)
PY
}

remove_job() { # $1 label $2 mode
  local plist; plist="$(plist_for "$1" "$2")"
  if [ "$2" = always ]; then
    [ -f "$plist" ] || return 0
  fi
  as_mode "$2" launchctl bootout "$(domain_for "$2")/$1" 2>/dev/null || true
  [ -f "$plist" ] && as_mode "$2" rm -f "$plist"
  return 0
}

load_job() { # $1 label $2 web|host
  local label="$1" plist domain tmp
  plist="$(plist_for "$label" "$SVC_MODE")"
  domain="$(domain_for "$SVC_MODE")"
  tmp="$(mktemp "${TMPDIR:-/tmp}/den-plist.XXXXXX")"
  write_plist "$tmp" "$2" "$SVC_MODE"
  plutil -lint "$tmp" >/dev/null
  remove_job "$label" "$(other_mode "$SVC_MODE")"
  as_mode "$SVC_MODE" launchctl bootout "$domain/$label" 2>/dev/null || true
  for _ in $(seq 1 50); do
    as_mode "$SVC_MODE" launchctl print "$domain/$label" >/dev/null 2>&1 || break
    sleep 0.2
  done
  if [ "$SVC_MODE" = always ]; then
    as_mode always install -o root -g wheel -m 644 "$tmp" "$plist"
    rm -f "$tmp"
  else
    mkdir -p "$(dirname "$plist")"
    mv "$tmp" "$plist"
  fi
  local loaded=0
  for _ in 1 2 3 4 5; do
    if as_mode "$SVC_MODE" launchctl bootstrap "$domain" "$plist" 2>/dev/null; then loaded=1; break; fi
    sleep 1
  done
  [ "$loaded" = 1 ] || { echo "✗ launchctl bootstrap failed for $label (plist: $plist)" >&2; exit 1; }
  as_mode "$SVC_MODE" launchctl kickstart -k "$domain/$label"
}

job_status() { # $1 label
  local m plist domain svc_node out
  for m in always login; do
    plist="$(plist_for "$1" "$m")"
    [ -f "$plist" ] || continue
    domain="$(domain_for "$m")"
    if command -v plutil >/dev/null 2>&1; then
      svc_node="$(plutil -extract ProgramArguments.0 raw -o - "$plist" 2>/dev/null || true)"
      if [ -n "$svc_node" ] && [ ! -x "$svc_node" ]; then
        echo "✗ $1 runs $svc_node, which no longer exists: re-run service install" >&2
        return 1
      fi
    fi
    echo "$1 ($m: $domain)"
    if out="$(launchctl print "$domain/$1" 2>/dev/null)"; then
      printf '%s\n' "$out" | grep -E '^\s*(state|pid|last exit code|runs|spawn type)'
    else
      echo "  plist present, job not loaded: $([ "$m" = always ] && echo "sudo ")launchctl bootstrap $domain $plist"
    fi
    return 0
  done
  echo "$1 is not loaded"
}

link_cli() {
  local tsx
  tsx="$(find_tsx)" || return 0
  DEN_ROOT="$DIST" "$(pick_node)" --import "$tsx/dist/loader.mjs" \
    "$ENGINE/src/distribution/path-link-main.ts" || true
}

MODE="${1:-install}"
case "$MODE" in
  install)
    mkdir -p "$LOGS"
    if [ "$SVC_MODE" = always ] && [ -n "$SUDO" ]; then
      echo "… $SVC_MODE: LaunchDaemons running as $USER_N need your admin password once (sudo)"
    fi
    if [ -n "$SUDO" ] && { [ "$SVC_MODE" = always ] ||
      [ -f "$(plist_for "$LABEL" always)" ] ||
      [ -f "$(plist_for "$HOST_LABEL" always)" ]; }; then
      if ! as_mode always true; then
        echo "✗ sudo was refused: nothing changed, the jobs keep their mode" >&2
        exit 1
      fi
    fi
    load_job "$HOST_LABEL" host
    load_job "$LABEL" web
    link_cli
    if [ "${DEN_SERVICE_READY_CHECK:-}" = external ]; then
      echo "… $LABEL started ($SVC_MODE); waiting for it to answer"
    else
      echo "✓ $LABEL running ($SVC_MODE; logs: $LOGS/web.log)"
    fi
    ;;
  uninstall)
    for m in login always; do
      remove_job "$LABEL" "$m"
      remove_job "$HOST_LABEL" "$m"
    done
    echo "✓ $LABEL and $HOST_LABEL removed"
    ;;
  print)
    write_plist - web "$SVC_MODE"
    ;;
  print-host)
    write_plist - host "$SVC_MODE"
    ;;
  status)
    job_status "$LABEL"
    job_status "$HOST_LABEL"
    ;;
  *) echo "usage: $0 [install|uninstall|status|print|print-host]" >&2; exit 2 ;;
esac
