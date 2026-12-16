/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const conf = JSON.parse(readFileSync(join(__dirname, '../src-tauri/tauri.conf.json'), 'utf8'))

function directives(csp: string): Record<string, string[]> {
  return Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([k, ...v]) => [k, v]))
}

describe('production content security policy', () => {
  const csp = directives(conf.app.security.csp)

  it('is exactly this policy: a new directive or source is a reviewed change to this map', () => {
    expect(csp).toEqual({
      'default-src': ["'self'"],
      'connect-src': ["'self'", 'ipc:', 'http://ipc.localhost', 'https://api.github.com'],
      'img-src': ["'self'", 'data:', 'https://avatars.githubusercontent.com'],
      'style-src': ["'self'", "'unsafe-inline'"],
      'font-src': ["'self'"],
    })
  })

  it('loads images only from the app, data URIs and GitHub avatars', () => {
    expect(csp['img-src']).toEqual(["'self'", 'data:', 'https://avatars.githubusercontent.com'])
  })

  it('allows the avatar host nowhere else, and talks only to the GitHub API', () => {
    for (const [name, sources] of Object.entries(csp)) {
      if (name !== 'img-src') expect(sources.join(' ')).not.toContain('avatars.githubusercontent.com')
    }
    expect(csp['connect-src']).toEqual(["'self'", 'ipc:', 'http://ipc.localhost', 'https://api.github.com'])
  })

  it("loads fonts only from the app itself: every face, the brief's Newsreader included, is bundled", () => {
    expect(csp['font-src']).toEqual(["'self'"])
  })
})
