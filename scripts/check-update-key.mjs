// Checks that a signature was made by the key whose public half Dayline trusts:
// node scripts/check-update-key.mjs <signature file> [<tauri.conf.json>].
// Both are minisign data, base64-wrapped by Tauri; each names its key by an 8-byte id after a 2-byte algorithm tag,
// stored little-endian: reversed, it reads as the key file's own comment prints it.
import { readFileSync } from 'node:fs'

const [sigFile, confFile = new URL('../src-tauri/tauri.conf.json', import.meta.url)] = process.argv.slice(2)
if (!sigFile) {
  console.error('usage: node scripts/check-update-key.mjs <signature file> [<tauri.conf.json>]')
  process.exit(2)
}

/** The key id in a Tauri-wrapped minisign file: the first base64 line after the untrusted comment. */
const keyId = (wrapped) => {
  const lines = Buffer.from(wrapped.trim(), 'base64').toString('utf8').split('\n')
  return Buffer.from(lines[1], 'base64').subarray(2, 10).reverse().toString('hex').toUpperCase()
}

const signedBy = keyId(readFileSync(sigFile, 'utf8'))
const trusted = keyId(JSON.parse(readFileSync(confFile, 'utf8')).plugins.updater.pubkey)
if (signedBy !== trusted) {
  console.error(`::error::The signing key (${signedBy}) is not the one Dayline trusts (${trusted})`)
  process.exit(1)
}
console.log(`The signing key matches the public key in tauri.conf.json (${trusted})`)
