#!/bin/sh
set -eu
cd "$(dirname "$0")"
APP_REPO=${VIGIA_REPO:-/Volumes/externo-dock/projects/dashboard-seguranca}
"$APP_REPO/scripts/dmg.sh" >/dev/null
DMG="$APP_REPO/dist/Vigia.dmg"
VERSION=$(sed -n 's/^version = "\(.*\)"/\1/p' "$APP_REPO/Cargo.toml" | head -1)
SHA=$(shasum -a 256 "$DMG" | cut -d' ' -f1)
SIZE=$(du -m "$DMG" | awk '{print $1" MB"}')
rm -rf dist
mkdir -p dist/download
cp -R static dist/static
cp _headers dist/_headers
cp "$DMG" dist/download/Vigia.dmg
sed -e "s/__VERSION__/$VERSION/" -e "s/__SHA256__/$SHA/" -e "s/__SIZE__/$SIZE/" index.html > dist/index.html
[ "${1:-}" = "--dry-run" ] && { echo "built dist/ v$VERSION $SHA"; exit 0; }
npx -y wrangler@latest deploy
