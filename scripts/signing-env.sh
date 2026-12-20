#!/bin/bash
# Hands Dayline's signing certificate to Tauri's build, in CI: bash scripts/signing-env.sh [required].
# Reads CERT, CERT_PASSWORD and IDENTITY (the repository's APPLE_CERTIFICATE, APPLE_CERTIFICATE_PASSWORD and
# APPLE_SIGNING_IDENTITY secrets) and writes Tauri's own variables to $GITHUB_ENV for the steps after it.
# IDENTITY is the certificate's SHA-1 fingerprint: macOS finds a self-signed certificate by fingerprint, not by name.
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
{
  echo "APPLE_CERTIFICATE=$CERT"
  echo "APPLE_CERTIFICATE_PASSWORD=$CERT_PASSWORD"
  echo "APPLE_SIGNING_IDENTITY=$IDENTITY"
} >> "$GITHUB_ENV"
echo "Signing with the Dayline certificate"
