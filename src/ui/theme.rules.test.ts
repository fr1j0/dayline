/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Vitest leaves CSS imports empty, so the file is read from disk.
const css = readFileSync(join(__dirname, 'theme.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** Every rule as [selector, body], comments gone; rules inside @media come out with their own selectors. */
const rules = [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]] as const)
const bodyOf = (selector: string) => rules.filter(([s]) => s.split(',').map((x) => x.trim()).includes(selector)).map(([, b]) => b).join(';')

describe('theme.css type scale', () => {
  it('uses six sizes only: 11, 12, 13, 14, 17 and 22', () => {
    const sizes = new Set([...css.matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => Number(m[1])))
    expect([...sizes].sort((a, b) => a - b)).toEqual([11, 12, 13, 14, 17, 22])
  })
})

describe('theme.css scrolling', () => {
  it('hides the system scroll bar everywhere, so nothing that scrolls, now or later, shows one', () => {
    for (const selector of ['html', 'body', '*']) expect(bodyOf(selector)).toMatch(/scrollbar-width:\s*none/)
    const webkit = bodyOf('*::-webkit-scrollbar')
    expect(webkit).toMatch(/display:\s*none/)
    expect(webkit).toMatch(/width:\s*0/)
    expect(webkit).toMatch(/height:\s*0/)
  })

  it('fades the edge that has more content, with a mask and no coloured bar', () => {
    for (const cls of ['more-above', 'more-below', 'more-left', 'more-right']) {
      expect(css).toMatch(new RegExp(`\\.${cls}[^{]*\\{[^}]*mask-image`))
    }
  })
})

describe('theme.css surfaces', () => {
  it('has no Bugs plate any more', () => {
    expect(css).not.toMatch(/--lane-bug/)
  })

  it('nests the radii: window 14, columns 10, cards 8, pills 6', () => {
    expect(bodyOf('.dd-x')).toMatch(/border-radius:\s*14px/)
    expect(bodyOf('.yd')).toMatch(/border-radius:\s*14px/)
    expect(bodyOf('.col')).toMatch(/border-radius:\s*10px/)
    expect(bodyOf('.yd-lane')).toMatch(/border-radius:\s*10px/)
    expect(bodyOf('.cd')).toMatch(/border-radius:\s*8px/)
    expect(bodyOf('.spill')).toMatch(/border-radius:\s*6px/)
  })

  it('gives cards a hover, a pressed and a focus state', () => {
    expect(bodyOf('.cd:hover')).toMatch(/box-shadow/)
    expect(bodyOf('.cd:active')).toMatch(/transform:\s*translateY\(\.5px\)/)
    expect(bodyOf('.cd:has(.tl:focus-visible)')).toMatch(/box-shadow:\s*var\(--focus\)/)
    expect(bodyOf('.cd:hover .cd-go')).toMatch(/visibility:\s*visible/)
  })

  it('keeps cards still under reduced motion', () => {
    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?\})\s*\}/.exec(css)?.[1] ?? ''
    expect(reduced).toMatch(/\.cd[^{]*\{[^}]*transition:\s*none/)
    expect(reduced).toMatch(/\.cd:active[^{]*\{[^}]*transform:\s*none/)
  })

  it("keeps the table's ring outside the faded scroller", () => {
    expect(bodyOf('.tw')).toMatch(/box-shadow:\s*0 0 0 1px var\(--line\)/)
    expect(bodyOf('.tw')).toMatch(/border-radius:\s*10px/)
    expect(bodyOf('.tw-wrap')).not.toMatch(/box-shadow/)
  })

  it('overlaps avatars by little enough to keep whole initials', () => {
    expect(bodyOf('.av + .av')).toMatch(/margin-left:\s*-3px/)
  })

  it('keeps the header to one line', () => {
    expect(bodyOf('.hd-row')).toMatch(/flex-wrap:\s*nowrap/)
    expect(bodyOf('.hd-row')).toMatch(/white-space:\s*nowrap/)
  })
})
