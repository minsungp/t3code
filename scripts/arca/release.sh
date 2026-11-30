#!/bin/zsh -l
# Arca: cut a signed, notarized, auto-updating release of Arca AGI on the Mac Studio.
#
#   scripts/arca/release.sh            build + sign + notarize, then publish GitHub release v<version>
#   scripts/arca/release.sh --no-publish   build only (e.g. to test)
#
# The version line lives in scripts/arca/release.json (1.0.0, 1.0.1, ...), not in upstream's
# package.json, so upstream's 0.1.x bumps never collide with Arca's. Bump it there first.
# Needs on the Studio: CSC_LINK / CSC_KEY_PASSWORD (Developer ID p12) and the App Store Connect key.
set -euo pipefail
cd "$(dirname "$0")/../.."
VERSION=$(node -p 'require("./scripts/arca/release.json").version')
REPO=$(node -p 'require("./scripts/arca/release.json").updateRepository')
: "${CSC_LINK:?Developer ID p12 path}" "${CSC_KEY_PASSWORD:?p12 password}"
export CSC_NAME="${CSC_NAME:-Minsung Park (Q85V836Q45)}"
export APPLE_API_KEY="${APPLE_API_KEY:-$HOME/.appstoreconnect/private_keys/AuthKey_D3CFFDDQFB.p8}"
export APPLE_API_KEY_ID="${APPLE_API_KEY_ID:-D3CFFDDQFB}"
export APPLE_API_ISSUER="${APPLE_API_ISSUER:-14e5aa60-5bc9-474f-8217-077735364dbe}"
export ARCA_BUILD_COMMIT="${ARCA_BUILD_COMMIT:-$(git rev-parse --short=12 HEAD 2>/dev/null || echo unknown)}"
# Bakes the GitHub feed into Contents/Resources/app-update.yml (provider github, channel latest).
export T3CODE_DESKTOP_UPDATE_REPOSITORY="$REPO"
unset GITHUB_REPOSITORY

rm -rf release
node scripts/build-desktop-artifact.ts --platform mac --target dmg --arch arm64 --signed --build-version "$VERSION"

DMG=$(ls release/*.dmg | head -1)
ZIP=$(ls release/*.zip | head -1)
xcrun notarytool submit "$DMG" --key "$APPLE_API_KEY" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER" --wait
xcrun stapler staple "$DMG"
spctl -a -vvv -t open --context context:primary-signature "$DMG"
APP_YML=$(unzip -p "$ZIP" "*/Contents/Resources/app-update.yml")
print -r -- "$APP_YML"
grep -q "repo: ${REPO#*/}" <<< "$APP_YML" || { echo "app-update.yml does not point at $REPO" >&2; exit 1; }

[[ "${1:-}" == "--no-publish" ]] && { echo "built v$VERSION in release/ (not published)"; exit 0; }
ASSETS=(release/*.dmg release/*.zip release/*.blockmap release/latest-mac.yml)
gh release create "v$VERSION" "${ASSETS[@]}" --repo "$REPO" --title "Arca $VERSION" \
  --notes "Arca $VERSION for Apple Silicon Macs. Installed copies update themselves."
echo "published v$VERSION"
