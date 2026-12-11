#!/usr/bin/env bash
set -euo pipefail

MIRROR=mirror.gcr.io

IMAGES=(
  traefik:v3.7.17
  traefik:v2.11
  nginx:1.27.5-alpine
  caddy:2.8.4-alpine
  curlimages/curl:8.10.1
)

default=$(sed -n 's/^export const DEFAULT_TRAEFIK_IMAGE = "\(.*\)";$/\1/p' src/edge/render.ts 2>/dev/null || true)
if [ -n "$default" ] && [[ " ${IMAGES[*]} " != *" $default "* ]]; then
  echo "::warning::DEFAULT_TRAEFIK_IMAGE is $default, not in scripts/ci-prepull-images.sh; it is pulled too"
  IMAGES+=("$default")
fi

mirror_ref() {
  case "$1" in
    */*) echo "$MIRROR/$1" ;;
    *) echo "$MIRROR/library/$1" ;;
  esac
}

for img in "${IMAGES[@]}"; do
  echo "image: $img"
  src=$(mirror_ref "$img")
  if docker pull -q "$src" && docker tag "$src" "$img"; then
    echo "  from $src"
  elif docker pull -q "$img"; then
    echo "::warning::$img: the mirror failed; pulled from Docker Hub"
  else
    echo "::warning::$img: neither the mirror nor Docker Hub gave it; its tests pull it themselves"
  fi
done
