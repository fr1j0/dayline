/// <reference types="node" />
import { describe, expect, it } from 'vitest'
import { themeSource } from './themeSource'

// Vitest leaves CSS imports empty, so the file is read from disk.
const css = themeSource().replace(/\/\*[\s\S]*?\*\//g, '')

/** Every rule as [selector, body], comments gone; rules inside @media come out with their own selectors. */
const rules = [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]] as const)
/** A theme block's body; :root sits after the @imports, which the rule list above cannot split from it. */
const themeBody = (selector: string) => css.slice(css.indexOf(`${selector} {`)).split('}')[0]
/** The body of an @media block, by its exact query, braces balanced. */
function mediaBody(query: string): string {
  const at = css.indexOf(`@media ${query} {`)
  if (at < 0) return ''
  let depth = 0
  for (let i = css.indexOf('{', at); i < css.length; i += 1) {
    if (css[i] === '{') depth += 1
    if (css[i] === '}' && (depth -= 1) === 0) return css.slice(css.indexOf('{', at) + 1, i)
  }
  return ''
}
/**
 * `selector` sets a transform inside @media (prefers-reduced-motion: no-preference) and nowhere else: an override
 * under `reduce` would lose to the plain rule's order or specificity, so the movement must not exist there.
 */
function transformOnlyWhenMotionWelcome(selector: string): boolean {
  const welcome = mediaBody('(prefers-reduced-motion: no-preference)')
  const outside = css.replace(welcome, '')
  const sets = (text: string) => [...text.matchAll(/([^{}@]+)\{([^{}]*)\}/g)]
    .some((m) => m[1].split(',').map((x) => x.trim()).includes(selector) && /(^|[;\s])transform:/.test(m[2]))
  return sets(welcome) && !sets(outside)
}
const bodyOf = (selector: string) => rules.filter(([s]) => s.split(',').map((x) => x.trim()).includes(selector)).map(([, b]) => b).join(';')

describe('theme.css spacing', () => {
  it('keeps every gap, padding and margin on the 4px rhythm; 1 and 2px only as hairline or optical nudges', () => {
    const off = [...css.matchAll(/(?<![\w-])(gap|row-gap|column-gap|padding(?:-[a-z-]+)?|margin(?:-[a-z-]+)?)\s*:\s*([^;}]+)/g)]
      .flatMap((m) => [...m[2].matchAll(/(-?\d+(?:\.\d+)?)px/g)].map((v) => [m[0].trim(), Math.abs(Number(v[1]))] as const))
      .filter(([, px]) => px > 2 && px % 4 !== 0)
      .map(([decl]) => decl)
    // Three exceptions: the brand's 6px from mark to name (the approved lockup's), the avatars' overlap (not
    // spacing, tested below), and the dropdown's mini cards, padded 6px top and bottom at the approved mockup's density.
    expect(off).toEqual(['margin-inline-end: 6px', 'margin-left: -3px', 'padding: 6px 8px'])
  })
})

describe('theme.css type scale', () => {
  it('uses six sizes only: 11, 12, 13, 14, 17 and 22; the collapsed dropdown adds its compact half sizes, Metrics its figures', () => {
    const sizes = new Set([...css.matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => Number(m[1])))
    expect([...sizes].sort((a, b) => a - b)).toEqual([10.5, 11, 11.5, 12, 13, 14, 17, 22, 28])
  })

  it("keeps the 28px display size to Metrics' headline figures", () => {
    expect(rules.filter(([, b]) => /font-size:\s*28px/.test(b)).map(([sel]) => sel)).toEqual(['.mt-n'])
  })

  it('keeps the half sizes (10.5, 11.5) to the collapsed dropdown, a miniature at its own density', () => {
    const half = rules.filter(([, b]) => /font-size:\s*\d+\.5px/.test(b)).map(([sel]) => sel)
    expect(half.length).toBeGreaterThan(0)
    for (const sel of half) expect(sel).toMatch(/^\.yd[\s-]/)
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

  it("gives a dropdown card the panel's wash on hover, over its tint too", () => {
    // A tint rule would otherwise outrank a plain background by order: the wash is an image over any background.
    expect(bodyOf('.yd .yd-card:hover')).toMatch(/background-image:\s*linear-gradient\(var\(--yd-hov\)/)
    expect(bodyOf('.yd .yd-card.t-bad')).toMatch(/background-color:\s*var\(--badbg\)/)
    expect(bodyOf('.yd .yd-card.t-bad')).toMatch(/color-mix\(in srgb, var\(--bad\) 35%, transparent\)/)
  })

  it("keeps inline room in the dropdown's scroller for the cards' edges and their 2px focus ring", () => {
    // A scroller clips both axes once one scrolls: without room, the rings would be cut at the sides.
    const pad = /padding:\s*\d+px (\d+)px/.exec(bodyOf('.yd-scroll'))
    expect(pad).not.toBeNull()
    expect(Number(pad![1])).toBeGreaterThanOrEqual(2)
    expect(bodyOf('.yd .yd-card:focus-visible')).toMatch(/0 0 0 2px var\(--ac\)/)
  })

  it("scrolls each dropdown column by itself, with 2px of room all round for the cards' focus ring", () => {
    // `.yd ul` resets list padding: the column's own rule must outrank it, or the ring is cut at the bottom.
    const body = bodyOf('.yd .yd-list')
    expect(body).toMatch(/overflow-y:\s*auto/)
    expect(body).toMatch(/max-height:\s*\d+px/)
    expect(body).toMatch(/(^|[;\s])padding:\s*2px(;|$|\s*$)/m)
    expect(bodyOf('.yd-list')).toBe('')
  })

  it('sets the dropdown as three equal columns on washed wells, each card title clamped to two lines', () => {
    expect(bodyOf('.yd-cols')).toMatch(/grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)/)
    // One height for all three, and each column's "more" link pinned to its foot, so the wells and links line up.
    expect(bodyOf('.yd-cols')).toMatch(/align-items:\s*stretch/)
    expect(bodyOf('.yd .yd-more')).toMatch(/margin-top:\s*auto/)
    // A column with a foot line gives its list the line's height, so no blank band under the others.
    const list = Number(/max-height:\s*(\d+)px/.exec(bodyOf('.yd .yd-list'))![1])
    const footed = Number(/max-height:\s*(\d+)px/.exec(bodyOf('.yd .yd-list:has(~ .yd-more)'))![1])
    expect(list - footed).toBe(20)
    expect(bodyOf('.yd-col')).toMatch(/background:\s*var\(--yd-well\)/)
    // Each column washed in its own colour over the morning tint: the board's lane colour, so both views agree.
    for (const [lane, board] of [['next', 'next'], ['progress', 'doing'], ['done', 'done']]) {
      expect(bodyOf(`.yd-col[data-col=${lane}]`)).toMatch(new RegExp(`background:\\s*var\\(--yd-${lane}\\)`))
      expect(bodyOf('.yd')).toMatch(new RegExp(`--yd-${lane}:\\s*color-mix\\(in srgb, var\\(--lane-${board}\\)`))
      expect(bodyOf(`.yd-col[data-col=${lane}] h2`)).toMatch(new RegExp(`color:\\s*var\\(--lane-${board}-ink\\)`))
      expect(bodyOf(`.yd-col[data-col=${lane}] .yd-count`)).toMatch(new RegExp(`background:\\s*var\\(--lane-${board}-pill\\)`))
    }
    expect(bodyOf('.yd-t')).toMatch(/-webkit-line-clamp:\s*2/)
    expect(bodyOf('.yd .yd-card')).toMatch(/font-size:\s*11\.5px/)
    expect(bodyOf('.yd .yd-card.dim .yd-t')).toMatch(/color:\s*var\(--mt\);\s*font-weight:\s*400/)
  })

  it('scrolls only the columns in the collapsed dropdown, under its fixed header', () => {
    expect(bodyOf('.yd-scroll')).toMatch(/overflow-y:\s*auto/)
    for (const selector of ['.yd', '.yd-h', '.yd-cols', '.yd-col']) expect(scrolls(bodyOf(selector)), selector).toBe(false)
  })

  it('draws settings with the app\'s own controls: a switch, segmented lanes in their colours, no native spinner', () => {
    expect(bodyOf('.st-sw')).toMatch(/appearance:\s*none/)
    expect(bodyOf('.st-sw:checked')).toMatch(/background:\s*var\(--ac\)/)
    expect(bodyOf('.st-seg .seg.l-next:has(input:checked)')).toMatch(/var\(--lane-next-pill\)/)
    expect(bodyOf('.st-seg .seg.l-doing:has(input:checked)')).toMatch(/var\(--lane-doing-pill\)/)
    expect(bodyOf('.st-seg .seg.l-done:has(input:checked)')).toMatch(/var\(--lane-done-pill\)/)
    expect(bodyOf('.st-num')).toMatch(/appearance:\s*textfield/)
    // No legends to float any more, and no faded controls.
    expect(css).not.toMatch(/\.st-sec > legend/)
    expect(css).not.toMatch(/\.st-[\w-]+[^{}]*\{[^}]*opacity/)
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
  it('never fades the window frame over the dropdown: the panel would turn see-through at its foot', () => {
    expect(bodyOf('.dd:has(.yd).more-below')).toMatch(/(^|;|\s)mask-image:\s*none/)
    expect(bodyOf('.dd:has(.yd).more-above')).toMatch(/(^|;|\s)mask-image:\s*none/)
  })

  it('has no Bugs plate any more', () => {
    expect(css).not.toMatch(/--lane-bug/)
  })

  it('nests the radii from one scale: window 16, column 14, card 10, chip 8, pill 999', () => {
    const root = themeBody(':root')
    for (const [name, px] of [['window', 16], ['col', 14], ['card', 10], ['chip', 8], ['ctl', 6], ['xs', 4]] as const) {
      expect(root, name).toMatch(new RegExp(`--r-${name}:\\s*${px}px`))
    }
    expect(root).toMatch(/--r-pill:\s*999px/)
    expect(bodyOf('.dd-x')).toMatch(/border-radius:\s*var\(--r-window\)/)
    expect(bodyOf('.yd')).toMatch(/border-radius:\s*var\(--r-window\)/)
    expect(bodyOf('.col')).toMatch(/border-radius:\s*var\(--r-col\)/)
    expect(bodyOf('.yd-col')).toMatch(/border-radius:\s*var\(--r-card\)/)
    expect(bodyOf('.yd .yd-card')).toMatch(/border-radius:\s*var\(--r-chip\)/)
    expect(bodyOf('.cd')).toMatch(/border-radius:\s*var\(--r-card\)/)
    expect(bodyOf('.tok')).toMatch(/border-radius:\s*var\(--r-chip\)/)
    expect(bodyOf('.spill')).toMatch(/border-radius:\s*var\(--r-pill\)/)
  })

  it('uses the radius tokens everywhere, bar a 50% circle and the 2-3px corners of tiny marks', () => {
    const literal = [...css.matchAll(/border-radius:\s*([^;}]+)/g)].map((m) => m[1].trim())
      .filter((v) => !/^var\(--r-[\w-]+\)$/.test(v) && v !== '50%' && !/^[23]px$/.test(v))
    expect(literal).toEqual([])
  })

  it('has one shadow scale, card, hover, popover and window, in both themes', () => {
    for (const theme of [':root', '[data-theme=dark]']) {
      for (const name of ['sh-card', 'sh-card-hover', 'sh-pop', 'sh-window']) {
        expect(themeBody(theme), `${theme} ${name}`).toMatch(new RegExp(`--${name}:`))
      }
    }
    expect(css).not.toMatch(/--edge\b|--edge-hover|--pop-shadow/)
    for (const pop of ['.menu', '.cmd-pop', '.dict']) expect(bodyOf(pop), pop).toMatch(/box-shadow:\s*var\(--sh-pop\)/)
  })

  it('gives cards a hover lift, a press that settles back, and a focus state', () => {
    expect(bodyOf('.cd:hover')).toMatch(/box-shadow:\s*var\(--sh-card-hover\)/)
    expect(bodyOf('.cd:hover')).toMatch(/transform:\s*translateY\(-1px\)/)
    expect(bodyOf('.cd:active')).toMatch(/transform:\s*translateY\(0\)/)
    expect(bodyOf('.cd:active')).toMatch(/box-shadow:\s*var\(--sh-card\)/)
    expect(bodyOf('.cd')).toMatch(/transition:[^;]*transform var\(--t-fast\)/)
    expect(bodyOf('.cd:has(.tl:focus-visible)')).toMatch(/box-shadow:\s*var\(--focus\)/)
    expect(bodyOf('.cd:hover .cd-ca')).toMatch(/visibility:\s*visible/)
  })

  it('keeps cards still under reduced motion: the lift and press exist only when motion is welcome', () => {
    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?\})\s*\}/.exec(css)?.[1] ?? ''
    expect(reduced).toMatch(/\*, \*::before, \*::after \{[^}]*transition:\s*none !important/)
    for (const sel of ['.cd:hover', '.cd:active']) expect(transformOnlyWhenMotionWelcome(sel), sel).toBe(true)
  })

  it("keeps the table's ring outside the faded scroller", () => {
    expect(bodyOf('.tw')).toMatch(/box-shadow:\s*0 0 0 1px var\(--line\)/)
    expect(bodyOf('.tw')).toMatch(/border-radius:\s*var\(--r-col\)/)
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
    // Padding, not margin: the gap stays inside the word's own box.
    expect(body).toMatch(/padding-inline-end:\s*\.15em/)
    expect(body).not.toMatch(/margin/)
  })
})

describe('theme.css fonts', () => {
  it('bundles no Newsreader: the brief it set is gone', () => {
    expect(css).not.toMatch(/newsreader/i)
  })
})

describe('theme.css card layers', () => {
  it("keeps the hover buttons clear of the number, which stays in sight and can be clicked", () => {
    for (const size of ['md', 'lg']) expect(bodyOf(`.cd.${size} > .cd-ca`)).toMatch(/right:\s*calc\(var\(--card-pad\) \+ var\(--num\)\)/)
  })

  it('puts a tint behind the status itself, only on an open card, and leaves the rest of its row plain', () => {
    for (const row of ['.cd > .ft', '.cd.open > .ft']) expect(bodyOf(row)).not.toMatch(/background/)
    for (const [tone, token] of [['ok', 'ok'], ['bad', 'bad'], ['due', 'due'], ['merged', 'mrg'], ['rv', 'rv']]) {
      expect(bodyOf(`.cd.open > .ft .st.${tone}${tone === 'due' ? ':not(.raised)' : ''}`)).toMatch(new RegExp(`background:\\s*var\\(--tone-${token}\\)`))
    }
    // The first one's patch reaches out to the left by its own padding, so its words stay where they were.
    expect(bodyOf('.cd.open > .ft .st:not(.raised)')).toMatch(/padding:\s*2px 8px/)
    expect(bodyOf('.cd.open > .ft .st:not(.raised):first-child')).toMatch(/margin-left:\s*-8px/)
  })

  it('keeps what a folded card says in sight when it opens, and as it was', () => {
    for (const [sel, body] of rules) {
      if (/\.open\b.*\.raised(?!\))/.test(sel)) expect(body, sel).not.toMatch(/display:\s*none/)
    }
    expect(bodyOf('.cd.open > .ft .st:not(.raised)')).toMatch(/font-weight:\s*600/)
  })
})

describe('theme.css consistency', () => {
  it('draws one focus ring: every focus state is var(--focus), or none where a parent draws it', () => {
    const focusRules = rules.filter(([sel]) => /:focus(-visible|-within)?\b/.test(sel))
    expect(focusRules.length).toBeGreaterThan(10)
    // The one exception: a card of the collapsed dropdown, small on a tinted well, takes a 2px accent ring in place
    // of its own edge (the ring with the background gap would read as a second card).
    const ROW = '.yd .yd-card:focus-visible'
    expect(bodyOf(ROW)).toMatch(/box-shadow:\s*0 0 0 2px var\(--ac\)/)
    for (const [sel, body] of focusRules) {
      if (sel === ROW) continue
      const shadow = /box-shadow:\s*([^;]+)/.exec(body)?.[1].trim()
      if (shadow) expect(shadow, sel).toMatch(/^(var\(--focus\)|none)$/)
      expect(body, sel).not.toMatch(/border-color/)
    }
  })

  it('cuts a long saved view name in its chip, and wraps the panel\'s filters without scrolling sideways', () => {
    expect(bodyOf('.svc')).toMatch(/max-width:\s*200px/)
    expect(bodyOf('.svc-n')).toMatch(/text-overflow:\s*ellipsis/)
    expect(bodyOf('.svc-fs')).toMatch(/flex-wrap:\s*wrap/)
    expect(bodyOf('.svc-fs')).not.toMatch(/overflow/)
    // The divider is a line of its own colour, visible on the panel in both themes, never a faded one.
    expect(bodyOf('.svc-sep')).toMatch(/background:\s*var\(--btnb\)/)
    expect(bodyOf('.svc-sep')).not.toMatch(/opacity/)
  })

  it('shows a number that opens GitHub as a link under the pointer: the hand, the accent and an underline', () => {
    const links: [link: string, number: string][] = [
      ['.rd-link', ''], ['.cdx-link', ''], ['.yd .ydp-link', ''], ['.pr-link', ''], ['.su-ref', ''],
      ['.prl-b', ' .nm'], ['.su-items a', ' .su-n'], ['.nm-open', ''],
    ]
    for (const [link, number] of links) {
      expect(bodyOf(link), link).toMatch(/cursor:\s*pointer/)
      expect(bodyOf(link), link).not.toMatch(/cursor:\s*default/)
      const hover = bodyOf(`${link}${number}:hover`)
      expect(hover, link).toMatch(/color:\s*var\(--ac\)/)
      expect(hover, link).toMatch(/text-decoration:\s*underline/)
      // In a row that opens GitHub as a whole, the number reacts to the pointer on itself, not on the title beside it.
      if (number) expect(rules.flatMap(([sel]) => sel.split(',').map((x) => x.trim())), link).not.toContain(`${link}:hover${number}`)
    }
  })

  it('shows a text button in the accent as a link under the pointer: the hand and an underline', () => {
    for (const link of ['.more', '.col-empty .lnk', '.rd-all', '.st-keep']) {
      expect(bodyOf(link), link).toMatch(/cursor:\s*pointer/)
      expect(bodyOf(link), link).not.toMatch(/cursor:\s*default/)
      expect(bodyOf(`${link}:hover`), link).toMatch(/text-decoration:\s*underline/)
    }
  })

  it('sets every count, time and number in tabular figures', () => {
    const tabular = rules.filter(([, b]) => /font-variant-numeric:\s*tabular-nums/.test(b))
      .flatMap(([s]) => s.split(',').map((x) => x.trim()))
    const counted = [
      '.cc', '.gc', '.nm', '.ft-note', '.day span', '.sprint-dates', '.av-more', '.cd-upd', '.mbc', '.pb-t',
      '.dt', '.also', '.yd .yd-more', '.hdate', '.lbl-more', '.yd-count', '.yd-n',
    ]
    for (const sel of counted) expect(tabular, sel).toContain(sel)
  })
})

describe('theme.css at any window size', () => {
  it('widens board columns only up to a 460px card, then centres them and gives the rest to the gutters', () => {
    const board = bodyOf('.board')
    expect(board).toMatch(/grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*var\(--col-max\)\)\)/)
    expect(board).toMatch(/justify-content:\s*center/)
    // The column's list pads its cards by 8px a side, so a 476px column holds a 460px card.
    expect(bodyOf('.app')).toMatch(/--col-max:\s*476px/)
    expect(bodyOf('.col-list')).toMatch(/padding:\s*\d+px 8px 8px/)
  })

  it('lets the date give way first on a narrow header: it truncates, then hides', () => {
    const date = bodyOf('.hdate')
    expect(date).toMatch(/flex:\s*1 1 0/)
    expect(date).toMatch(/container:\s*hdate \/ inline-size/)
    expect(date).toMatch(/text-overflow:\s*ellipsis/)
    expect(css).toMatch(/@container hdate \(max-width:\s*\d+px\)\s*\{\s*\.hdate-t\s*\{\s*display:\s*none;?\s*\}\s*\}/)
  })

  it('gives the table title column the width the others do not take, and never less than 200px', () => {
    expect(bodyOf('.tbl td.c-t')).toMatch(/width:\s*100%/)
    // On a narrow window the table scrolls sideways rather than squeeze the title.
    expect(bodyOf('.tbl th.h-title')).toMatch(/min-width:\s*200px/)
    expect(bodyOf('.tw-wrap')).toMatch(/overflow:\s*auto|overflow-x:\s*auto/)
  })

  it('lines the header, banners and footer up with the board on a large window, from one shared width', () => {
    expect(bodyOf('.app')).toMatch(/--frame-max:\s*calc\(3 \* var\(--col-max\) \+ 2 \* 16px\)/)
    expect(bodyOf('.board')).toMatch(/gap:\s*16px/)
    const capped = bodyOf('.dd-x .app > .hd')
    expect(capped).toMatch(/max-width:\s*var\(--frame-max\)/)
    expect(capped).toMatch(/margin-inline:\s*auto/)
    expect(bodyOf('.dd-x .app > .notice')).toBe(capped)
    // The footer keeps its hairline across the window; only its content moves in, by the board's own inset.
    expect(bodyOf('.dd-x .app-ft')).toMatch(/padding-inline:\s*max\(16px,\s*calc\(16px \+ \(100% - var\(--frame-max\)\) \/ 2\)\)/)
  })
})

describe('theme.css folded group tiles', () => {
  const cghRules = rules.filter(([sel]) => /\.cgh\b/.test(sel))

  it('never sets a group label in the danger or review ink: only the icon carries the meaning colour', () => {
    expect(cghRules.length).toBeGreaterThan(3)
    for (const [sel, body] of cghRules) {
      if (/\.gi\b|\.gsum|\.st\b/.test(sel)) continue
      expect(body, sel).not.toMatch(/color:\s*var\(--(bad|rv)\)/)
    }
    expect(bodyOf('.cgh.bugs .gi')).toMatch(/color:\s*var\(--bad\)/)
    expect(bodyOf('.cgh.reviews .gi')).toMatch(/color:\s*var\(--rv\)/)
    expect(bodyOf('.cgh .gn')).toMatch(/color:\s*var\(--(tx|mt)\)/)
    expect(bodyOf('.cg.folded .cgh .gn')).toMatch(/color:\s*var\(--tx\)/)
  })

  it('sets the count in a small muted pill right after the label', () => {
    const pill = bodyOf('.cgh .gc')
    expect(pill).toMatch(/background:\s*var\(--pill\)/)
    expect(pill).toMatch(/color:\s*var\(--mt\)/)
    expect(pill).toMatch(/border-radius:\s*var\(--r-pill\)/)
  })

  it('draws a folded group as a tile on the card surface, with a stack edge below and the card hover', () => {
    const tile = bodyOf('.cg.folded .cgh')
    expect(tile).toMatch(/background:\s*var\(--card\)/)
    expect(tile).toMatch(/border-radius:\s*var\(--r-card\)/)
    // The card's own shadow, then one sheet peeking 3px below, inset 6px each side, with a 1px edge.
    expect(tile).toMatch(/box-shadow:\s*var\(--sh-card\),\s*0 9px 0 -6px var\(--card\),\s*0 9px 0 -5px var\(--btnb\)/)
    const hover = bodyOf('.cg.folded .cgh:hover')
    expect(hover).toMatch(/background:\s*var\(--card-hover\)/)
    expect(hover).toMatch(/box-shadow:\s*var\(--sh-card-hover\),\s*0 9px 0 -6px var\(--card-hover\),\s*0 9px 0 -5px var\(--btnb\)/)
    expect(bodyOf('.cg.folded .cgh:focus-visible')).toMatch(/box-shadow:\s*var\(--focus\)/)
  })

  it('fades the tile surface in over --t-med as the group folds; the open heading has none', () => {
    const head = bodyOf('.cgh')
    expect(head).toMatch(/background:\s*none/)
    expect(head).toMatch(/transition:[^;]*background-color var\(--t-med\) var\(--ease\)/)
    expect(head).toMatch(/transition:[^;]*box-shadow var\(--t-med\) var\(--ease\)/)
  })

  it('never moves the label sideways as a group folds: the side padding holds, and the rest eases over --t-med', () => {
    const sides = (body: string) => /padding:\s*\d+px (\d+px)/.exec(body)?.[1]
    const open = rules.find(([sel]) => sel === '.cgh')![1]
    const tile = rules.find(([sel]) => sel === '.cg.folded .cgh')![1]
    expect(sides(open)).toBeDefined()
    expect(sides(tile)).toBe(sides(open))
    expect(open).toMatch(/transition:[^;]*padding var\(--t-med\) var\(--ease\)/)
    expect(open).toMatch(/transition:[^;]*margin var\(--t-med\) var\(--ease\)/)
  })

  it('puts the summary on its own line under the label, the chevron at the end of the first', () => {
    expect(bodyOf('.cgh')).toMatch(/display:\s*grid/)
    expect(bodyOf('.cgh .gsum')).toMatch(/grid-(row|area):\s*2/)
    expect(bodyOf('.cgh .gf')).toMatch(/grid-column:\s*3/)
  })

  it('turns the chevron down when open and right when folded, over the fold time', () => {
    expect(bodyOf('.chev')).toMatch(/transition:\s*transform var\(--fold-ms\) var\(--ease\)/)
    expect(bodyOf('[aria-expanded=false] .chev')).toMatch(/transform:\s*rotate\(-90deg\)/)
    expect(css).toMatch(/--fold-ms:\s*var\(--t-med\)/)
  })
})

describe('theme.css Board | Table switch', () => {
  it('raises the current view on a card plate in primary ink, the other muted on the track', () => {
    expect(bodyOf('.cmd-seg')).toMatch(/background:\s*var\(--pill\)/)
    expect(bodyOf('.seg')).toMatch(/color:\s*var\(--mt\)/)
    expect(bodyOf('.seg')).toMatch(/background:\s*none/)
    const on = bodyOf('.seg-on')
    expect(on).toMatch(/background:\s*var\(--card\)/)
    expect(on).toMatch(/color:\s*var\(--tx\)/)
    expect(on).toMatch(/box-shadow:\s*var\(--sh-card\)/)
    expect(bodyOf('.seg:focus-visible')).toMatch(/box-shadow:\s*var\(--focus\)/)
  })
})

describe('theme.css header centre line', () => {
  // The layout guard (npm run test:layout) measures the result: every centre within 1px of the greeting's x-band.
  it("trims the brand's, the greeting's and the date's boxes to their x-bands, and centres the whole row", () => {
    expect(bodyOf('.hd-row')).toMatch(/align-items:\s*center/)
    const trimmed = rules.find(([sel]) => sel.includes('.hd-row > .brand') && sel.includes('.hd-row > .h1') && sel.includes('.hd-row > .hdate'))
    expect(trimmed?.[1]).toMatch(/text-box:\s*trim-both ex alphabetic/)
    expect(trimmed?.[1]).not.toMatch(/align-self/)
    // The hello sits on the line's baseline like the name: no bottom alignment, no offset of its own.
    expect(bodyOf('.hw')).toMatch(/vertical-align:\s*baseline/)
    expect(bodyOf('.hw .script')).not.toMatch(/\btop:/)
    // No pixel offsets anywhere on the line: no transforms, no cap nudges.
    for (const sel of ['.brand', '.brand .ic', '.brand-rule', '.hdate', '.h1']) expect(bodyOf(sel)).not.toMatch(/transform|\bcap\b/)
  })

  it('keeps the clipped date from cutting its ascenders: an em of padding, cancelled by an em of margin', () => {
    const body = bodyOf('.hdate')
    expect(body).toMatch(/overflow:\s*hidden/)
    expect(body).toMatch(/padding-block:\s*1em/)
    expect(body).toMatch(/margin-block:\s*-1em/)
  })

  it('draws the brand once for the dropdown and the expanded header: Plus Jakarta Sans 800 at 14px, a 13px mark 6px from it', () => {
    expect(css).toMatch(/@import '@fontsource\/plus-jakarta-sans\/latin-800\.css';/)
    for (const sel of ['.brand', '.yd-brand']) {
      expect(bodyOf(sel)).toMatch(/font-family:\s*'Plus Jakarta Sans'/)
      expect(bodyOf(sel)).toMatch(/font-size:\s*14px/)
      expect(bodyOf(sel)).toMatch(/font-weight:\s*800/)
      const mark = bodyOf(`${sel} .ic`)
      expect(mark).toMatch(/width:\s*13px; height:\s*13px/)
      expect(mark).toMatch(/margin-inline-end:\s*6px/)
      // Raised so its centre sits on the middle of the capitals: half the font's .745em cap height.
      expect(mark).toMatch(/vertical-align:\s*calc\(\.3725em - 6\.5px\)/)
      // Its strokes thickened to the name's weight, and allowed past the 16-unit box they grow over.
      expect(mark).toMatch(/stroke:\s*currentColor; stroke-width:\s*\.5px/)
      expect(mark).toMatch(/overflow:\s*visible/)
      expect(mark).toMatch(/color:\s*var\(--ac\)/)
    }
    expect(bodyOf('.yd-h > .yd-brand')).toMatch(/text-box:\s*trim-both ex alphabetic/)
  })

  it('sets the divider 22px tall, 4px further out each side than the gap, centred by the row', () => {
    const rule = bodyOf('.brand-rule')
    expect(rule).toMatch(/height:\s*22px/)
    expect(rule).toMatch(/margin-inline:\s*4px/)
    expect(rule).not.toMatch(/align-self/)
  })
})

describe('theme.css week bar days', () => {
  it("fills a past day's bar with the soft accent tint, rings a future day's hollow in its own ring colour, keeps today solid", () => {
    expect(bodyOf('.day.past i')).toMatch(/background:\s*var\(--day-past\)/)
    const future = bodyOf('.day.future i')
    expect(future).toMatch(/background:\s*none/)
    expect(future).toMatch(/box-shadow:\s*inset 0 0 0 1px var\(--day-future-ring\)/)
    expect(future).not.toMatch(/opacity/)
    expect(bodyOf('.day.today i')).toMatch(/background:\s*var\(--ac\)/)
    // The labels keep their inks: a past day's in --mt, a future (disabled) day's in --fa.
    expect(bodyOf('.day.past span')).toMatch(/color:\s*var\(--mt\)/)
    expect(bodyOf('.day[aria-disabled=true] span')).toMatch(/color:\s*var\(--fa\)/)
  })
})

describe('theme.css saved view menu', () => {
  // .menu (260px) comes later in the file: at equal specificity it would win, so the panel and its view menus need both classes.
  it('sizes the panel at 300px and a view\'s menu at 200px, more specific than the shared .menu width', () => {
    expect(bodyOf('.menu.svc-pop')).toMatch(/width:\s*300px/)
    expect(bodyOf('.menu.svc-menu')).toMatch(/width:\s*200px/)
    expect(bodyOf('.svc-menu')).not.toMatch(/width/)
  })
})

describe('theme.css Refresh button', () => {
  it('draws a group heading\'s whole focus ring: room for it above the first one, and above the card below', () => {
    // --focus reaches 4px out: the column's scroll area keeps 4px at the top, so the first heading's ring is whole.
    expect(bodyOf('.col-list')).toMatch(/padding:\s*4px 8px 8px/)
    // A focused heading paints over the card after it, so the card doesn't hide the ring's bottom.
    expect(bodyOf('.cgh:focus-visible')).toMatch(/position:\s*relative/)
    expect(bodyOf('.cgh:focus-visible')).toMatch(/z-index:\s*1/)
  })

  it.each(['.ft-size button:focus-visible', '.seg:focus-visible', '.st-seg .seg:has(input:focus-visible)'])(
    'draws %s above the button beside it, so its focus ring is whole',
    (selector) => {
      expect(bodyOf(selector)).toMatch(/position:\s*relative/)
      expect(bodyOf(selector)).toMatch(/z-index:\s*1/)
    },
  )

  it.each(['l-next', 'l-doing', 'l-done'])('keeps the focus ring on a lane-coloured choice in Settings (%s)', (lane) => {
    // The lane colours drop the card shadow; a focused one still shows the ring, so this rule must come after them.
    const rule = `.st-seg .seg.${lane}:has(input:focus-visible)`
    expect(bodyOf(rule)).toMatch(/box-shadow:\s*var\(--focus\)/)
    const at = (sel: string) => rules.findIndex(([x]) => x.split(',').map((y) => y.trim()).includes(sel))
    expect(at(rule)).toBeGreaterThan(at(`.st-seg .seg.${lane}:has(input:checked)`))
  })

  it('shows a filter Dayline can\'t apply as a warning: a dashed amber edge and its alert icon, never struck through', () => {
    expect(bodyOf('.tok.q-off')).toMatch(/1px dashed var\(--due\)/)
    expect(bodyOf('.tok.q-off > .ic')).toMatch(/color:\s*var\(--due\)/)
    expect(bodyOf('.tok.q:focus-visible')).toMatch(/box-shadow:\s*var\(--focus\)/)
    // The chip row clips its chips (they pop in and slide), so it keeps 4px around them for the 4px focus ring.
    expect(bodyOf('.toks')).toMatch(/padding:\s*4px/)
    expect(bodyOf('.toks')).toMatch(/margin:\s*-4px/)
    expect(bodyOf('.sg-why')).toMatch(/gap:\s*8px/)
    expect(rules.filter(([sel]) => sel.includes('.tok')).map(([, b]) => b).join(';')).not.toMatch(/line-through/)
  })

  it('marks an open card with a 1px accent edge, its details under a hairline, the description at most three lines', () => {
    expect(bodyOf('.cd.open:hover')).toMatch(/box-shadow:[^;]*0 0 0 1px var\(--ac\)/)
    expect(bodyOf('.cd.open')).toMatch(/box-shadow:[^;]*0 0 0 1px var\(--ac\)/)
    expect(bodyOf('.cdx')).toMatch(/border-top:\s*1px solid var\(--sep\)/)
    expect(bodyOf('.cdx-desc')).toMatch(/-webkit-line-clamp:\s*3/)
    // A small card is one line: its details fold on their own full-width line.
    expect(bodyOf('.cd.sm')).toMatch(/flex-wrap:\s*wrap/)
    expect(bodyOf('.cd.sm > .cdx-fold')).toMatch(/flex-basis:\s*100%/)
    // Its GitHub and copy buttons stay by its first line, not over the details.
    expect(bodyOf('.cd.sm.open .cd-ca')).toMatch(/top:\s*4px/)
    expect(bodyOf('.cd.sm.open .cd-ca')).toMatch(/translate:\s*none/)
  })

  it('presses to .96 over --t-fast, fits its label with even padding, and lands in the success ink', () => {
    const body = bodyOf('.ft-refresh')
    expect(body).toMatch(/transition:[^;]*transform var\(--t-fast\) var\(--ease\)/)
    expect(body).toMatch(/transition:[^;]*color var\(--t-med\) var\(--ease\)/)
    expect(bodyOf('.ft-refresh:not([aria-disabled=true]):active')).toMatch(/transform:\s*scale\(\.96\)/)
    // Busy, the icon goes and the button narrows with it: no end padding stands in for it.
    expect(bodyOf('.ft-refresh.busy')).not.toMatch(/padding/)
    expect(body).toMatch(/padding:\s*4px 8px/)
    // The leaving label overlays the new one rather than holding the old width.
    expect(bodyOf('.rf-out')).toMatch(/position:\s*absolute/)
    expect(bodyOf('.ft-refresh.done')).toMatch(/color:\s*var\(--ok\)/)
    expect(bodyOf('.ft-refresh:focus-visible')).toMatch(/box-shadow:\s*var\(--focus\)/)
  })

  it('never turns the icon: no rotate in the Refresh rules, nor any spin token', () => {
    const refreshRules = rules.filter(([s]) => /\.(ft-refresh|rf-[\w-]+)\b/.test(s))
    expect(refreshRules.length).toBeGreaterThan(5)
    for (const [sel, body] of refreshRules) expect(body, sel).not.toMatch(/rotate/)
    expect(css).not.toMatch(/--t-turn|\.sync-[ih]\b/)
  })

  it('keeps still under reduced motion: the press scale exists only when motion is welcome', () => {
    expect(transformOnlyWhenMotionWelcome('.ft-refresh:not([aria-disabled=true]):active')).toBe(true)
  })
})

describe('theme.css refresh line', () => {
  it('lies over its hairline out of the layout, 2px, so it moves nothing', () => {
    const body = bodyOf('.rf-line')
    expect(body).toMatch(/position:\s*absolute/)
    expect(body).toMatch(/height:\s*2px/)
    expect(body).toMatch(/pointer-events:\s*none/)
    expect(bodyOf('.app-ft')).toMatch(/position:\s*relative/)
  })

  it('glides a light accent streak, about 28% wide, along it while busy, looping, only when motion is welcome', () => {
    const welcome = mediaBody('(prefers-reduced-motion: no-preference)')
    const streak = /\.rf-line\.busy::after\s*\{([^}]*)\}/.exec(welcome)?.[1] ?? ''
    expect(streak).toMatch(/width:\s*28%/)
    expect(streak).toMatch(/linear-gradient\(90deg, transparent, var\(--ac\), transparent\)/)
    expect(streak).toMatch(/animation:\s*rf-streak var\(--t-shimmer\) linear infinite/)
    expect(css.replace(welcome, '')).not.toMatch(/\.rf-line\.busy::after/)
  })

  it('is a steady accent line under reduced motion, and shows the success ink once a refresh lands', () => {
    expect(mediaBody('(prefers-reduced-motion: reduce)')).toMatch(/\.rf-line\.busy\s*\{\s*background:\s*var\(--ac\)/)
    expect(bodyOf('.rf-line.done')).toMatch(/background:\s*var\(--ok\)/)
  })
})

describe('the footer', () => {
  const body = (selector: string) => rules.filter(([sel]) => sel.split(',').map((x) => x.trim()).includes(selector)).map(([, b]) => b).join(';')

  it('keeps every control one height (24px), the ? included, and the version quiet', () => {
    expect(body('.app-ft .ib')).toMatch(/width:\s*24px/)
    expect(body('.app-ft .ib')).toMatch(/height:\s*24px/)
    expect(body('.ft-ver')).toMatch(/color:\s*var\(--fa\)/)
  })

  it('draws its dividers as 16px hairlines', () => {
    expect(body('.ft-div')).toMatch(/width:\s*1px/)
    expect(body('.ft-div')).toMatch(/height:\s*16px/)
  })
})

describe('the Metrics charts', () => {
  const body = (selector: string) => rules.filter(([sel]) => sel.split(',').map((x) => x.trim()).includes(selector)).map(([, b]) => b).join(';')

  it("draws the strip's shown week in the pull requests' blue and the others muted, each kind in its own colour, stale work on pale amber", () => {
    expect(body('.mt-svg .mt-week')).toMatch(/color-mix\(in srgb, var\(--mt\)/)
    expect(body('.mt-svg rect.pr')).toMatch(/fill:\s*var\(--ch-pr\)/)
    expect(body('.mt-svg .shown .mt-week')).toMatch(/fill:\s*var\(--ch-pr\)/)
    expect(body('.mt-svg rect.issue')).toMatch(/fill:\s*var\(--ch-iss\)/)
    expect(body('.mt-svg rect.mt-stale')).toMatch(/color-mix\(in srgb, var\(--due\) 8%/)
  })

  it('keeps red to failing checks, and shows nothing only on hover', () => {
    const metrics = rules.filter(([sel]) => /\.mt-/.test(sel))
    expect(metrics.filter(([, b]) => /--bad/.test(b)).map(([sel]) => sel)).toEqual(['.mt-pill.bad'])
    // A header to sort by darkens under the pointer; nothing appears.
    expect(metrics.filter(([sel]) => /:hover/.test(sel))).toEqual([['.mt-sort:hover', expect.stringMatching(/^\s*color: var\(--tx\);\s*$/)]])
  })
})
