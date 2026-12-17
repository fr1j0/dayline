// Copies package.json's version, which Changesets raises, to the Tauri app and its Rust crate, so the three agree.
import { readFileSync, writeFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const edit = (path, from, to) => {
  const text = readFileSync(path, 'utf8')
  if (!from.test(text)) throw new Error(`No version found to set in ${path}`)
  writeFileSync(path, text.replace(from, to))
}
edit('src-tauri/tauri.conf.json', /"version": "[^"]+"/, `"version": "${version}"`)
edit('src-tauri/Cargo.toml', /^version = "[^"]+"/m, `version = "${version}"`)
edit('src-tauri/Cargo.lock', /(name = "dayline"\nversion = )"[^"]+"/, `$1"${version}"`)
console.log(`Version ${version} set in tauri.conf.json, Cargo.toml and Cargo.lock`)
