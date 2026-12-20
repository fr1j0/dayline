#!/bin/bash
# Checks a built Dayline.app's signature: bash scripts/check-signature.sh <path to Dayline.app> [<certificate SHA-1>].
#
# With a fingerprint, the app must be signed with that certificate: its designated requirement, what the Keychain
# matches "Always Allow" against, must name the app's identifier and that certificate, never the build itself. Then
# every release signed with the same certificate keeps "Always Allow" for the GitHub token, and macOS stops asking
# after each update. Without one, it only reports the signature, as for an unsigned build.
set -euo pipefail
app=${1:?usage: check-signature.sh <Dayline.app> [<certificate SHA-1>]}
fingerprint=$(printf '%s' "${2:-}" | tr 'A-F' 'a-f')

# An app with no signature of its own has no requirement: codesign then fails, which here reads as "none".
requirement=$( (codesign -d -r- "$app" 2>&1 || true) | sed -n 's/^designated => //p')
echo "Designated requirement: ${requirement:-none}"

if [ -z "$fingerprint" ]; then
  echo "::warning::No signing certificate: this build is unsigned, so the Keychain asks again after each update."
  exit 0
fi

expected="identifier \"app.dayline.desktop\" and certificate leaf = H\"$fingerprint\""
if [ "$requirement" != "$expected" ]; then
  echo "::error::The app is not signed with the Dayline certificate. Expected: $expected"
  exit 1
fi
codesign --verify --deep --strict "$app"
echo "Signed with the Dayline certificate: the Keychain keeps \"Always Allow\" across updates."
