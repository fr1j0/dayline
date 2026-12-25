// Prints latest.json, the manifest Dayline's updater reads, for one release:
// node scripts/render-latest.mjs <version> <signature file> <notes file> <ISO date> [changelog file].
// The release workflow uploads it to the fixed `updates` release. Both Macs get the one universal archive.
import { readFileSync } from 'node:fs'

const [version, sigFile, notesFile, date, changelogFile] = process.argv.slice(2)
if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || !sigFile || !notesFile || !date) {
  console.error('usage: node scripts/render-latest.mjs <version> <signature file> <notes file> <ISO date> [changelog file]')
  process.exit(2)
}

const signature = readFileSync(sigFile, 'utf8').trim()
const notes = readFileSync(notesFile, 'utf8')
// The latest versions' sections, for an update that skips some. Apart from `notes`, which older Daylines show whole.
const VERSIONS = 30
const changelog = changelogFile
  ? readFileSync(changelogFile, 'utf8').split(/^(?=## )/m).filter((s) => s.startsWith('## ')).slice(0, VERSIONS).join('')
  : undefined
const url = `https://github.com/fr1j0/dayline/releases/download/v${version}/Dayline_${version}.app.tar.gz`
const manifest = {
  version,
  notes,
  changelog,
  pub_date: date,
  platforms: {
    'darwin-aarch64': { signature, url },
    'darwin-x86_64': { signature, url },
  },
}
process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`)
