// @vitest-environment node
import { build } from 'vite'
import { expect, it } from 'vitest'

it('ships each font once, as woff2, which every macOS it runs on reads', async () => {
  const out = await build({ logLevel: 'silent', build: { write: false } })
  const files = (Array.isArray(out) ? out : [out]).flatMap((o) => ('output' in o ? o.output : []))
  const names = files.map((f) => f.fileName)
  expect(names.filter((n) => n.endsWith('.woff2')).length).toBeGreaterThan(8)
  expect(names.filter((n) => n.endsWith('.woff'))).toEqual([])
  const css = files.flatMap((f) => (f.type === 'asset' && f.fileName.endsWith('.css') ? [String(f.source)] : [])).join('')
  expect(css).toContain('format("woff2")')
  expect(css).not.toMatch(/\.woff\b|format\("woff"\)/)
  for (const [, name] of css.matchAll(/url\(\/?(assets\/[^)"']+\.woff2)\)/g)) expect(names).toContain(name)
}, 30_000)
