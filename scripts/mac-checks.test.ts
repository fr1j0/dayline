/// <reference types="node" />
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const needed = (...files: string[]) => execFileSync('node', [join(__dirname, 'mac-checks.mjs')], { encoding: 'utf8', input: files.map((f) => `${f}\n`).join('') })
const both = 'rust=true\nlayout=true\n'
const none = 'rust=false\nlayout=false\n'
const rust = 'rust=true\nlayout=false\n'
const layout = 'rust=false\nlayout=true\n'

describe('mac-checks', () => {
  it.each([
    'README.md', 'docs/development.md', 'docs/images/board-dark.webp', '.changeset/some-change.md', 'LICENSE',
    '.github/dependabot.yml', '.github/workflows/release.yml', 'packaging/dayline.rb', 'scripts/render-cask.mjs',
    'src/rules/time.test.ts', 'src/ui/Header.test.tsx', 'vitest.config.ts',
  ])('skips both for %s, which neither one reads', (file) => { expect(needed(file)).toBe(none) })

  it.each(['src/ui/theme.css', 'src/ui/App.tsx', 'src/preview/main.tsx', 'preview.html', 'vite.config.ts', 'scripts/layout/run.ts'])(
    'runs only the layout guard for %s', (file) => { expect(needed(file)).toBe(layout) })

  it.each(['src-tauri/src/lib.rs', 'src-tauri/Cargo.lock', 'src-tauri/tauri.conf.json'])(
    'runs only the Rust checks for %s', (file) => { expect(needed(file)).toBe(rust) })

  it.each(['package.json', 'package-lock.json', '.github/workflows/ci.yml', 'scripts/mac-checks.mjs', 'something/new.txt', '"src/caf\\303\\251.ts"'])(
    'runs both for %s, which may reach either', (file) => { expect(needed(file)).toBe(both) })

  it('runs what any one of the files needs', () => {
    expect(needed('README.md', 'src/ui/App.tsx')).toBe(layout)
    expect(needed('src-tauri/src/lib.rs', 'src/ui/App.tsx', 'README.md')).toBe(both)
  })

  it('runs both when it is told of no file, as when git cannot compare', () => { expect(needed()).toBe(both) })
})
