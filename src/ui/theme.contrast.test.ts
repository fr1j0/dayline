/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { themeSource } from './themeSource'

// Vitest leaves CSS imports empty, so the file is read from disk.
const css = themeSource()

/** The custom properties of the first rule whose selector is exactly `selector`. */
function tokens(selector: string): Record<string, string> {
  const at = css.indexOf(`${selector} {`)
  if (at < 0) throw new Error(`No rule for ${selector}`)
  const body = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at))
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
}

type RGBA = [number, number, number, number]

function parse(value: string): RGBA {
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1]
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1) as RGBA
  }
  const rgba = value.match(/^rgba?\(([^)]+)\)$/)
  if (rgba) {
    const [r, g, b, a = '1'] = rgba[1].split(',').map((s) => s.trim())
    return [Number(r), Number(g), Number(b), Number(a)]
  }
  throw new Error(`Not a colour: ${value}`)
}

/** `top` laid over the opaque `under`. */
function over(top: RGBA, under: RGBA): RGBA {
  const a = top[3]
  return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1) as RGBA
}

function luminance([r, g, b]: RGBA): number {
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function ratio(a: RGBA, b: RGBA): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const TEXT = ['mt', 'fa', 'bad', 'due', 'mrg', 'ok', 'ac', 'rv', 'done-tx', 'done-mt']
const LANES = ['next', 'doing', 'done']
const SURFACES = [
  'bg', 'lane', 'card', 'card-hover', 'pcb', 'band', 'panel', 'pill', 'head', 'grp', 'hover', 'pop', 'pop-hover', 'btn', 'key', 'key-pop',
  ...LANES.map((l) => `lane-${l}`),
]

// In Night shift a column's cards take a touch of its colour: at rest, hovered, with sub-issues, and an open one's band.
const TINTED = ['card', 'card-hover', 'pcb', 'band'].flatMap((s) => LANES.map((l) => `${s}-${l}`))

const DIM = ['dim-tx', 'dim-mt']
const DIM_SURFACES = [
  'bg', 'lane', 'card', 'pcb', 'band', 'panel', 'hover', 'grp', 'pill', 'acbg', 'rvbg', ...LANES.map((l) => `lane-${l}-pill`),
]

const THEMES = [
  { name: 'Daylight', tinted: [], main: tokens(':root'), panel: tokens('.yd') },
  { name: 'Night shift', tinted: TINTED, main: { ...tokens(':root'), ...tokens('[data-theme=dark]') }, panel: { ...tokens('.yd'), ...tokens('[data-theme=dark] .yd') } },
]

describe.each(THEMES)('$name contrast', ({ main, panel, tinted }) => {
  const c = (name: string) => parse(main[name])
  // The panel's tint is translucent over the window's vibrancy; the window background stands in for what shows through.
  const panelBg = over(parse(panel['yd-pn']), c('bg'))
  const panelLane = over(parse(panel['yd-hov']), panelBg)
  const surfaces: [string, RGBA][] = [
    ...[...SURFACES, ...tinted].map((s): [string, RGBA] => [s, c(s)]),
    ['panel tint', panelBg], ['panel lane', panelLane],
  ]

  // A control's state (WCAG 1.4.11): the off switch's track and knob show on the menu and on a hovered row; on, the
  // knob shows on the accent track and the track on the menu.
  it("draws the Columns menu's switches at 3:1 at least, off and on", () => {
    for (const under of ['pop', 'pop-hover']) expect(ratio(c('sw-off'), c(under)), under).toBeGreaterThanOrEqual(3)
    expect(ratio(c('sw-knob'), c('ac'))).toBeGreaterThanOrEqual(3)
    expect(ratio(c('ac'), c('pop'))).toBeGreaterThanOrEqual(3)
  })

  it.each(surfaces)('primary text is at least 7:1 on %s', (_, surface) => {
    expect(ratio(c('tx'), surface)).toBeGreaterThanOrEqual(7)
  })

  it.each(TEXT.flatMap((t) => surfaces.map(([s, rgb]): [string, string, RGBA] => [t, s, rgb])))(
    '--%s is at least 4.5:1 on %s', (text, _, surface) => {
      expect(ratio(c(text), surface)).toBeGreaterThanOrEqual(4.5)
    },
  )

  it.each(['ok', 'bad', 'due', 'mrg', 'mt', 'rv'])('an open card says --%s, and its count, readably on its own tint', (tone) => {
    expect(ratio(c(tone), c(`tone-${tone}`))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(c('tx'), c(`tone-${tone}`))).toBeGreaterThanOrEqual(7)
    expect(ratio(c('dim-mt'), c('tone-dim'))).toBeGreaterThanOrEqual(4.5)
  })

  // De-emphasised cards (a browsed day's other work) re-point their text tokens to these, never an opacity overlay.
  // Still text to read, so 4.5:1 on everything a dimmed card, row or pill can put under them.
  const dimSurfaces: [string, RGBA][] = [
    ...[...DIM_SURFACES, ...tinted.filter((s) => !s.startsWith('card-hover'))].map((s): [string, RGBA] => [s, c(s)]), ['panel tint', panelBg], ['panel lane', panelLane],
  ]
  it.each(DIM.flatMap((t) => dimSurfaces.map(([s, rgb]): [string, string, RGBA] => [t, s, rgb])))(
    'dimmed --%s is at least 4.5:1 on %s', (text, _, surface) => {
      expect(ratio(c(text), surface)).toBeGreaterThanOrEqual(4.5)
    },
  )

  // Metrics' chart shapes (WCAG 1.4.11): each kind on the panel. The stale bar's count is in text beside it.
  it.each(['ch-pr', 'ch-iss'])('--%s shows at 3:1 on the panel', (shape) => {
    expect(ratio(c(shape), c('panel'))).toBeGreaterThanOrEqual(3)
  })

  it.each([1, 2, 3, 4, 5])("shade %s of Metrics' cycle times carries its count at 4.5:1", (step) => {
    expect(ratio(c(`heat-ink-${step}`), c(`heat-${step}`))).toBeGreaterThanOrEqual(4.5)
  })

  it("the cycle times' five shades step evenly from one that shows on the panel to --ch-pr", () => {
    const against = [1, 2, 3, 4, 5].map((step) => ratio(c(`heat-${step}`), c('panel')))
    expect(against[0]).toBeGreaterThanOrEqual(1.3)
    against.slice(1).forEach((r, i) => expect(r / against[i]).toBeGreaterThanOrEqual(1.25))
    expect(main['heat-5']).toBe(main['ch-pr'])
  })

  it('done titles read quieter than open ones', () => {
    expect(ratio(c('done-tx'), c('card'))).toBeLessThan(ratio(c('tx'), c('card')))
  })

  it.each(DIM)('--%s reads as dimmed beside full-strength text on a card', (text) => {
    expect(ratio(c(text), c('card'))).toBeLessThanOrEqual(ratio(c('tx'), c('card')) / 2)
    expect(ratio(c('mt'), c('card'))).toBeGreaterThan(ratio(c(text), c('card')))
  })

  it('status pills keep their text readable', () => {
    expect(ratio(c('bad'), c('badbg'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(c('due'), c('duebg'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(c('ac'), c('acbg'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(c('rv'), c('rvbg'))).toBeGreaterThanOrEqual(4.5)
  })

  it('cards stand clear of their lanes, and carry a 1px edge', () => {
    expect(ratio(c('card'), c('lane'))).toBeGreaterThanOrEqual(1.2)
    expect(main['sh-card']).toMatch(/0 0 0 1px/)
  })

  it.each(LANES)('the %s lane names itself and its pills readably, and its mark shows on the window', (lane) => {
    const ink = c(`lane-${lane}-ink`)
    expect(ratio(ink, c(`lane-${lane}-pill`))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(ink, c(`lane-${lane}`))).toBeGreaterThanOrEqual(4.5)
    // Legend marks are not text: 3:1 against the window.
    expect(ratio(ink, c('bg'))).toBeGreaterThanOrEqual(3)
    expect(ratio(c('card'), c(`lane-${lane}`))).toBeGreaterThanOrEqual(1.2)
  })

  // A folded group's tile: the card surface at rest and hovered. Its label, count pill and summary inks read on it,
  // its icons (non-text) show at 3:1, and the tile stands off every lane. The stack edge under it is decorative.
  it.each(['card', 'card-hover'])("a folded group's tile reads on --%s", (surface) => {
    const tile = c(surface)
    expect(ratio(c('tx'), tile)).toBeGreaterThanOrEqual(7)
    expect(ratio(c('mt'), c('pill'))).toBeGreaterThanOrEqual(4.5)
    for (const ink of ['bad', 'due', 'rv']) expect(ratio(c(ink), tile), ink).toBeGreaterThanOrEqual(4.5)
    for (const icon of ['bad', 'rv', 'mt']) expect(ratio(c(icon), tile), icon).toBeGreaterThanOrEqual(3)
    for (const lane of LANES) expect(ratio(tile, c(`lane-${lane}`)), lane).toBeGreaterThanOrEqual(1.2)
  })

  it("an open group's heading reads on each lane: label and pill count 4.5:1, icons 3:1", () => {
    for (const lane of LANES) {
      const tint = c(`lane-${lane}`)
      expect(ratio(c('mt'), tint), lane).toBeGreaterThanOrEqual(4.5)
      for (const icon of ['bad', 'rv', 'mt']) expect(ratio(c(icon), tint), `${icon} on ${lane}`).toBeGreaterThanOrEqual(3)
    }
  })

  it('the footer key caps and size track show: their edge at 1.5:1 on the window and on their own fill', () => {
    // Not text: the boundary of a control, against the --bg the footer sits on.
    expect(ratio(c('keyb'), c('bg'))).toBeGreaterThanOrEqual(1.5)
    expect(ratio(c('keyb'), c('key'))).toBeGreaterThanOrEqual(1.5)
  })

  // The caps also sit on buttons and fields (--btn: the bar's ⌘K, Back to board in settings) and on Your
  // day's tint (its Quit, at rest and hovered).
  it.each([['btn'], ['panel tint'], ['panel lane']])('key caps keep their 1.5:1 edge on %s', (name) => {
    const surface = name === 'btn' ? c('btn') : name === 'panel tint' ? panelBg : panelLane
    expect(ratio(c('keyb'), surface)).toBeGreaterThanOrEqual(1.5)
  })

  it('key caps on a popover stand apart from it: a distinct fill and a 1.5:1 edge, on the surface and its active row', () => {
    for (const surface of ['pop', 'pop-hover']) {
      expect(ratio(c('keyb-pop'), c(surface)), surface).toBeGreaterThanOrEqual(1.5)
      expect(ratio(c('keyb-pop'), c('key-pop')), surface).toBeGreaterThanOrEqual(1.5)
    }
    expect(ratio(c('key-pop'), c('pop'))).toBeGreaterThanOrEqual(1.05)
  })

  it('what changed in Flow stays readable on the --acbg that marks it, statuses and sizes too', () => {
    for (const ink of ['tx', 'mt', 'fa', 'ok', 'bad', 'ac']) expect(ratio(c(ink), c('acbg')), ink).toBeGreaterThanOrEqual(4.5)
  })

  it('what a refresh changed stays readable at the strongest of its pulse', () => {
    for (const ink of ['tx', 'mt', 'fa', 'ok', 'bad', 'due', 'mrg', 'rv', 'ac', 'done-tx', 'done-mt']) expect.soft(ratio(c(ink), c('flash')), ink).toBeGreaterThanOrEqual(ink === 'tx' ? 7 : 4)
    // A figure and a chart's label pulse stronger, in an ink that turns with the tint: readable all the way down.
    const turn = Number(/@keyframes flash-hi \{[\s\S]*?\n {2}(\d+)% \{ color: var\(--flash-ink\)/.exec(css)![1])
    for (let at = 15; at <= 100; at += 1) {
      const t = (at - 15) / 85
      const tint = [0, 1, 2].map((i) => c('flash-hi')[i] * (1 - t) + c('acbg')[i] * t).concat(1) as RGBA
      expect.soft(ratio(c(at <= turn ? 'flash-ink' : 'tx'), tint), `${at}%`).toBeGreaterThanOrEqual(3.9)
    }
    expect(ratio(c('flash'), c('panel'))).toBeGreaterThan(ratio(c('acbg'), c('panel')))
  })

  it('a card a refresh marked stays readable on --acbg, and its tag reads on every column\'s ink', () => {
    for (const ink of ['tx', 'mt', 'fa', 'ok', 'bad', 'due', 'mrg', 'rv', 'done-tx', 'done-mt']) expect(ratio(c(ink), c('acbg')), ink).toBeGreaterThanOrEqual(4.5)
    for (const fill of ['ac', ...LANES.map((l) => `lane-${l}-ink`)]) expect(ratio(c('card'), c(fill)), fill).toBeGreaterThanOrEqual(4.5)
  })

  it('the applied view chip and the saved-view token read in accent ink on --acbg, their … icon at 3:1', () => {
    expect(ratio(c('ac'), c('acbg'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(c('mt'), c('acbg'))).toBeGreaterThanOrEqual(3)
  })

  // Standup sits on --bg: its script in --tx and --mt, read days in --fa, the day headings in --tx and --mt. The lit
  // day sits on the accent's 9% tint over the panel, in --tx; the tints of every project colour are checked too, so a
  // project-tinted surface stays safe. The bar's legend, the totals and the items read in --mt and --tx on the panel;
  // the clock and the speed in --tx, the keys in --tx on --key. Play and Next carry --bg ink on the accent.
  const mix = (top: RGBA, under: RGBA, share: number): RGBA =>
    [0, 1, 2].map((i) => top[i] * share + under[i] * (1 - share)).concat(1) as RGBA
  const TOPIC_COLOURS = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'fa', 'ac', 'lane-doing-ink', 'mrg']
  it("draws Standup's script, its lit topic and its buttons at 4.5:1 at least", () => {
    for (const ink of ['tx', 'mt', 'fa']) expect(ratio(c(ink), c('bg')), ink).toBeGreaterThanOrEqual(4.5)
    for (const ink of ['bad', 'ok', 'mrg', 'fa', 'mt', 'tx', 'lane-doing-ink']) {
      expect(ratio(c(ink), c('panel')), ink).toBeGreaterThanOrEqual(4.5)
    }
    for (const colour of TOPIC_COLOURS) {
      for (const share of [0.09, 0.14]) {
        expect(ratio(c('tx'), mix(c(colour), c('panel'), share)), `${colour} at ${share}`).toBeGreaterThanOrEqual(7)
      }
    }
    expect(ratio(c('tx'), c('pill'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(c('tx'), c('key'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(c('mt'), c('bg'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(c('bg'), c('ac'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(c('fa'), c('btn'))).toBeGreaterThanOrEqual(4.5)
  })

  // Non-text (WCAG 1.4.11): Play shows on the window, and its disabled icon on its fill. The progress bar's colours
  // need not: "n of N" in the footer says the same in text.
  it("shows Standup's Play button at 3:1", () => {
    expect(ratio(c('ac'), c('bg'))).toBeGreaterThanOrEqual(3)
    expect(ratio(c('fa'), c('track')), 'disabled play icon').toBeGreaterThanOrEqual(3)
  })

  it("the greeting's hello reads in accent ink on the header and on Your day's tint", () => {
    expect(ratio(c('ac'), c('bg'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(c('ac'), panelBg)).toBeGreaterThanOrEqual(4.5)
  })

  it('the collapsed dropdown reads: headings, counts and "+N more" on the wells, card text on the cards, each pill', () => {
    // A column's well over the panel's tint.
    const well = over(parse(panel['yd-well']), panelBg)
    const pill = over(parse(panel['yd-pill']), well)
    // Headings, "+N more" and "Nothing here" in --fa on the well; the count in --fa on its pill.
    expect(ratio(c('fa'), well)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(c('fa'), pill)).toBeGreaterThanOrEqual(4.5)
    // The well shows against the panel, and the cards against the well.
    expect(ratio(c('card'), well)).toBeGreaterThanOrEqual(1.05)
    // Card titles 7:1, numbers in --fa and Done's quieter titles in --mt 4.5:1, on the card and under the hover wash.
    const hovered = over(parse(panel['yd-hov']), c('card'))
    for (const surface of [c('card'), hovered]) {
      expect(ratio(c('tx'), surface)).toBeGreaterThanOrEqual(7)
      expect(ratio(c('fa'), surface)).toBeGreaterThanOrEqual(4.5)
      expect(ratio(c('mt'), surface)).toBeGreaterThanOrEqual(4.5)
    }
    // The update panel's group names and marks, on the popover.
    for (const ink of ['ac', 'rv', 'ok', 'mt']) expect(ratio(c(ink), c('pop')), `${ink} on the popover`).toBeGreaterThanOrEqual(4.5)
    for (const [ink, tint] of [['bad', 'badbg'], ['rv', 'rvbg'], ['due', 'duebg']]) {
      // The pill: its ink on its tint.
      expect(ratio(c(ink), c(tint)), `${ink} pill`).toBeGreaterThanOrEqual(4.5)
    }
    // A failing card on its tint, hovered or not: its title 7:1, its number in --fa 4.5:1. The header's count too.
    for (const surface of [c('badbg'), over(parse(panel['yd-hov']), c('badbg'))]) {
      expect(ratio(c('tx'), surface)).toBeGreaterThanOrEqual(7)
      expect(ratio(c('fa'), surface)).toBeGreaterThanOrEqual(4.5)
    }
    // The type icons on the card: bug, review, done and pull request inks at 3:1 at least.
    for (const ink of ['bad', 'rv', 'ok', 'fa']) expect(ratio(c(ink), c('card')), ink).toBeGreaterThanOrEqual(3)
  })

  it("the week bar's day plate shows on the header at 1.5:1, its label at 4.5:1 and today's bar at 3:1 on it", () => {
    expect(ratio(c('day-pl'), c('bg'))).toBeGreaterThanOrEqual(1.5)
    expect(ratio(c('day-ink'), c('day-pl'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(c('ac'), c('day-pl'))).toBeGreaterThanOrEqual(3)
  })

  // Not text and not a control's boundary: state markers, so WCAG 1.4.11's 3:1 is relaxed, but they must still show.
  // A past day's bar is the accent at about half strength; a future day's bar is hollow, a 1px --day-future-ring on
  // the header. The ring shows at 1.6:1 at least, and reads clearly weaker than the filled tint: the tint stands at
  // least 1.2 times as far off the header. Filled against hollow keeps the two apart by shape as well.
  it("the week bar's past-day tint and future-day ring show on the header, the ring the weaker", () => {
    const tint = over(parse(main['day-past']), c('bg'))
    expect(parse(main['day-past'])[3]).toBeLessThan(1)
    expect(ratio(tint, c('bg'))).toBeGreaterThanOrEqual(1.4)
    const ring = ratio(c('day-future-ring'), c('bg'))
    expect(ring).toBeGreaterThanOrEqual(1.6)
    expect(ratio(tint, c('bg'))).toBeGreaterThanOrEqual(1.2 * ring)
  })

  // A browsed past day: its bar's tint lies over the day plate, and still shows on it.
  it("the week bar's past-day tint shows on the day plate when that day is shown", () => {
    expect(ratio(over(parse(main['day-past']), c('day-pl')), c('day-pl'))).toBeGreaterThanOrEqual(1.4)
  })

  // A week bar day after today, or out of reach, is disabled: WCAG 1.4.3 exempts inactive controls from 4.5:1.
  // Its name still keeps to --fa, never an opacity, so it stays legible: at least 3:1 on the header.
  it("the week bar's disabled day names stay legible on the header", () => {
    expect(ratio(c('fa'), c('bg'))).toBeGreaterThanOrEqual(3)
  })
})

describe('Night shift layering', () => {
  const dark = THEMES[1].main
  const lum = (name: string) => luminance(parse(dark[name]))

  it.each(['next', 'doing', 'done'])("tints the %s column's cards, still clear of their column, and lighter when hovered", (lane) => {
    for (const surface of ['card', 'card-hover', 'pcb', 'band']) {
      expect(css).toMatch(new RegExp(`\\[data-theme=dark\\] \\[data-tint=${lane}\\] \\{[^}]*--${surface}: var\\(--${surface}-${lane}\\);`))
    }
    expect(ratio(parse(dark[`card-${lane}`]), parse(dark[`lane-${lane}`]))).toBeGreaterThanOrEqual(1.2)
    expect(lum(`card-hover-${lane}`)).toBeGreaterThan(lum(`card-${lane}`))
  })

  it('leaves yellow and red at least as readable on In progress cards as on the plain ones', () => {
    for (const ink of ['due', 'bad']) expect(ratio(parse(dark[ink]), parse(dark['card-doing'])), ink).toBeGreaterThanOrEqual(ratio(parse(dark[ink]), parse(dark.card)))
  })

  it('runs from a dark background, through lanes, to noticeably lighter cards', () => {
    expect(lum('bg')).toBeLessThan(lum('lane'))
    expect(lum('lane')).toBeLessThan(lum('card'))
    expect(ratio(parse(dark.lane), parse(dark.bg))).toBeGreaterThanOrEqual(1.15)
    expect(ratio(parse(dark.card), parse(dark.lane))).toBeGreaterThanOrEqual(1.3)
  })

  it.each(['next', 'doing', 'done'])('keeps the %s lane tint between the background and the cards', (lane) => {
    expect(lum('bg')).toBeLessThan(lum(`lane-${lane}`))
    expect(ratio(parse(dark.card), parse(dark[`lane-${lane}`]))).toBeGreaterThanOrEqual(1.3)
  })
})

describe('theme.css opacity', () => {
  // Opacity hides a colour from the pairs above, so text is never faded with it. These are the only
  // rules allowed to use it, and none of them paints text: bar segments, avatar photos, a native checkbox.
  // A fold is the one text exception: .collapse is at 0 only while folded (inert,
  // its content gone after the 200ms close) or mid-transition, and at rest open it is 1. @starting-style is
  // the same fold's first frame for a table row a fold adds (.collapse.open.enter). @keyframes pop-in is a
  // popover's first frame as it opens, and @keyframes su-in Standup's; both end at full opacity.
  // Flow's "Syncing…" is at 0 only while hidden from view as well, and at 1 all the time it is said.
  const ALLOWED = [
    '.day:disabled i', '@keyframes pop-in', '.collapse', '.dim .av', '@starting-style', '@keyframes su-in', '@keyframes su-beat',
    '.mt-head .mt-busy',
  ]
  const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter((m) => /(^|[;\s])opacity:\s*(0?\.\d+|0)\s*(;|$)/.test(m[2]))
    .map((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim())

  it('fades nothing but the allowed non-text things', () => {
    expect(rules).toEqual(ALLOWED)
  })

  // Transient opacity driven from script (Web Animations), which the scan above cannot see. Each one runs for
  // at most --t-slow, ends at full opacity (or removes its ghost), and is skipped under reduced motion:
  // - useFlip: an arriving card or token fades in; a leaving one's ghost fades out (the bar's tokens too).
  // - Footer (RefreshButton): the label's crossfade (old word out, new word in, --t-med) and the refresh/check icon
  //   crossfade; each ends at full opacity, or the leaving word is removed.
  // - useWindowMotion: the dropdown's open fade, and useCrossfade's ghost out and new view in (collapse and
  //   expand, Board and Table).
  const JS_ALLOWED = ['CommandBar.tsx', 'Footer.tsx', 'useFlip.ts', 'useWindowMotion.ts']
  it('fades from script only in the named transient motions', () => {
    const dir = __dirname
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
      .filter((f) => /opacity:\s*(0|0?\.\d+)\b/.test(readFileSync(join(dir, f), 'utf8')))
      .map((f) => f.split('/').pop()!)
      .sort()
    expect(files).toEqual(JS_ALLOWED)
  })
})

