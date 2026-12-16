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

describe('theme.css fixed frame', () => {
  const scrolls = (body: string) => /overflow(-[xy])?:\s*(auto|scroll)/.test(body)

  it('never scrolls the frame: window, app, header, banners and footer have no overflow auto', () => {
    for (const selector of ['.dd-x', '.dd-body', '.app', '.hd', '.notice', '.app-ft', '.content', '.board', '.col']) {
      expect(scrolls(bodyOf(selector)), selector).toBe(false)
    }
    expect(bodyOf('.dd-x .app')).toMatch(/overflow:\s*hidden/)
    expect(bodyOf('.dd-x .app')).toMatch(/height:\s*100%/)
  })

  it('lets the content area take the rest of the height', () => {
    expect(bodyOf('.content')).toMatch(/flex:\s*1/)
    expect(bodyOf('.content')).toMatch(/min-height:\s*0/)
  })

  it('scrolls each board column on its own, below its title', () => {
    expect(bodyOf('.col-list')).toMatch(/overflow-y:\s*auto/)
    expect(bodyOf('.col-list')).toMatch(/min-height:\s*0/)
    expect(scrolls(bodyOf('.ch'))).toBe(false)
  })

  it('scrolls the table rows both ways under a sticky head', () => {
    expect(bodyOf('.tw-wrap')).toMatch(/overflow:\s*auto/)
    const head = bodyOf('.tbl thead th')
    expect(head).toMatch(/position:\s*sticky/)
    expect(head).toMatch(/top:\s*0/)
  })

  it('draws the footer as one quiet 32px line with a hairline top', () => {
    const ft = bodyOf('.app-ft')
    expect(ft).toMatch(/height:\s*32px/)
    expect(ft).toMatch(/color:\s*var\(--mt\)/)
    expect(ft).toMatch(/border-top:\s*1px solid var\(--line\)/)
  })

  it('scrolls only the lanes in "Your day"', () => {
    expect(bodyOf('.yd-scroll')).toMatch(/overflow-y:\s*auto/)
    for (const selector of ['.yd', '.yd-h', '.yd-ft']) expect(scrolls(bodyOf(selector)), selector).toBe(false)
  })

  it('scrolls only the settings content, under its fixed header', () => {
    expect(bodyOf('.st-scroll')).toMatch(/overflow-y:\s*auto/)
    expect(scrolls(bodyOf('.st-head'))).toBe(false)
  })

  it('sets the table rows to 28, 36 and 44px for small, medium and large', () => {
    expect(bodyOf('.tbl.size-small')).toMatch(/--row-h:\s*28px/)
    expect(bodyOf('.tbl.size-medium')).toMatch(/--row-h:\s*36px/)
    expect(bodyOf('.tbl.size-large')).toMatch(/--row-h:\s*44px/)
    // The line under each row is part of its height.
    expect(bodyOf('.tbl tr.row .cell')).toMatch(/min-height:\s*calc\(var\(--row-h, 36px\) - 1px\)/)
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
    // The global guard stops every transition; cards also drop their lift and press.
    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?\})\s*\}/.exec(css)?.[1] ?? ''
    expect(reduced).toMatch(/\*, \*::before, \*::after \{[^}]*transition:\s*none !important/)
    expect(reduced).toMatch(/\.cd:hover, \.cd:active\s*\{[^}]*transform:\s*none/)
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

describe('theme.css hello in Caveat', () => {
  it('sets the script hello in Caveat 500, with a gap inside its own box so the name never touches it', () => {
    const body = bodyOf('.hw .script')
    expect(body).toMatch(/font-family:\s*'Caveat'/)
    expect(body).toMatch(/font-weight:\s*500/)
    // Padding, not margin: the reveal measures the word's box, and margin would fall outside it.
    expect(body).toMatch(/padding-inline-end:\s*\.15em/)
    expect(body).not.toMatch(/margin/)
  })
})

describe('theme.css medium meta', () => {
  it('drops the project name, never its mark, when the medium meta line runs short', () => {
    expect(bodyOf('.cd.md .ft-l')).toMatch(/container:\s*meta\s*\/\s*inline-size/)
    const queries = [...css.matchAll(/@container meta \(max-width: (\d+)px\) \{([^{}]+)\{([^{}]*)\}/g)]
    expect(queries.map((q) => Number(q[1]))).toEqual([72, 150, 210])
    for (const q of queries) {
      expect(q[2]).toMatch(/\.pj-n\s*$/)
      expect(q[3]).toMatch(/display:\s*none/)
    }
  })
})

describe('theme.css chips row', () => {
  it('takes no room when it holds only the empty tools slot', () => {
    expect(bodyOf('.hd-bar:has(> .slot:only-child:empty)')).toMatch(/display:\s*none/)
  })
})
