// Prints latest.json, the manifest Dayline's updater reads, for one release:
// node scripts/render-latest.mjs <version> <signature file> <notes file> <ISO date>.
// The release workflow uploads it to the fixed `updates` release. Both Macs get the one universal archive.
import { readFileSync } from 'node:fs'

const [version, sigFile, notesFile, date] = process.argv.slice(2)
if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || !sigFile || !notesFile || !date) {
  console.error('usage: node scripts/render-latest.mjs <version> <signature file> <notes file> <ISO date>')
  process.exit(2)
}

const signature = readFileSync(sigFile, 'utf8').trim()
const notes = readFileSync(notesFile, 'utf8')
const url = `https://github.com/fr1j0/dayline/releases/download/v${version}/Dayline_${version}.app.tar.gz`
const manifest = {
  version,
  notes,
  pub_date: date,
  platforms: {
    'darwin-aarch64': { signature, url },
    'darwin-x86_64': { signature, url },
  },
}
process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`)
