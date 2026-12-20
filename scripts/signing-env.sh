#!/bin/bash
# Sets up Dayline's signing certificate for Tauri's build, in CI: bash scripts/signing-env.sh [required].
# Reads CERT, CERT_PASSWORD and IDENTITY (the repository's APPLE_CERTIFICATE, APPLE_CERTIFICATE_PASSWORD and
# APPLE_SIGNING_IDENTITY secrets: the .p12 in base64, its password, and the certificate's SHA-1 fingerprint).
#
# Tauri, handed the certificate itself, keeps only certificates named the way Apple names them ("Developer ID
# Application: …"), so a self-signed one never passes. Handed only an identity, it runs `codesign -s <identity>`
# against the machine's keychains. So the certificate goes into a keychain on this CI machine, which is thrown away
# after the run, and Tauri gets only the fingerprint: codesign finds a self-signed certificate by fingerprint. The
# fingerprint also goes to the signature check after the build, as DAYLINE_CERT_SHA1.
#
# Without the secrets the build stays unsigned, with a warning; with "required" that is an error instead.
set -euo pipefail
if [ -z "${CERT:-}" ] || [ -z "${CERT_PASSWORD:-}" ] || [ -z "${IDENTITY:-}" ]; then
  if [ "${1:-}" = required ]; then
    echo "::error::The signing secrets are not set"
    exit 1
  fi
  echo "::warning::The signing secrets are not set: this build is unsigned, so the Keychain asks again after each update"
  exit 0
fi

keychain="$RUNNER_TEMP/dayline-signing.keychain-db"
password=$(openssl rand -hex 24)
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 21600 "$keychain"
security unlock-keychain -p "$password" "$keychain"

p12="$RUNNER_TEMP/dayline.p12"
printf '%s' "$CERT" | base64 --decode > "$p12"
security import "$p12" -k "$keychain" -f pkcs12 -P "$CERT_PASSWORD" -T /usr/bin/codesign
rm -f "$p12"
# Lets codesign use the key without a prompt that nobody is there to answer.
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" > /dev/null
# On the search list, beside the keychains already there, so codesign finds it.
existing=$(security list-keychains -d user | tr -d '"' | xargs)
# shellcheck disable=SC2086
security list-keychains -d user -s "$keychain" $existing

{
  echo "APPLE_SIGNING_IDENTITY=$IDENTITY"
  echo "DAYLINE_CERT_SHA1=$IDENTITY"
} >> "$GITHUB_ENV"
echo "Signing with the certificate $IDENTITY"
