#!/bin/bash
# Hands Dayline's signing certificate to Tauri's build, in CI: bash scripts/signing-env.sh [required].
# Reads CERT, CERT_PASSWORD and IDENTITY (the repository's APPLE_CERTIFICATE, APPLE_CERTIFICATE_PASSWORD and
# APPLE_SIGNING_IDENTITY secrets) and writes Tauri's own variables to $GITHUB_ENV for the steps after it.
# IDENTITY is the certificate's SHA-1 fingerprint, for the signature check after the build (DAYLINE_CERT_SHA1). Tauri
# itself finds the certificate by its name, read here from the certificate.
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
# Tauri signs only with an identity macOS trusts, and a self-signed certificate is not trusted until told so: trust it
# for code signing on this CI machine, which is thrown away after the run. Users' Macs are untouched.
cert=$(mktemp -d)/dayline.pem
printf '%s' "$CERT" | base64 --decode | /usr/bin/openssl pkcs12 -nokeys -clcerts -passin env:CERT_PASSWORD -out "$cert"
sudo security add-trusted-cert -d -r trustRoot -p codeSign -k /Library/Keychains/System.keychain "$cert"
# The common name, whichever way this openssl prints the subject ("/CN=Dayline" or "CN = Dayline").
name=$(/usr/bin/openssl x509 -in "$cert" -noout -subject | sed -E 's/.*CN ?= ?([^,/]+).*/\1/')
rm -f "$cert"
{
  echo "APPLE_CERTIFICATE=$CERT"
  echo "APPLE_CERTIFICATE_PASSWORD=$CERT_PASSWORD"
  echo "APPLE_SIGNING_IDENTITY=$name"
  echo "DAYLINE_CERT_SHA1=$IDENTITY"
} >> "$GITHUB_ENV"
echo "Signing as \"$name\""
