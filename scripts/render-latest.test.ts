/// <reference types="node" />
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const script = join(__dirname, 'render-latest.mjs')
const dir = mkdtempSync(join(tmpdir(), 'latest-'))
const sig = join(dir, 'Dayline.app.tar.gz.sig')
const notes = join(dir, 'notes.md')
writeFileSync(sig, 'dW50cnVzdGVkIGNvbW1lbnQ=\n')
writeFileSync(notes, '### Patch Changes\n\n- abc1234: Faster sync.\n')

const run = (...args: string[]) => execFileSync('node', [script, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

describe('render-latest', () => {
  it('writes the manifest the updater reads: both Macs get the one universal archive', () => {
    const json = JSON.parse(run('0.8.2', sig, notes, '2026-12-21T10:00:00Z'))
    const url = 'https://github.com/fr1j0/dayline/releases/download/v0.8.2/Dayline_0.8.2.app.tar.gz'
    expect(json).toEqual({
      version: '0.8.2',
      notes: '### Patch Changes\n\n- abc1234: Faster sync.\n',
      pub_date: '2026-12-21T10:00:00Z',
      platforms: {
        'darwin-aarch64': { signature: 'dW50cnVzdGVkIGNvbW1lbnQ=', url },
        'darwin-x86_64': { signature: 'dW50cnVzdGVkIGNvbW1lbnQ=', url },
      },
    })
  })

  it('carries the latest versions of the changelog, for an update that skips some', () => {
    const log = join(dir, 'CHANGELOG.md')
    writeFileSync(log, `# dayline\n\n${Array.from({ length: 40 }, (_, i) => `## 0.${50 - i}.0\n\n- Note.\n`).join('\n')}`)
    const { changelog, notes: own } = JSON.parse(run('0.50.0', sig, notes, '2026-12-21T10:00:00Z', log))
    expect(own).toBe('### Patch Changes\n\n- abc1234: Faster sync.\n')
    expect(changelog.match(/^## .*$/gm)).toHaveLength(30)
    expect(changelog.startsWith('## 0.50.0\n')).toBe(true)
  })

  it('refuses a bad version or a missing file', () => {
    expect(() => run('v0.8', sig, notes, '2026-12-21T10:00:00Z')).toThrow()
    expect(() => run('0.8.2', join(dir, 'missing.sig'), notes, '2026-12-21T10:00:00Z')).toThrow()
  })
})
