/// <reference types="node" />
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * What must never be in the shared repo: anyone's real name or login, an employer or client, a local path, a real
 * email address. Words match whole and in any case. People in tests and the preview are invented ("Alex",
 * "alex-dev"); the signed-in user's own details come from GitHub at run time.
 */
const DENYLIST: readonly { what: string; pattern: RegExp }[] = [
  { what: 'personal or company word', pattern: /\b(?:alex|rivera|fr1j0|acme|example)\b/i },
  { what: 'local path', pattern: /\/Users\// },
  {
    what: 'email address',
    // An address unless it is a GitHub no-reply one or at example.com. A local part starting with a digit is not
    // taken as one, so a file name like icons/128x128@2x.png passes.
    pattern: /\b[A-Za-z][\w.+-]*@(?!users\.noreply\.github\.com\b)(?!(?:[\w-]+\.)*example\.com\b)(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\b/,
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

function trackedTextFiles(): string[] {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean)
  // A tracked file deleted in the working tree has nothing left to scan.
  return files.filter((f) => f !== SELF && existsSync(join(ROOT, f)))
}

describe('privacy guard', () => {
  it('flags names, company words, local paths and real email addresses, as whole words', () => {
    expect(hits('a.ts', 'name="Alex"')).toEqual(['personal or company word'])
    expect(hits('a.md', 'the Example board')).toEqual(['personal or company word'])
    expect(hits('a.md', 'in `/Users/someone/x`')).toEqual(['local path'])
    expect(hits('a.ts', "author: 'jo@acme.io'")).toEqual(['email address'])
    expect(hits('a.ts', 'set a reminder for the codyssey')).toEqual([])
  })

  it('lets GitHub no-reply and example.com addresses, file names with @2x and lockfile hashes through', () => {
    expect(hits('a.ts', '1+alex-dev@users.noreply.github.com')).toEqual([])
    expect(hits('a.ts', 'alex@example.com, alex@mail.example.com')).toEqual([])
    expect(hits('tauri.conf.json', '"icons/128x128@2x.png"')).toEqual([])
    expect(hits('package-lock.json', '      "integrity": "sha512-ab/Acme/xyz+x==="')).toEqual([])
    expect(hits('package.json', '"integrity": "acme"')).toEqual(['personal or company word'])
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
