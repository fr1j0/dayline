/// <reference types="node" />
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The denied words are built from fragments so that this file holds none of them whole, and is scanned like the rest.
const w = (...fragments: string[]) => fragments.join('')
const FIRST = w('fer', 'nando')
const LAST = w('cas', 'tillo')
const SHORT = [w('n', 'bf'), w('co', 'dy'), w('e', 'min')]
const AT = '@'
const HOME = w('/Us', 'ers/')
const LOGIN = w('fr', '1j0')

/** Where a domain ends: no further label follows. */
const DOMAIN_END = '(?![.\\w-]*\\w)'

/**
 * What must never be in the shared repo: anyone's real name or login, an employer or client, a local path, a real
 * email address. Words match in any case. People in tests and the preview are invented ("Alex",
 * "alex-dev"); the signed-in user's own details come from GitHub at run time.
 */
const DENYLIST: readonly { what: string; pattern: RegExp }[] = [
  // Distinctive names match anywhere, inside identifiers too (first_last, FirstLast).
  {
    what: 'personal or company word',
    pattern: new RegExp([FIRST, LAST, LOGIN, w('alp', 'heya'), w('quan', 'tum[- ]wealth')].join('|'), 'i'),
  },
  // Short words that sit inside ordinary ones (reminder, codyssey) match whole, with _ as a separator.
  { what: 'personal or company word', pattern: new RegExp(`(?<![a-z0-9])(?:${SHORT.join('|')})(?![a-z0-9])`, 'i') },
  { what: 'local path', pattern: new RegExp(HOME) },
  {
    what: 'email address',
    // Any address but a GitHub no-reply one or one at example.com (each the whole domain, so example.com.evil.io
    // counts), and not an image's scale suffix such as icons/128x128@2x.png.
    pattern: new RegExp(`[\\w.+-]+${AT}`
      + `(?!(?:users\\.noreply\\.github|(?:[\\w-]+\\.)*example)\\.com${DOMAIN_END})`
      + '(?!\\d+x\\.(?:png|jpe?g|svg|webp)\\b)'
      + '(?:[A-Za-z0-9-]+\\.)+[A-Za-z]{2,}\\b'),
  },
]

/** The public addresses of this repo and its Homebrew tap, which installing needs: the one place the login may stand. */
const OWN_REPOS = new RegExp(`(?<![\\w.-])${LOGIN}/(?:homebrew-)?dayline(?![\\w-])`, 'g')

/** The copyright line of LICENSE and NOTICE, the other place the login stands, as the license's holder. */
const COPYRIGHT_FILES = ['LICENSE', 'NOTICE']
const COPYRIGHT = new RegExp(`^\\s*Copyright \\d{4} ${LOGIN}\\s*$`)

const ROOT = join(__dirname, '..')

/** The denylist entries a line hits; package-lock integrity hashes are random base64 and never count. */
function hits(file: string, line: string): string[] {
  if (COPYRIGHT_FILES.includes(file) && COPYRIGHT.test(line)) return []
  if (file.endsWith('package-lock.json') && /^\s*"integrity":/.test(line)) return []
  const rest = line.replace(OWN_REPOS, '')
  return DENYLIST.filter((d) => d.pattern.test(rest)).map((d) => d.what)
}

/** The tracked files, or null outside a git checkout (an unpacked archive), where there is nothing to scan. */
function listTracked(): string[] | null {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\0').filter(Boolean)
  } catch {
    return null
  }
}
const TRACKED = listTracked()
/** Said in the skipped tests' names, so the run shows why they did not run. */
const whyNot = TRACKED === null ? ' (skipped: not a git checkout, so there are no tracked files to scan)' : ''
const trackedFiles = (): string[] => TRACKED ?? []
// A tracked file deleted in the working tree has nothing left to scan.
const trackedTextFiles = (): string[] => trackedFiles().filter((f) => existsSync(join(ROOT, f)))

const WORD = 'personal or company word'
const Cap = (word: string) => word[0].toUpperCase() + word.slice(1)

describe('privacy guard', () => {
  it('flags names, company words, local paths and real email addresses', () => {
    const [bank, bot] = SHORT
    expect(hits('a.ts', `name="${Cap(FIRST)}"`)).toEqual([WORD])
    expect(hits('a.md', `the ${bank.toUpperCase()} board`)).toEqual([WORD])
    expect(hits('a.md', `in \`${HOME}someone/x\``)).toEqual(['local path'])
    expect(hits('a.ts', `author: 'jo${AT}acme.io'`)).toEqual(['email address'])
    expect(hits('a.ts', `mail 2fa${AT}corp.com`)).toEqual(['email address'])
    expect(hits('a.ts', `mail 1234${AT}corp.com`)).toEqual(['email address'])
    expect(hits('a.ts', `mail bob${AT}example.com.evil.io`)).toEqual(['email address'])
    expect(hits('a.ts', `set a reminder for the ${bot}ssey`)).toEqual([])
    expect(hits('a.ts', `const ${FIRST}_${LAST} = 1`)).toEqual([WORD])
    expect(hits('a.ts', `class ${Cap(FIRST)}${Cap(LAST)} {}`)).toEqual([WORD])
    expect(hits('a.ts', `const ${bank}_api = 1`)).toEqual([WORD])
    expect(hits('a.md', `org ${w('quan', 'tum')}-wealth, ${w('Quan', 'tum')} Wealth`)).toEqual([WORD])
  })

  it('lets GitHub no-reply and example.com addresses, file names with @2x and lockfile hashes through', () => {
    const [bank, bot] = SHORT
    expect(hits('a.ts', `1+alex-dev${AT}users.noreply.github.com`)).toEqual([])
    expect(hits('a.ts', `alex${AT}example.com, alex${AT}mail.example.com.`)).toEqual([])
    expect(hits('tauri.conf.json', `"icons/128x128${AT}2x.png"`)).toEqual([])
    expect(hits('package-lock.json', `      "integrity": "sha512-ab/${Cap(bot)}/${bank}+x=="`)).toEqual([])
    expect(hits('package.json', `"integrity": "${bank}"`)).toEqual([WORD])
  })

  it("lets the login through only in this repo's and its tap's addresses", () => {
    expect(hits('README.md', `brew tap ${LOGIN}/dayline`)).toEqual([])
    expect(hits('README.md', `https://github.com/${LOGIN}/homebrew-dayline.git`)).toEqual([])
    expect(hits('README.md', `by ${LOGIN}`)).toEqual([WORD])
    expect(hits('README.md', `${LOGIN}/other`)).toEqual([WORD])
    expect(hits('README.md', `${LOGIN}/dayline-notes`)).toEqual([WORD])
    expect(hits('README.md', `${LOGIN}/dayline by ${Cap(FIRST)}`)).toEqual([WORD])
  })

  it('lets the login through as the holder on the copyright line of LICENSE and NOTICE, nowhere else', () => {
    expect(hits('LICENSE', `   Copyright 2026 ${LOGIN}`)).toEqual([])
    expect(hits('NOTICE', `Copyright 2026 ${LOGIN}`)).toEqual([])
    expect(hits('README.md', `Copyright 2026 ${LOGIN}`)).toEqual([WORD])
    expect(hits('LICENSE', `Copyright 2026 ${LOGIN} and ${Cap(FIRST)} ${Cap(LAST)}`)).toEqual([WORD])
    expect(hits('LICENSE', `Copyright 2026 ${Cap(FIRST)} ${Cap(LAST)}`)).toEqual([WORD])
    expect(hits('NOTICE', `Maintained by ${LOGIN}`)).toEqual([WORD])
  })

  it.skipIf(TRACKED === null)(`finds none of it in any tracked file path${whyNot}`, () => {
    expect(hits('', `docs/${FIRST}-notes.md`)).toEqual([WORD])
    expect(trackedFiles().flatMap((f) => hits('', f).map((what) => `${f}: ${what}`))).toEqual([])
  })

  it.skipIf(TRACKED === null)(`finds none of it in any tracked text file, this one included${whyNot}`, () => {
    expect(trackedTextFiles()).toContain('src/privacy.test.ts')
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
