#!/usr/bin/env bash
#
# Build GitDash for a Mac, with iCloud:
#
#   GITDASH_SIGN_IDENTITY="Apple Development: Your Name (ABCDE12345)" \
#   GITDASH_PROVISION_PROFILE=~/Downloads/GitDash_Mac.provisionprofile \
#   npm run build:macos
#
# docs/icloud.md says how to get both. With neither set, it builds without the
# iCloud entitlement. Arguments go on to `tauri build`.
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
PLISTBUDDY="${PLISTBUDDY:-/usr/libexec/PlistBuddy}"
CONTAINER=iCloud.io.natelaffan.gitdash
fail() { echo "✗ $*" >&2; exit 1; }
[[ "$(uname -s)" == "Darwin" ]] || fail "macOS builds need a Mac."

IDENTITY="${GITDASH_SIGN_IDENTITY:-}"
PROFILE="${GITDASH_PROVISION_PROFILE:-}"
if [[ -z "$IDENTITY$PROFILE" ]]; then
  echo "Building without iCloud. GITDASH_SIGN_IDENTITY and GITDASH_PROVISION_PROFILE aren't set."
  exec npm run tauri -- build "$@" --config '{"bundle":{"macOS":{"signingIdentity":"-"}}}'
fi
[[ -n "$IDENTITY" ]] || fail "Set GITDASH_SIGN_IDENTITY to the certificate the profile is for."
[[ -f "$PROFILE" ]] || fail "Set GITDASH_PROVISION_PROFILE to a provisioning profile. There is none at \"$PROFILE\"."
PROFILE="$(cd "$(dirname "$PROFILE")" && pwd)/$(basename "$PROFILE")"

BUNDLE_ID="$(node -p "JSON.parse(require('fs').readFileSync('src-tauri/tauri.conf.json')).identifier")"
OUT="$ROOT/src-tauri/target/icloud"
mkdir -p "$OUT"
security cms -D -i "$PROFILE" > "$OUT/profile.plist" 2>/dev/null || fail "Can't read the provisioning profile $PROFILE."

# The values of one of the profile's entitlements, one a line.
granted() {
  "$PLISTBUDDY" -c "Print :Entitlements:$1" "$OUT/profile.plist" 2>/dev/null \
    | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' || true
}
# macOS won't open an app signed for something its profile doesn't grant.
granted com.apple.developer.ubiquity-container-identifiers | grep -qxF "$CONTAINER" \
  || fail "The profile doesn't grant $CONTAINER. Tick the container for the App ID $BUNDLE_ID, then generate and download the profile again."
TEAM="$("$PLISTBUDDY" -c 'Print :TeamIdentifier:0' "$OUT/profile.plist" 2>/dev/null)" || fail "The profile names no team."

ENTITLEMENTS="$OUT/Entitlements.plist"
rm -f "$ENTITLEMENTS"
"$PLISTBUDDY" \
  -c "Add :com.apple.application-identifier string $TEAM.$BUNDLE_ID" \
  -c "Add :com.apple.developer.team-identifier string $TEAM" \
  -c "Merge src-tauri/icloud/Entitlements.plist" "$ENTITLEMENTS" >/dev/null
ENVIRONMENT=com.apple.developer.icloud-container-environment
for value in Production Development; do
  if granted "$ENVIRONMENT" | grep -qxF "$value"; then
    "$PLISTBUDDY" -c "Add :$ENVIRONMENT string $value" "$ENTITLEMENTS"
    break
  fi
done
plutil -lint "$ENTITLEMENTS" >/dev/null || fail "The generated entitlements are not valid: $ENTITLEMENTS"

node -e '
  const [signingIdentity, entitlements, infoPlist, profile, out] = process.argv.slice(1);
  const macOS = { signingIdentity, entitlements, infoPlist, files: { "embedded.provisionprofile": profile } };
  require("fs").writeFileSync(out, JSON.stringify({ bundle: { macOS } }, null, 2));
' "$IDENTITY" "$ENTITLEMENTS" "$ROOT/src-tauri/icloud/Info.plist" "$PROFILE" "$OUT/tauri.conf.json"

echo "Building with iCloud …"
touch "$OUT/started"
npm run tauri -- build "$@" --config "$OUT/tauri.conf.json"

APP="$(find src-tauri/target -path '*/release/bundle/macos/*.app' -prune -newer "$OUT/started" -print | head -n 1)"
[[ -n "$APP" ]] || fail "No app was built."
"$PLISTBUDDY" -c "Print :NSUbiquitousContainers" "$APP/Contents/Info.plist" >/dev/null 2>&1 \
  || fail "The app's Info.plist doesn't name its iCloud container."
SIGNED="$(codesign -d --entitlements - "$APP" 2>/dev/null)" || fail "The app isn't signed."
[[ "$SIGNED" == *ubiquity-container-identifiers* ]] || fail "The app isn't signed for iCloud."
echo "✓ $APP"
