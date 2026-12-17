/// <reference types="node" />
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/** Where a domain ends: no further label follows. */
const DOMAIN_END = '(?![.\\w-]*\\w)'

/**
 * What must never be in the shared repo: anyone's real name or login, an employer or client, a local path, a real
 * email address. Words match in any case. People in tests and the preview are invented ("Alex",
 * "alex-dev"); the signed-in user's own details come from GitHub at run time.
 */
const DENYLIST: readonly { what: string; pattern: RegExp }[] = [
  // Distinctive names match anywhere, inside identifiers too (alex_rivera, AlexRivera).
  { what: 'personal or company word', pattern: /alex|rivera|fr1j0|employer|quantum[- ]wealth/i },
  // Short words that sit inside ordinary ones (reminder, codyssey) match whole, with _ as a separator (nbf_api).
  { what: 'personal or company word', pattern: /(?<![a-z0-9])(?:acme)(?![a-z0-9])/i },
  { what: 'local path', pattern: /\/Users\// },
  {
    what: 'email address',
    // Any address but a GitHub no-reply one or one at example.com (each the whole domain, so example.com.evil.io
    // counts), and not an image's scale suffix such as icons/128x128@2x.png.
    pattern: new RegExp('[\\w.+-]+@'
      + `(?!(?:users\\.noreply\\.github|(?:[\\w-]+\\.)*example)\\.com${DOMAIN_END})`
      + '(?!\\d+x\\.(?:png|jpe?g|svg|webp)\\b)'
      + '(?:[A-Za-z0-9-]+\\.)+[A-Za-z]{2,}\\b'),
  },
]

const ROOT = join(__dirname, '..')
// This file names the words it looks for.
const SELF = 'src/privacy.test.ts'

/** The denylist entries a line hits; package-lock integrity hashes are random base64 and never count. */
function hits(file: string, line: string): string[] {
  if (file.endsWith('package-lock.json') && /^\s*"integrity":/.test(line)) return []
  return DENYLIST.filter((d) => d.pattern.test(line)).map((d) => d.what)
}

const trackedFiles = (): string[] =>
  execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean)

// A tracked file deleted in the working tree has nothing left to scan.
const trackedTextFiles = (): string[] => trackedFiles().filter((f) => f !== SELF && existsSync(join(ROOT, f)))

describe('privacy guard', () => {
  it('flags names, company words, local paths and real email addresses, as whole words', () => {
    expect(hits('a.ts', 'name="Alex"')).toEqual(['personal or company word'])
    expect(hits('a.md', 'the Example board')).toEqual(['personal or company word'])
    expect(hits('a.md', 'in `/Users/someone/x`')).toEqual(['local path'])
    expect(hits('a.ts', "author: 'jo@acme.io'")).toEqual(['email address'])
    expect(hits('a.ts', 'mail 2fa@corp.com')).toEqual(['email address'])
    expect(hits('a.ts', 'mail 1234@corp.com')).toEqual(['email address'])
    expect(hits('a.ts', 'mail bob@example.com.evil.io')).toEqual(['email address'])
    expect(hits('a.ts', 'set a reminder for the codyssey')).toEqual([])
    expect(hits('a.ts', 'const alex_rivera = 1')).toEqual(['personal or company word'])
    expect(hits('a.ts', 'class AlexRivera {}')).toEqual(['personal or company word'])
    expect(hits('a.ts', 'const nbf_api = 1')).toEqual(['personal or company word'])
    expect(hits('a.md', 'org example-corp, Example Corp')).toEqual(['personal or company word'])
  })

  it('lets GitHub no-reply and example.com addresses, file names with @2x and lockfile hashes through', () => {
    expect(hits('a.ts', '1+alex-dev@users.noreply.github.com')).toEqual([])
    expect(hits('a.ts', 'alex@example.com, alex@mail.example.com.')).toEqual([])
    expect(hits('tauri.conf.json', '"icons/128x128@2x.png"')).toEqual([])
    expect(hits('package-lock.json', '      "integrity": "sha512-ab/Acme/xyz+x==="')).toEqual([])
    expect(hits('package.json', '"integrity": "acme"')).toEqual(['personal or company word'])
  })

  it('finds none of it in any tracked file path', () => {
    expect(hits('', 'docs/alex-notes.md')).toEqual(['personal or company word'])
    expect(trackedFiles().flatMap((f) => hits('', f).map((what) => `${f}: ${what}`))).toEqual([])
  })

  it('finds none of it in any tracked text file', () => {
    const found: string[] = []
    for (const file of trackedTextFiles()) {
      const bytes = readFileSync(join(ROOT, file))
      if (bytes.includes(0)) continue // binary: icons and the like
      bytes.toString('utf8').split('\n').forEach((line, i) => {
        for (const what of hits(file, line)) found.push(`${file}:${i + 1}: ${what}`)
      })
    }
    expect(found).toEqual([])
  })
})
