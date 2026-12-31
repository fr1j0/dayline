// npm run test:layout: "Nothing moves unless the user moved it." Drives the preview (invented fixtures, no network,
// no GitHub) through the things that change by themselves, and fails when an anchor moves 0.5px or more. Each
// scenario runs in both themes at 1x and 2x (Retina). CHECKS measure the page at rest instead (the header's one
// centre line, the brand's font), in the same themes and scales.
// All four themes and scales run at once; --theme=light|dark and --scale=1|2 run only those.
// To add a scenario: append to SCENARIOS (and its anchors to EXPECTED, if the view is new).
import type { Browser, Page } from 'playwright-core'
import {
  advance, AXES, drawn, launch, openPage, resolveBrowser, runStep, servePreview, settle, TOLERANCE, type Allowance, type Move,
  type Step,
} from './harness'

type Theme = 'light' | 'dark'

/** The values of a choice to run: the one its flag names, else all. An unknown one stops the run. */
function chosen<T extends string | number>(flag: string, all: T[]): T[] {
  const given = process.argv.find((a) => a.startsWith(`--${flag}=`))?.split('=')[1]
  if (given === undefined) return all
  const found = all.filter((v) => String(v) === given)
  if (found.length === 0) throw new Error(`--${flag} is ${all.join(' or ')}, not "${given}"`)
  return found
}
const THEMES = chosen<Theme>('theme', ['light', 'dark'])
const SCALES = chosen('scale', [1, 2])
type View = 'expanded' | 'collapsed'

/**
 * Every movement the guard allows, in one place, each with its reason. Only the user may cause these; anything
 * else that moves an anchor is a failure.
 */
const ALLOWED = {
  fold: {
    anchors: /^card-/, axes: AXES, leave: true,
    reason: 'The user folded or unfolded a group: its cards leave and come back, so the cards below it move.',
  },
  size: {
    anchors: /^card-/, axes: AXES, reason: 'The user chose another card size: every card takes its new size.',
  },
  resize: {
    anchors: /./, axes: ['x', 'w'],
    reason: 'The user made the window narrower: things shift and shrink sideways to the new width, never up or down.',
  },
  filters: {
    anchors: /^card-/, axes: AXES, leave: true,
    reason: 'The user applied filters: other cards show, so each column starts afresh.',
  },
  filterTokens: {
    anchors: /^command$/, axes: ['x', 'w'],
    reason: 'The user applied filters: they show as tokens at the start of the command bar, and its input follows them.',
  },
  viewTools: {
    anchors: /^command$/, axes: ['w'],
    reason: 'The user switched to the table: its Columns icon joins the command bar after the Board | Table switch, '
      + 'and the input gives up that room; back on the board it takes it again.',
  },
  scroll: {
    anchors: /^card-next$/, axes: ['y'], reason: 'The user scrolled the Next column: its own cards move up, nothing else.',
  },
  banner: {
    anchors: /^(heading|card)-/, axes: ['y'],
    reason: 'A notice banner appeared or went, announced (role=status): it may move the board down or back up; never sideways.',
  },
  dayChip: {
    anchors: /^command$/, axes: ['x', 'w'],
    reason: 'The user chose a past day: it shows as the first chip in the command bar, and the input makes room for it; '
      + 'back on today it takes the room again. Nothing above the board grows, so the board does not move.',
  },
  rateLimit: {
    anchors: /^refresh$/, axes: ['w'],
    reason: 'GitHub rate-limited: Refresh says so in its own place ("Rate limited until …"), alone in the footer\'s '
      + 'left corner, so only it grows, into empty room; nothing beside it moves.',
  },
  syncLabel: {
    anchors: /^refresh$/, axes: ['w'],
    reason: 'The user synced: Sync fits what it says (Sync, Syncing…, Up to date), easing to each width. It has the '
      + 'footer\'s left corner to itself, so only its right edge moves, into empty room; nothing beside it moves.',
  },
  // Only for data-refresh steps.
  arrived: {
    anchors: /^card-next$/, axes: ['y'],
    reason: 'A refresh landed a new card first in Next: the cards already there move down. The other columns and the frame hold exactly.',
  },
  collapsedFoot: {
    anchors: /^yd-more-/, axes: ['y'],
    reason: 'A refresh made the tallest column taller: the three columns share its height, so each one\'s "more" link, '
      + 'pinned to the foot, moves down with it, all on one line; never sideways, and no card moves.',
  },
} satisfies Record<string, Allowance>

/** The anchors each view must show at rest, so a lost anchor fails instead of passing quietly. */
const EXPECTED: Record<View, string[]> = {
  expanded: [
    'brand', 'name', 'date', 'command', 'refresh', 'standup', 'metrics', 'size', 'version',
    'heading-next', 'heading-progress', 'heading-done', 'card-next', 'card-progress', 'card-done',
  ],
  collapsed: [
    'yd-brand', 'yd-expand', 'yd-h-next', 'yd-h-progress', 'yd-h-done',
    'yd-card-next', 'yd-card-progress', 'yd-card-done', 'yd-more-done',
  ],
}

const BOARD = /^(heading|card)-/

interface Scenario {
  name: string
  view: View
  /** Extra preview params (?views=1 for saved views). */
  params?: string
  steps: Step[]
}

const click = (selector: string) => (page: Page) => page.click(selector)
const shows = (selector: string) => (page: Page, timeout?: number) => page.waitForSelector(selector, { timeout })
/** In the DOM, shown or not (a hidden card waits for `[hidden]`). */
const inDom = (selector: string) => (page: Page, timeout?: number) =>
  page.waitForSelector(selector, { state: 'attached', timeout })
const gone = (selector: string) => (page: Page, timeout?: number) =>
  page.waitForSelector(selector, { state: 'detached', timeout })
const harness = (call: string) => (page: Page) => page.evaluate(`window.harness.${call}`)

/** The preview's fake fetch (usePreviewRefresh), and how long "Up to date" stays (useRefresh's DONE_MS). */
const FETCH_MS = 1200
const DONE_MS = 2000
/** The hover the greeting holds before its card opens (Greeting's CARD_DELAY_MS). */
const CARD_DELAY_MS = 300

/** Refresh, idle to busy to "Up to date" and back to idle, the fake clock moved on past each timer. */
const refreshSteps: Step[] = [
  { name: 'busy', act: click('[data-anchor=refresh]'), until: shows('[data-anchor=refresh][aria-busy=true]'), allow: [ALLOWED.syncLabel] },
  { name: 'success', act: (p) => advance(p, FETCH_MS), until: shows('[data-anchor=refresh].done'), allow: [ALLOWED.syncLabel] },
  { name: 'idle', act: (p) => advance(p, DONE_MS), until: gone('[data-anchor=refresh].done'), allow: [ALLOWED.syncLabel] },
]

const SCENARIOS: Scenario[] = [
  {
    name: 'Greeting: hover opens the dictionary card over the line, unhover closes it',
    view: 'expanded',
    steps: [
      {
        name: 'hover', act: async (p) => { await p.hover('.hello'); await advance(p, CARD_DELAY_MS) },
        until: shows('.greet .dict:not([hidden])'),
      },
      { name: 'unhover', act: (p) => p.mouse.move(640, 790), until: inDom('.greet .dict[hidden]') },
    ],
  },
  {
    name: 'Greeting: the dictionary card opens from the keyboard (Enter) and closes on Esc',
    view: 'expanded',
    steps: [
      {
        name: 'open', act: async (p) => { await p.focus('.hello'); await p.keyboard.press('Enter') },
        until: shows('.greet .dict:not([hidden])'),
      },
      { name: 'close', act: (p) => p.keyboard.press('Escape'), until: inDom('.greet .dict[hidden]') },
    ],
  },
  { name: 'Refresh: idle, busy, success, idle', view: 'expanded', steps: refreshSteps },
  {
    // An overlay: opening, the bones giving way to the script, stepping through it, switching to Cards and back,
    // Copy saying "Copied" and back, and closing move nothing under it.
    name: 'Standup: open over the window, the week lands, step, Cards and back, copy, Copied and back, Esc closes',
    view: 'expanded',
    params: 'week=loading',
    steps: [
      { name: 'open', act: click('[data-anchor=standup]'), until: shows('.su .su-bones') },
      { name: 'landed', act: harness('weekLoading(false)'), until: shows('.su .su-script') },
      { name: 'stepped', act: (p) => p.keyboard.press('ArrowDown'), until: shows('.su-topic.cur[data-topic="1"]') },
      { name: 'cards', act: (p) => p.click('.su-seg .seg:not(.seg-on)'), until: shows('.su .su-card') },
      { name: 'teleprompter', act: (p) => p.click('.su-seg .seg:not(.seg-on)'), until: shows('.su .su-script') },
      {
        name: 'copied',
        act: async (p) => {
          // The preview's clipboard is a stand-in: the guard measures the button, not the system clipboard.
          await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} }, configurable: true }))
          await p.click('.su-copy')
        },
        until: shows('.su-copy.done'),
      },
      { name: 'copy again', act: (p) => advance(p, DONE_MS), until: gone('.su-copy.done') },
      { name: 'closed', act: (p) => p.keyboard.press('Escape'), until: gone('.su') },
    ],
  },
  {
    name: 'Notices: offline, then rate-limited, in the footer only: nothing above the board moves',
    view: 'expanded',
    steps: [
      { name: 'offline', act: harness("notice('offline')"), until: shows('.ft-note') },
      { name: 'rate-limited', act: harness("notice('rate')"), until: shows('[data-anchor=refresh][aria-disabled=true]'), allow: [ALLOWED.rateLimit] },
      { name: 'cleared', act: harness('notice(null)'), until: gone('[data-anchor=refresh][aria-disabled=true]'), allow: [ALLOWED.rateLimit] },
    ],
  },
  {
    name: 'Data refresh: every count changes, the headings and first cards hold',
    view: 'expanded',
    steps: [{
      name: 'landed', act: harness('refreshData()'),
      // Two-digit counts in every column: the refresh landed.
      until: (p, timeout) => p.waitForFunction(
        () => [...document.querySelectorAll('.ch .cc')].every((c) => /^\d\d /.test(c.textContent ?? '')), null, { timeout },
      ),
    }],
  },
  {
    name: 'Data refresh: a new card lands first in Next, the cards move down and the frame holds',
    view: 'expanded',
    steps: [{
      name: 'landed', act: harness("refreshData('top')"), until: shows('[data-flip="I_499"][data-anchor=card-next]'),
      allow: [ALLOWED.arrived],
    }],
  },
  {
    name: 'Data refresh: cards change column, and the headings and the frame hold',
    view: 'expanded',
    steps: [{
      name: 'landed', act: harness("refreshData('moved')"), until: shows('.chg-tag.doing'), allow: [ALLOWED.arrived],
    }],
  },
  {
    name: 'Board to Table and back: the header and footer hold (allowed: view tools)',
    view: 'expanded',
    steps: [
      {
        name: 'table', act: click('.cmd-seg button:nth-child(2)'), until: shows('.content table'), leaves: BOARD,
        allow: [ALLOWED.viewTools],
      },
      {
        name: 'board', act: click('.cmd-seg button:nth-child(1)'), until: shows('[data-anchor=heading-next]'),
        allow: [ALLOWED.viewTools],
      },
    ],
  },
  {
    name: 'Scroll in the Next column: the other columns and the frame hold',
    view: 'expanded',
    // Large cards, so the column has more than it shows.
    params: 'size=large',
    steps: [{
      name: 'scrolled',
      act: (p) => p.evaluate(() => {
        const list = document.querySelector('[data-anchor=heading-next] + .col-list')
        if (!list || list.scrollHeight <= list.clientHeight) throw new Error('The Next column does not scroll')
        list.scrollTop = 120
        list.dispatchEvent(new Event('scroll'))
      }),
      allow: [ALLOWED.scroll],
    }],
  },
  {
    name: 'Fold and unfold Bugs (allowed: fold)',
    view: 'expanded',
    steps: [
      { name: 'fold', act: click('.cgh.bugs'), until: shows('.cg.folded'), allow: [ALLOWED.fold] },
      { name: 'unfold', act: click('.cgh.bugs'), until: gone('.cg.folded'), allow: [ALLOWED.fold] },
    ],
  },
  {
    name: 'Card size S, L, M (allowed: size)',
    view: 'expanded',
    steps: (['Small', 'Large', 'Medium'] as const).map((size) => ({
      name: size, act: click(`.ft-size button[aria-label="${size} cards"]`),
      until: shows(`.ft-size button[aria-label="${size} cards"][aria-pressed=true]`), allow: [ALLOWED.size],
    })),
  },
  {
    name: 'Apply a saved view with filters (allowed: filters)',
    view: 'expanded',
    params: 'views=1',
    steps: [{
      // ⌥3 applies the third saved view, Bugs this week.
      name: 'applied', act: (p) => p.keyboard.press('Alt+Digit3'),
      until: shows('.svc'), allow: [ALLOWED.filters, ALLOWED.filterTokens],
    }],
  },
  {
    name: 'Window resize (allowed: resize)',
    view: 'expanded',
    steps: [{ name: 'narrower', act: (p) => p.setViewportSize({ width: 1180, height: 800 }), allow: [ALLOWED.resize] }],
  },
  {
    name: 'Week bar: Left to yesterday and Esc back: the day is a chip in the command bar; the board stays put',
    view: 'expanded',
    steps: [
      { name: 'yesterday', act: (p) => p.keyboard.press('ArrowLeft'), until: shows('.cmd .day-tok'), allow: [ALLOWED.dayChip] },
      { name: 'today', act: (p) => p.keyboard.press('Escape'), until: gone('.cmd .day-tok'), allow: [ALLOWED.dayChip] },
    ],
  },
  {
    // Browsing stops at today: the days after it show but cannot be chosen, so the arrow leaves today shown and no
    // day chip comes in.
    name: 'Week bar: Right on today moves nothing',
    view: 'expanded',
    steps: [{
      name: 'right', act: (p) => p.keyboard.press('ArrowRight'),
      until: async (p, timeout) => {
        await shows('.week .day.today[aria-pressed=true]')(p, timeout)
        if (await p.$('.day-tok')) throw new Error('a day chip appeared')
      },
    }],
  },
  {
    name: 'Collapsed ⌘R: the line under the header streaks, then shows the success ink, then rests; nothing moves',
    view: 'collapsed',
    steps: [
      { name: 'busy', act: (p) => p.keyboard.press('Meta+r'), until: inDom('.yd-h > .rf-line.busy') },
      { name: 'success', act: (p) => advance(p, FETCH_MS), until: inDom('.yd-h > .rf-line.done') },
      { name: 'idle', act: (p) => advance(p, DONE_MS), until: inDom('.yd-h > .rf-line.idle') },
    ],
  },
  {
    name: 'Collapsed fetch nobody asked for (a show, the timer): the line streaks and rests; nothing moves',
    view: 'collapsed',
    steps: [
      { name: 'fetching', act: harness('fetching(true)'), until: inDom('.yd-h > .rf-line.busy') },
      { name: 'landed', act: harness('fetching(false)'), until: inDom('.yd-h > .rf-line.idle') },
    ],
  },
  {
    name: 'Collapsed hover: a card takes the wash, nothing moves',
    view: 'collapsed',
    steps: [
      { name: 'hover', act: (p) => p.hover('[data-anchor=yd-card-next]'), until: shows('[data-anchor=yd-card-next]:hover') },
      { name: 'unhover', act: (p) => p.mouse.move(2, 2) },
    ],
  },
  {
    name: 'Collapsed keyboard: the arrows move the focus ring down a column and across, nothing moves',
    view: 'collapsed',
    steps: [
      { name: 'first', act: (p) => p.keyboard.press('ArrowDown'), until: shows('[data-anchor=yd-card-next]:focus-visible') },
      { name: 'down', act: (p) => p.keyboard.press('ArrowDown'), until: shows('[data-col=next] li:nth-child(2) .yd-card:focus-visible') },
      { name: 'right', act: (p) => p.keyboard.press('ArrowRight'), until: shows('[data-col=progress] .yd-card:focus-visible') },
      { name: 'right again', act: (p) => p.keyboard.press('ArrowRight'), until: shows('[data-col=done] .yd-card:focus-visible') },
      { name: 'back', act: (p) => p.keyboard.press('ArrowLeft'), until: shows('[data-col=progress] .yd-card:focus-visible') },
    ],
  },
  {
    name: 'Collapsed notice: offline shows one line at the foot, under the columns; nothing above it moves',
    view: 'collapsed',
    steps: [
      { name: 'offline', act: harness("notice('offline')"), until: shows('.yd-notice') },
      { name: 'cleared', act: harness('notice(null)'), until: gone('.yd-notice') },
    ],
  },
  {
    name: 'Collapsed data refresh: a new failing card lands first in In progress, the counts change, nothing moves',
    view: 'collapsed',
    steps: [{
      name: 'landed', act: harness("refreshData('needs')"),
      until: shows('[data-anchor=yd-card-progress]:has(.yd-t:text-is("Sync stops after the laptop sleeps"))'),
      allow: [ALLOWED.collapsedFoot],
    }],
  },
]

/**
 * A check of the page at rest, not of movement: it measures and returns its problems, empty when all is well. Runs
 * in both themes at 1x and 2x, like the scenarios.
 */
interface Check {
  name: string
  view: View
  params?: string
  run(page: Page): Promise<string[]>
}

/** Within this much, in CSS pixels, two centres share one line. */
const CENTRE_TOLERANCE = 1

/**
 * The brand under `selector` is drawn in Plus Jakarta Sans 800 for real: the computed weight and family, the bundled
 * 800 face loaded (not a system fallback), and no synthetic bold that could thicken or thin it. Its 13px mark
 * centres on the name's capitals.
 */
async function brandFont(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel)
    if (!el) return [`${sel} is missing`]
    const style = getComputedStyle(el)
    const problems: string[] = []
    if (style.fontWeight !== '800') problems.push(`${sel} weight is ${style.fontWeight}, not 800`)
    const family = style.fontFamily.split(',')[0].trim().replace(/["']/g, '')
    if (family !== 'Plus Jakarta Sans') problems.push(`${sel} font is ${family}, not Plus Jakarta Sans`)
    if (style.fontSynthesisWeight !== 'none') problems.push(`${sel} may synthesise its weight (${style.fontSynthesisWeight})`)
    const face = [...document.fonts].find((f) => f.family.replace(/["']/g, '') === 'Plus Jakarta Sans' && f.weight === '800'
      && f.status === 'loaded')
    if (!face || !document.fonts.check(`800 ${style.fontSize} "Plus Jakarta Sans"`, el.textContent ?? '')) {
      problems.push(`${sel}: the Plus Jakarta Sans 800 face is not loaded`)
    }
    if (style.fontSize !== '14px') problems.push(`${sel} is ${style.fontSize}, not 14px`)
    const svg = el.querySelector('svg')
    const mark = svg?.getBoundingClientRect()
    if (!svg || !mark || mark.width !== 13 || mark.height !== 13) return [...problems, `${sel}'s mark is not 13px`]
    // The capitals' band: a probe one cap height tall standing on the name's baseline.
    const probe = document.createElement('span')
    probe.style.cssText = 'display: inline-block; width: 0; height: 1cap; vertical-align: baseline'
    el.append(probe)
    const caps = probe.getBoundingClientRect()
    probe.remove()
    const off = (mark.top + mark.height / 2) - (caps.top + caps.height / 2)
    if (Math.abs(off) > 0.5) problems.push(`${sel}'s mark centres ${off.toFixed(2)}px off the name's capitals`)
    return problems
  }, selector)
}

/** The expanded window at its smallest (windowSize.ts), and what a popover keeps from its sides (placement.ts). */
const MIN_WINDOW = { width: 820, height: 520 }
const POP_MARGIN = 8

/**
 * Opens a popover, lets it unfold, and says whether it left the window or came within 8px of a side (and, given a
 * `width`, whether it is drawn that wide); then Esc.
 */
async function opensInside(page: Page, what: string, open: (p: Page) => Promise<unknown>, selector: string, width?: number) {
  await open(page)
  await page.waitForSelector(selector)
  await settle(page)
  const r = await page.$eval(selector, (el) => {
    const b = el.getBoundingClientRect()
    return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: innerWidth, height: innerHeight }
  })
  const m = POP_MARGIN - TOLERANCE
  const out = r.left < m || r.top < m || r.right > r.width - m || r.bottom > r.height - m
  await page.keyboard.press('Escape')
  await page.waitForSelector(selector, { state: 'detached' })
  const at = [r.left, r.top, r.right, r.bottom].map((n) => Math.round(n)).join(', ')
  const problems = out ? [`${what} leaves the ${r.width}×${r.height} window, or comes within 8px of its side: ${at}`] : []
  const drawn = r.right - r.left
  if (width !== undefined && Math.abs(drawn - width) >= TOLERANCE) problems.push(`${what} is ${drawn}px wide, not ${width}px`)
  return problems
}

/** An overlay that takes the whole expanded frame: its box is the frame's, to the pixel, then Esc takes it away. */
async function coversFrame(page: Page, what: string, open: (p: Page) => Promise<unknown>, selector: string) {
  await open(page)
  await page.waitForSelector(selector)
  await settle(page)
  const [sheet, frame] = await Promise.all([selector, '.dd-x'].map((sel) => page.$eval(sel, (el) => {
    const b = el.getBoundingClientRect()
    return [b.left, b.top, b.right, b.bottom]
  })))
  await page.keyboard.press('Escape')
  await page.waitForSelector(selector, { state: 'detached' })
  const off = sheet.some((n, i) => Math.abs(n - frame[i]) >= TOLERANCE)
  return off ? [`${what} is drawn at ${sheet.map(Math.round).join(', ')}, not over the frame at ${frame.map(Math.round).join(', ')}`] : []
}

/**
 * A page's header, as Settings, Flow and Standup share it: the title 20px below the frame's top, the back arrow
 * before it and the Esc key after everything else, the three on one centre line.
 */
async function pageHeader(page: Page, what: string, title: string): Promise<{ problems: string[]; look: string }> {
  await settle(page)
  return page.evaluate(([what, title]) => {
    const problems: string[] = []
    // How the title and the dates beside it are drawn, to compare across the pages.
    const style = (el: Element | null | undefined) => {
      if (!el) return 'none'
      const c = getComputedStyle(el)
      return `${c.fontFamily.split(',')[0]} ${c.fontSize}/${c.lineHeight} ${c.fontWeight} ${c.letterSpacing} ${c.color}`
    }
    // Settings' preview is the page itself, with no window frame around it: the page is the frame.
    const frame = (document.querySelector('.dd-x') ?? document.documentElement).getBoundingClientRect()
    const h = document.querySelector(title)
    const row = h?.closest('.st-title, .mt-head, .su-h')
    const back = row?.querySelector('[aria-label="Back to board"]')
    const esc = [...(row?.querySelectorAll('kbd') ?? [])].find((k) => k.textContent === 'Esc')
    if (!h || !row) return { problems: [`${what}: no title row`], look: '' }
    const t = h.getBoundingClientRect()
    if (Math.abs(t.top - frame.top - 20) > 1) problems.push(`${what}: the title is ${(t.top - frame.top).toFixed(0)}px below the top, not 20`)
    if (!back) problems.push(`${what}: no back arrow`)
    if (!esc) problems.push(`${what}: no Esc key`)
    const mid = (r: DOMRect) => r.top + r.height / 2
    if (back) {
      const b = back.getBoundingClientRect()
      if (b.right > t.left) problems.push(`${what}: the back arrow is not before the title`)
      if (Math.abs(mid(b) - mid(t)) > 1) problems.push(`${what}: the back arrow is off the title's line`)
    }
    if (esc) {
      const e = esc.getBoundingClientRect()
      const last = Math.max(...[...row.querySelectorAll('*')].filter((el) => !esc.contains(el) && el !== esc).map((el) => el.getBoundingClientRect().right))
      if (e.left < last - 1) problems.push(`${what}: the Esc key is not last on the line`)
      if (Math.abs(mid(e) - mid(t)) > 1) problems.push(`${what}: the Esc key is off the title's line`)
    }
    const dates = row.querySelector('.mt-range, .su-range')
    return { problems, look: `title ${style(h)}${dates ? `; dates ${style(dates)}` : ''}` }
  }, [what, title] as const)
}

/** The preview at the smallest window, its page the window (?frame=window), settled. */
async function atMinimumWindow(page: Page) {
  await page.setViewportSize(MIN_WINDOW)
  await settle(page)
}

/**
 * What a refresh changed: every mark is there, nothing cuts a tag, and each is clear of its
 * card's title, and nothing is a pixel off once the marks have faded.
 */
const refreshMarks = (what: string, params: string, marks: { tags: string[]; parts: number }): Check => ({
  name: `What a refresh changed, ${what}: the marks show, cover no card's title, and leave nothing moved when they go`,
  view: 'expanded',
  params,
  run: async (page) => {
    await harness("refreshData('moved')")(page)
    await page.waitForSelector('.chg-tag')
    await settle(page)
    const problems = await page.evaluate((want) => {
      const out: string[] = []
      const tags = [...document.querySelectorAll('.chg-tag')]
      const said = tags.map((t) => t.textContent).sort().join(', ')
      if (said !== want.tags.join(', ')) out.push(`the tags say "${said}"`)
      const parts = document.querySelectorAll('.chg').length
      if (parts !== want.parts) out.push(`${parts} parts are outlined, not ${want.parts}`)
      for (const tag of tags) {
        // One further down its column than fits is scrolled to, as the user would.
        tag.scrollIntoView({ block: 'center' })
        const t = tag.getBoundingClientRect()
        for (let el = tag.parentElement; el; el = el.parentElement) {
          if (getComputedStyle(el).overflowY === 'visible') continue
          const c = el.getBoundingClientRect()
          if (t.left < c.left || t.right > c.right || t.top < c.top || t.bottom > c.bottom) out.push(`"${tag.textContent}" is cut by ${el.className}`)
        }
        // In a row it lies over the end of a title long enough to reach it, so the title need not make room and take it back.
        const title = tag.closest('.cd')?.querySelector('.tl')
        if (!title) continue
        const text = document.createRange()
        text.selectNodeContents(title)
        if ([...text.getClientRects()].some((r) => r.left < t.right - 1 && r.right > t.left + 1 && r.top < t.bottom - 2 && r.bottom > t.top + 2)) {
          out.push(`"${tag.textContent}" covers its title`)
        }
      }
      return out
    }, marks)
    const boxes = () => page.evaluate(() => [...document.querySelectorAll('.cd, .cgh, tr.row td')]
      .map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(' ') }))
    const marked = await boxes()
    await advance(page, 4000)
    await advance(page, 1000)
    await settle(page)
    if (await page.$('.chg-tag, .chg, .chg-card, .chg-row, .chg-fading')) problems.push('something is still marked after 5 seconds')
    if ((await boxes()).join() !== marked.join()) problems.push('something moved when the marks went')
    return problems
  },
})
const MARKED = ['From In progress', 'From Next', 'New']

/**
 * The header's one centre line, with the hello in `params`' language and, if `narrow`, at the smallest window. In any
 * language the hello stays inside the header row, top to bottom, and the name follows it on the right.
 */
const headerLine = (label: string, params?: string, narrow = false): Check => ({
  // The x-band of a text: a probe one x-height tall standing on the text's baseline, in the text's own font. The
  // brand's mark centres on the name's capitals instead (brandFont).
  name: `Header${label}: the brand's and the date's x-bands, the divider, the week bar and the controls centre on `
    + "the greeting's x-band; the hello stays in the row, the name after it",
  view: 'expanded',
  params,
  run: async (page) => {
    if (narrow) await atMinimumWindow(page)
    const line = await page.evaluate((tolerance) => {
      const at = (sel: string) => {
        const el = document.querySelector<HTMLElement>(sel)
        if (!el) throw new Error(`${sel} is missing`)
        return el
      }
      const mid = (sel: string) => { const r = at(sel).getBoundingClientRect(); return r.top + r.height / 2 }
      const xBand = (sel: string) => {
        const probe = document.createElement('span')
        probe.style.cssText = 'display: inline-block; width: 0; height: 1ex; vertical-align: baseline'
        at(sel).append(probe)
        const r = probe.getBoundingClientRect()
        probe.remove()
        return r.top + r.height / 2
      }
      const centre = xBand('.hd-row .gname')
      const parts: [string, number][] = [
        ["the brand word's x-band", xBand('.hd-row > .brand')],
        ['the divider', mid('.hd-row > .brand-rule')],
        ["the date's x-band", xBand('.hd-row .hdate-t')],
        ['the week bar', mid('.hd-row > .week')],
        ['the window controls', mid('.hd-row > .wc')],
      ]
      const problems = parts.filter(([, y]) => Math.abs(y - centre) > tolerance)
        .map(([what, y]) => `${what} centres at ${y.toFixed(2)}px, the greeting's x-band at ${centre.toFixed(2)}px`)
      const row = at('.hd-row').getBoundingClientRect()
      const hello = at('.hd-row .hello').getBoundingClientRect()
      const name = at('.hd-row .gname').getBoundingClientRect()
      if (hello.top < row.top - tolerance || hello.bottom > row.bottom + tolerance) {
        problems.push(`the hello runs ${hello.top.toFixed(2)} to ${hello.bottom.toFixed(2)}px, outside the header row's `
          + `${row.top.toFixed(2)} to ${row.bottom.toFixed(2)}px`)
      }
      if (name.left < hello.right - tolerance) {
        problems.push(`the name starts at ${name.left.toFixed(2)}px, before the hello ends at ${hello.right.toFixed(2)}px`)
      }
      return problems
    }, CENTRE_TOLERANCE)
    return [...line, ...await brandFont(page, '.hd-row > .brand')]
  },
})

/** What is wrong with the Metrics page as it stands; runs in the page. `wide`: from 960px, where it has four columns. */
function metricsProblems(wide: boolean): string[] {
  const out: string[] = []
  const box = (el: Element) => el.getBoundingClientRect()
  const scroll = box(document.querySelector('.mt-scroll')!)
  const panels = [...document.querySelectorAll('.mt-panel')]
  if (panels.length !== 6) out.push(`${panels.length} panels, not 6`)
  const name = (p: Element) => p.querySelector('h2')?.textContent ?? p.className
  const meet = (a: DOMRect, b: DOMRect, room: number) =>
    a.left < b.right + room && b.left < a.right + room && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
  for (const p of panels) {
    const r = box(p)
    if (r.left < scroll.left - 0.5 || r.right > scroll.right + 0.5) out.push(`"${name(p)}" leaves the page sideways`)
  }
  panels.forEach((a, i) => {
    for (const b of panels.slice(i + 1)) if (meet(box(a), box(b), -0.5)) out.push(`"${name(a)}" overlaps "${name(b)}"`)
  })
  const cells = [...document.querySelectorAll('.mt-strip .mt-cell')].map(box)
  if (cells.length !== 4) out.push(`${cells.length} strip cells, not 4`)
  const tops = [...new Set(cells.map((c) => Math.round(c.top)))]
  if (tops.length !== (wide ? 1 : 2)) out.push(`the strip's cells sit in ${tops.length} rows, not ${wide ? 1 : 2}`)
  for (const top of tops) {
    const row = cells.filter((c) => Math.round(c.top) === top)
    if (new Set(row.map((c) => Math.round(c.height))).size > 1) out.push('the strip\'s cells in one row differ in height')
  }
  if (wide) {
    // Four columns of the grid: a half spans two, a wide panel all four, each on the columns' own edges.
    const grid = document.querySelector('.mt-grid')!
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').map(parseFloat)
    const gap = parseFloat(getComputedStyle(grid).columnGap)
    const g = box(grid)
    if (cols.length !== 4) out.push(`${cols.length} grid columns, not 4`)
    const lefts = cols.map((_, k) => g.left + cols.slice(0, k).reduce((n, c) => n + c + gap, 0))
    for (const p of panels) {
      const r = box(p)
      const span = p.classList.contains('mt-half') ? 2 : 4
      const at = lefts.findIndex((l) => Math.abs(l - r.left) < 0.5)
      const width = cols.slice(Math.max(at, 0), Math.max(at, 0) + span).reduce((n, c) => n + c, 0) + gap * (span - 1)
      if (at < 0 || Math.abs(width - r.width) > 0.5) out.push(`"${name(p)}" (${Math.round(r.left)}–${Math.round(r.right)}) is off the four columns`)
    }
  }
  // What an empty panel says stands on one line with its neighbour's.
  const said = [...document.querySelectorAll('.mt-half .mt-none')].map(box)
  for (const a of said) for (const b of said) if (Math.abs(a.top - b.top) > 0.5 && Math.abs(a.top - b.top) < 12) out.push('two empty panels say so on different lines')
  for (const p of panels) {
    const edge = box(p)
    // No text runs past its panel or its column; a long name ends in an ellipsis instead.
    for (const el of p.querySelectorAll('h3, .mt-aside, .mt-count, .mt-def, .mt-n, .mt-when, .mt-delta, .mt-ctx, .mt-legend > *, .st-seg, .mt-pick, .mt-none, .mt-table th, .mt-table td')) {
      const r = box(el)
      const ends = getComputedStyle(el).textOverflow === 'ellipsis' && getComputedStyle(el).overflowX === 'hidden'
      if (r.width > 0 && ((el.scrollWidth > el.clientWidth + 0.5 && !ends && el.clientWidth > 0) || r.right > edge.right + 0.5)) out.push(`"${el.textContent}" runs past its panel`)
    }
    const head = [...p.querySelectorAll('.mt-panel-h > *')]
    head.forEach((a, i) => { for (const b of head.slice(i + 1)) if (meet(box(a), box(b), 2)) out.push(`"${a.textContent}" touches "${b.textContent}"`) })
    if (head.some((h) => box(h).height > 21)) out.push(`the title line of "${name(p)}" wraps`)
    // What the charts draw stays inside the panel, and no two of their words touch.
    for (const svg of p.querySelectorAll('.mt-svg')) {
      for (const el of svg.querySelectorAll('text, rect, path, line')) {
        const r = box(el)
        if (r.left < edge.left || r.right > edge.right || r.top < edge.top || r.bottom > edge.bottom) out.push(`a ${el.tagName} (${el.textContent}) leaves "${name(p)}"`)
      }
      const words = [...svg.querySelectorAll('text')]
      words.forEach((a, i) => { for (const b of words.slice(i + 1)) if (meet(box(a), box(b), 1)) out.push(`"${a.textContent}" touches "${b.textContent}" in "${name(p)}"`) })
    }
    // One line a row, and the rows that show, whole: the first 3 or 4, or once scrolled the last.
    const rows = [...p.querySelectorAll('.mt-table tbody tr')].map(box)
    if (rows.length === 0) continue
    const view = p.querySelector('.mt-rows-in')
    // Those that fill their panel share what is left over, less than a row, to the pixel.
    const fill = p.querySelector('.mt-fill')
    const most = fill ? Math.max(4, Math.floor((box(fill).height - 27.5) / 37)) : 3
    const over = fill && rows.length >= most ? (box(fill).height - 28) / most : 37
    if (rows.some((r) => Math.abs(r.height - over) > 1.01)) out.push(`a row of "${name(p)}" is not one line of ${over}px`)
    if (fill && Math.abs(box(fill).bottom - edge.bottom) > 0.5) out.push(`the list of "${name(p)}" stops ${edge.bottom - box(fill).bottom}px above its panel's edge`)
    const top = box(p.querySelector('.mt-table thead')!).bottom
    const bottom = Math.min(edge.bottom, view ? box(view).bottom : edge.bottom)
    const stuck = view ? box(p.querySelector('.mt-table th')!).bottom : top
    const seen = rows.filter((r) => r.bottom > stuck + 1.5 && r.top < bottom - 1.5)
    if (seen.length !== Math.min(most, rows.length)) out.push(`"${name(p)}" shows ${seen.length} rows, not ${Math.min(most, rows.length)}`)
    if (rows.length >= most && Math.abs(edge.bottom - seen[seen.length - 1].bottom) > 1.5) out.push(`"${name(p)}" ends ${edge.bottom - seen[seen.length - 1].bottom}px above its panel's edge`)
    if (seen.some((r) => r.top < stuck - 1.5 || r.bottom > bottom + 1.5)) out.push(`"${name(p)}" cuts a row`)
    if ((view !== null) !== rows.length > most) out.push(`"${name(p)}" ${view ? 'scrolls with nothing more to show' : 'does not scroll'}`)
  }
  // A short repository name stays whole at every size.
  const repo = [...document.querySelectorAll('.mt-table .mt-repo')].find((el) => el.textContent === 'acme/api')
  if (!repo || repo.scrollWidth > repo.clientWidth) out.push('"acme/api" is missing or cut short')
  // The header is one line, nothing in it touching. Its dates give way first, then the menu's label.
  const [heading, dates] = ['h1', '.mt-range'].map((sel) => document.querySelector<HTMLElement>(`.mt-head ${sel}`)!)
  if (heading.textContent !== 'Flow' || !dates.textContent!.startsWith('This week, ')) out.push(`the header says "${heading.textContent} ${dates.textContent}"`)
  // Whole beside the menu as it opens first; a long repository's name may cut its end.
  if (document.querySelector('.mt-head .mt-pick')?.textContent === 'All repositories' && !document.querySelector('.mt-head .mt-failed') && dates.scrollWidth > dates.clientWidth) out.push(`the header's dates are cut short: ${dates.scrollWidth}px in ${dates.clientWidth}`)
  const line = [...document.querySelectorAll('.mt-head > *')]
  line.forEach((a, i) => { for (const b of line.slice(i + 1)) if (meet(box(a), box(b), 2)) out.push(`"${a.textContent}" touches "${b.textContent}" in the header`) })
  for (const el of document.querySelectorAll('.mt-head > :not(.mt-range, .mt-busy:not(.on)), .mt-foot > *')) {
    if (el.scrollWidth > el.clientWidth + 0.5) out.push(`"${el.textContent}" is cut short`)
  }
  return out
}

/** What is wrong with an open menu to tick things in: inside the window, under nothing, its items on one line each. */
function menuProblems(): string[] {
  const out: string[] = []
  const menu = document.querySelector('.mt-picks')
  if (!menu) return ['the menu is not open']
  const r = menu.getBoundingClientRect()
  if (r.left < 8 || r.top < 8 || r.right > innerWidth - 8 || r.bottom > innerHeight - 8) out.push(`the menu (${[r.left, r.top, r.right, r.bottom].map(Math.round).join(' ')}) leaves the window`)
  for (const [x, y] of [[r.left + 8, r.top + 8], [r.right - 8, r.top + 8], [r.left + 8, r.bottom - 8], [r.right - 8, r.bottom - 8]]) {
    if (!menu.contains(document.elementFromPoint(x, y))) out.push('the menu is cut or covered')
  }
  if (menu.scrollWidth > menu.clientWidth) out.push('the menu scrolls sideways')
  for (const item of menu.querySelectorAll('.menu-item')) if (item.getBoundingClientRect().height > 28.5) out.push(`"${item.textContent}" is taller than a line`)
  return out
}

/** The window at a size, what follows it (the charts) settled. */
async function resize(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height] as const)
  await settle(page)
}

/** What is wrong with how the Metrics page fills the window; runs in the page. `fits`: nothing but the lists' rows may scroll. */
function metricsFit(fits: boolean): string[] {
  const out: string[] = []
  const area = document.querySelector('.mt-scroll')!
  const last = Math.max(...[...area.querySelectorAll('.mt-panel, .mt-failed')].map((p) => p.getBoundingClientRect().bottom))
  const end = last - area.getBoundingClientRect().top + area.scrollTop + parseFloat(getComputedStyle(area).paddingBottom)
  if (area.scrollHeight > Math.max(area.clientHeight, end + 1)) out.push(`the page scrolls ${Math.round(area.scrollHeight - end)}px past its last panel`)
  if (fits && area.scrollHeight > area.clientHeight) out.push(`the page scrolls: ${area.scrollHeight}px in ${area.clientHeight}`)
  for (const sel of ['.mt-head', '.mt-foot']) {
    const r = document.querySelector(sel)?.getBoundingClientRect()
    if (r && (r.top < -0.5 || r.bottom > innerHeight + 0.5)) out.push(`${sel} leaves the window`)
  }
  for (const chart of document.querySelectorAll('.mt-half .mt-chart')) {
    const [r, svg] = [chart.getBoundingClientRect(), chart.querySelector('.mt-svg')!.getBoundingClientRect()]
    if (r.height < 90 || r.height > 270) out.push(`a chart is ${Math.round(r.height)}px tall, not 90 to 270`)
    if (Math.abs(svg.height - r.height) > 1 || Math.abs(svg.width - r.width) > 1) out.push(`a drawing of ${svg.width}×${svg.height} in a box of ${r.width}×${r.height}`)
  }
  return out
}

/** Where the two tables' headers stand, and what is wrong with them: each whole in its column, its word on its column's own edge. */
function metricsHeaders(): { at: string; problems: string[] } {
  const problems: string[] = []
  const at = [...document.querySelectorAll('.mt-table th')].map((th) => {
    const [cell, button, word] = [th, th.querySelector('button')!, th.querySelector('button span')!].map((e) => e.getBoundingClientRect())
    const css = getComputedStyle(th)
    const [left, right] = [cell.left + parseFloat(css.paddingLeft), cell.right - parseFloat(css.paddingRight)]
    if (button.left < left - 0.5 || button.right > right + 0.5) problems.push(`the header "${th.textContent}" does not fit its column (${Math.round(button.width)}px in ${Math.round(right - left)})`)
    if (th.classList.contains('r') ? Math.abs(word.right - right) > 0.5 : Math.abs(word.left - left) > 0.5) problems.push(`the header "${th.textContent}" is off its column's edge`)
    return `${cell.left} ${cell.width} ${word.left} ${word.top - cell.top} ${word.width}`
  })
  return { at: at.join(), problems }
}

const CHECKS: Check[] = [
  refreshMarks('on small cards', 'size=small', { tags: MARKED, parts: 1 }),
  refreshMarks('on medium cards', 'size=medium', { tags: MARKED, parts: 2 }),
  refreshMarks('on large cards', 'size=large', { tags: MARKED, parts: 2 }),
  // Done is folded in the table, so what was finished waits under its heading.
  refreshMarks('in the table', 'view=table', { tags: MARKED.slice(1), parts: 1 }),
  headerLine(''),
  // A tall script: Khmer's marks stand above and below the line, so its x-band is not its box's middle.
  headerLine(' with a Khmer hello', 'hello=km'),
  // A right-to-left hello, isolated so the name stays in place.
  headerLine(' with an Arabic hello', 'hello=ar'),
  // The smallest window: the header shrinks sideways, its centre line holds.
  headerLine(' at 820×520', 'frame=window', true),
  {
    // Seven days are wider than five: at the smallest window the bar still fits before the controls, nothing
    // overlapping, every day's name inside its day. The date may hide to make room, as the header does when tight.
    name: 'Header at 820×520 with the weekend shown: the seven-day week bar fits, overlapping nothing',
    view: 'expanded',
    params: 'frame=window&weekends=1&weekstart=sunday',
    run: async (page) => {
      await atMinimumWindow(page)
      return page.evaluate(() => {
        const box = (sel: string) => document.querySelector(sel)?.getBoundingClientRect() ?? null
        const week = box('.hd-row > .week')!
        const wc = box('.hd-row > .wc')!
        const row = box('.hd-row')!
        const problems: string[] = []
        const days = [...document.querySelectorAll('.hd-row > .week .day')]
        if (days.length !== 7) problems.push(`the week bar shows ${days.length} days, not 7`)
        if (week.right > wc.left + 0.5) problems.push(`the week bar ends at ${week.right}px, past the controls at ${wc.left}px`)
        if (week.left < row.left || wc.right > row.right + 0.5) {
          problems.push(`the header row overflows: the week bar from ${week.left}px, the controls to ${wc.right}px, the row ${row.left} to ${row.right}px`)
        }
        for (const sel of ['.hd-row .hdate', '.hd-row > .h1']) {
          const r = box(sel)
          if (r && r.width > 0 && getComputedStyle(document.querySelector(sel)!).visibility !== 'hidden' && r.right > week.left + 0.5) {
            problems.push(`${sel} ends at ${r.right}px, over the week bar at ${week.left}px`)
          }
        }
        for (const d of days) {
          const span = d.querySelector('span')!
          const [s, b] = [span.getBoundingClientRect(), d.getBoundingClientRect()]
          if (s.left + span.scrollWidth > b.right + 0.5) problems.push(`"${span.textContent}" runs past its day`)
        }
        return problems
      })
    },
  },
  // The pages over the whole window share one header: Settings, Flow and Standup each put the title 20px below
  // the top, the back arrow before it and Esc last, on one line, at the smallest window and a common one.
  ...([[820, 520], [1100, 720]] as const).map(([width, height]): Check => ({
    name: `Page headers at ${width}×${height}: Settings, Flow and Standup put the title 20px down, ← before it, Esc last, one line, in one heading style`,
    view: 'expanded',
    params: 'frame=window',
    run: async (page) => {
      await page.setViewportSize({ width, height })
      await settle(page)
      await page.click('[data-anchor=standup]')
      await page.waitForSelector('.su .su-t')
      const standup = await pageHeader(page, 'Standup', '.su-t')
      await page.keyboard.press('Escape')
      await page.waitForSelector('.su', { state: 'detached' })
      await page.click('[data-anchor=metrics]')
      await page.waitForSelector('.metrics h1')
      const metrics = await pageHeader(page, 'Flow', '.metrics h1')
      await page.keyboard.press('Escape')
      await page.waitForSelector('.metrics', { state: 'detached' })
      const url = new URL(page.url()); url.searchParams.set('view', 'settings')
      await page.goto(url.toString())
      await page.waitForSelector('.settings h1')
      const settings = await pageHeader(page, 'Settings', '.settings h1')
      const problems = [...standup.problems, ...metrics.problems, ...settings.problems]
      // One heading style: every title as Settings draws it, the dates as Metrics draws them.
      const title = (look: string) => look.split(';')[0]
      for (const [what, h] of [['Standup', standup], ['Flow', metrics]] as const) {
        if (title(h.look) !== title(settings.look)) problems.push(`${what}'s ${title(h.look)}, not Settings' ${title(settings.look)}`)
      }
      const dates = (look: string) => look.split('; ')[1] ?? 'none'
      if (dates(standup.look) !== dates(metrics.look)) problems.push(`Standup's ${dates(standup.look)}, not Flow's ${dates(metrics.look)}`)
      if (!/ 14px\//.test(dates(metrics.look))) problems.push(`Flow's ${dates(metrics.look)}: the dates are not 14px`)
      return problems
    },
  })),
  // Metrics over the whole window, at the smallest window, short ones, and ones it fits without scrolling (from 960 by 880), for a usual account and a busy one with
  // long names and lists: the six panels inside the page, none over another, the strip in one row from 960px (two rows
  // below), and from there the spans on the four columns. Every table row one line, 3 and 4 of them showing, whole; no
  // text run past its panel, no chart lettering touching; the cycle times as a grid and as a map in the same box; every
  // focus ring whole.
  ...([[820, 520], [960, 600], [1100, 720], [960, 880], [1180, 880], [1440, 900], [1280, 1000], [1280, 1400]] as const).flatMap(([width, height]) => (['usual', 'busy'] as const).map((account): Check => ({
    name: `Flow at ${width}×${height}, ${account} account: six panels inside, ${width < 960 ? 'the strip in two rows' : 'the strip in one row, spans on the four columns'}, rows on one line and whole, lettering apart, Grid and Map in one box with one scale, headers still when sorting, focus rings whole, ${height >= 880 ? 'nothing scrolls but the lists' : 'scrolls to its last panel and no further'}`,
    view: 'expanded',
    params: `frame=window&view=metrics&weekends=1${account === 'busy' ? '&history=busy' : ''}`,
    run: async (page) => {
      await resize(page, width, height)
      const fits = height >= 880
      const problems = await page.evaluate(metricsProblems, width >= 960)
      problems.push(...await page.evaluate(metricsFit, fits))
      const panelRects = () => page.evaluate(() => {
        const top = document.querySelector('.mt-grid')!.getBoundingClientRect().top
        return [...document.querySelectorAll('.mt-panel, .mt-panel h3, .mt-panel .st-seg, .mt-shades, .mt-shades i')].map((p) => {
          const r = p.getBoundingClientRect()
          return `${[r.left, r.top - top, r.width, r.height].map((n) => Math.round(n * 2) / 2).join(' ')} ${p.tagName === 'I' ? getComputedStyle(p).backgroundColor : ''}`
        })
      })
      const grid = await panelRects()
      if (await page.locator('.mt-heat').count() !== 40) problems.push('the grid does not have 5 × 8 cells')
      await page.click('.mt-panel .st-seg .seg:nth-child(2)')
      await page.waitForSelector('.mt-band')
      await settle(page)
      problems.push(...(await page.evaluate(metricsProblems, width >= 960)).map((p) => `on the map: ${p}`), ...(await page.evaluate(metricsFit, fits)).map((p) => `on the map: ${p}`))
      if ((await panelRects()).join() !== grid.join()) problems.push('switching to the map moves or resizes a panel, a title or the switch, or changes the scale')
      // A window made taller, then shorter again, leaves everything as it was: a chart's height never feeds itself.
      const map = await panelRects()
      await resize(page, width, height + 300)
      await resize(page, width, height)
      if ((await panelRects()).join() !== map.join()) problems.push('a window made taller and shorter again does not come back to the same layout')
      // Sorting either table by any column, either way, then not at all, moves no header.
      const headers = await page.evaluate(metricsHeaders)
      problems.push(...headers.problems)
      for (const button of await page.locator('.mt-table th button').all()) {
        for (let click = 0; click < 3; click += 1) {
          await button.click()
          const now = await page.evaluate(metricsHeaders)
          problems.push(...now.problems)
          if (now.at !== headers.at) problems.push(`sorting by "${await button.textContent()}" moves the headers`)
        }
      }
      if ((await panelRects()).join() !== map.join()) problems.push('sorting moves the page')
      // A focus ring reaches 4px out: it must stay inside what clips it. A list's rows stay whole once scrolled to the end.
      const lists = account === 'busy' ? ['.mt-wide .mt-rows-in', '.mt-half .mt-rows-in'] : []
      for (const [sel, ringed, clip] of [
        ['.st-back', '.st-back', '.metrics'], ['.st-seg input:checked', '.st-seg .seg:has(:focus-visible)', '.mt-scroll'],
        ...['.mt-open th:first-child', '.mt-open th:last-child', '.mt-reviews th:first-child', '.mt-reviews th:last-child'].map((th) => [`${th} button`, `${th} button`, th]),
        ['.mt-panel .mt-pick', '.mt-panel .mt-pick', '.mt-scroll'], ['.mt-head .mt-pick', '.mt-head .mt-pick', '.metrics'],
        ...lists.map((l) => [l, l, '.mt-scroll']),
      ]) {
        await page.focus(sel)
        // Focus may scroll the page to it, and a key pressed before that is drawn is lost.
        await drawn(page)
        // The keyboard, so that the ring shows; it also proves the list scrolls with it.
        await page.keyboard.press(lists.includes(sel) ? 'End' : 'Shift')
        if (lists.includes(sel)) {
          // A slow machine can lose a key, so it is pressed again, as a person would; a list that cannot scroll fails still.
          const atEnd = () => page.waitForFunction((l) => { const el = document.querySelector(l)!; return el.scrollTop + el.clientHeight >= el.scrollHeight - 1 }, sel, { timeout: 2500 })
            .then(() => true, () => false)
          let there = await atEnd()
          for (let again = 0; !there && again < 3; again += 1) {
            await page.keyboard.press('End')
            there = await atEnd()
          }
          if (!there) problems.push(`${sel} does not scroll to its end with the keyboard`)
        }
        const cut = await page.evaluate(([ringed, clip]) => {
          const el = document.querySelector(ringed)
          if (!el || getComputedStyle(el).boxShadow === 'none') return 'does not show'
          const r = el.getBoundingClientRect()
          const c = document.querySelector(clip)!.getBoundingClientRect()
          return r.left - 4 < c.left || r.right + 4 > c.right || r.top - 4 < c.top || r.bottom + 4 > c.bottom ? `is cut by ${clip}` : null
        }, [ringed, clip])
        if (cut) problems.push(`the focus ring of ${sel} ${cut}`)
      }
      if (lists.length > 0) problems.push(...(await page.evaluate(metricsProblems, width >= 960)).map((p) => `scrolled to the end: ${p}`))
      // The numbers open their pull requests. By keyboard each comes into view, its ring whole: in the first and last row
      // that show, and in the first one hidden, below and then above.
      const opened: string[] = []
      page.on('console', (m) => { if (m.text().startsWith('open ')) opened.push(m.text().slice(5)) })
      for (const table of ['.mt-open', '.mt-reviews']) {
        const links = page.locator(`${table} .rd-link`)
        const count = await links.count()
        const shown = await page.evaluate((t) => {
          const list = document.querySelector(t)!.closest('.mt-rows-in')
          if (list) list.scrollTop = 0
          const end = list?.getBoundingClientRect().bottom ?? Infinity
          return [...document.querySelectorAll(`${t} tbody tr`)].filter((r) => r.getBoundingClientRect().bottom <= end + 1.5).length
        }, table)
        for (const n of [0, shown - 1, Math.min(shown, count - 1), count - 1, 0]) {
          await links.nth(n).focus()
          await page.keyboard.press('Shift')
          const cut = await page.evaluate(([t, n]) => {
            const el = document.querySelectorAll(`${t} .rd-link`)[n as number]
            const r = el.getBoundingClientRect()
            const edges = [el.closest('td')!, el.closest('.mt-rows-in'), document.querySelector('.mt-scroll')!].filter((e) => e !== null).map((e) => e.getBoundingClientRect())
            const head = el.closest('table')!.querySelector('th')!.getBoundingClientRect().bottom
            if (getComputedStyle(el).boxShadow === 'none') return 'does not show'
            if (r.top - 4 < head - 0.5) return 'is under the head'
            return edges.some((c) => r.left - 4 < c.left || r.right + 4 > c.right || r.top - 4 < c.top - 0.5 || r.bottom + 4 > c.bottom + 0.5) ? 'is cut' : null
          }, [table, n] as const)
          if (cut) problems.push(`the focus ring of number ${n + 1} of ${count} in ${table} ${cut}`)
        }
        await page.keyboard.press('Enter')
      }
      if (opened.length !== 2 || !opened.every((u) => /\/pull\/\d+$/.test(u))) problems.push(`Enter on a number opened ${opened.join() || 'nothing'}`)
      return problems
    },
  }))),
  // Whose review requests show: three teams and a few by name, then 25 teams and 500 requests, cut short.
  ...([[820, 520], [960, 600], [960, 880], [1180, 880]] as const).flatMap(([width, height]) => (['busy', 'teams'] as const).map((history): Check => ({
    name: `Flow at ${width}×${height}, history ${history}: the review requests' menu is whole in the window, and choosing moves nothing`,
    view: 'expanded',
    params: `frame=window&view=metrics&history=${history}`,
    run: async (page) => {
      await resize(page, width, height)
      const problems = await page.evaluate(metricsProblems, width >= 960)
      await page.click('.mt-panel .mt-pick')
      const rects = () => page.evaluate(() => {
        const top = document.querySelector('.mt-grid')!.getBoundingClientRect().top
        return [...document.querySelectorAll('.mt-panel, .mt-panel h3, .mt-reviews th, .mt-picks .menu-item')].map((e) => {
          const r = e.getBoundingClientRect()
          return [r.left, r.top - top, r.width, r.height].map(Math.round).join(' ')
        }).join()
      })
      await settle(page)
      problems.push(...await page.evaluate(menuProblems))
      const before = await rects()
      // Following its button as the page scrolls or the window changes, it does not open anew.
      await page.evaluate(() => {
        document.addEventListener('animationstart', (e) => { if (e.animationName === 'pop-in') document.documentElement.dataset.opened = 'again' })
        document.querySelector('.mt-scroll')!.scrollTop -= 10
      })
      await resize(page, width, height + 40)
      await resize(page, width, height)
      await page.evaluate(() => { document.querySelector('.mt-scroll')!.scrollTop += 10 })
      await settle(page)
      if (await page.evaluate(() => document.documentElement.dataset.opened)) problems.push('the menu opens again as the page scrolls')
      problems.push(...await page.evaluate(menuProblems))
      // Each on its own first, so the button carries every name; then several.
      const items = page.locator('.mt-picks .menu-item')
      const count = Math.min(6, await items.count())
      for (const several of [false, true]) {
        for (let i = 1; i < count; i += 1) {
          await items.nth(i).click()
          problems.push(...await page.evaluate(menuProblems), ...(await page.evaluate(metricsProblems, width >= 960)).map((p) => `with choice ${i}: ${p}`))
          if (await page.locator('.mt-picks .menu-item [class=grow]').count() > 6) await page.evaluate(() => { document.querySelector('.mt-picks')!.scrollTop = 0 })
          if (await rects() !== before) problems.push(`choice ${i} moves something`)
          if (!several) await items.nth(i).click()
        }
      }
      await page.keyboard.press('Escape')
      if (await page.locator('.mt-picks').count() > 0) problems.push('Esc leaves the menu open')
      if (await page.locator('.metrics').count() === 0) problems.push('Esc in the menu leaves the page')
      return problems
    },
  }))),
  // Which repositories count, in the header: all, an owner, a long name, several, and one with nothing now.
  ...([[820, 520], [1280, 1000]] as const).flatMap(([width, height]) => (['', 'acme/*', 'acme/build-pipeline-shared-templates-and-tools', 'acme/*,jo-park/recipes', 'old-club/*'] as const).map((scope): Check => ({
    name: `Flow at ${width}×${height}, repositories "${scope}": the header on one line, its menu whole in the window, ticking moves nothing in it`,
    view: 'expanded',
    params: `frame=window&view=metrics&history=busy&scope=${encodeURIComponent(scope)}`,
    run: async (page) => {
      await resize(page, width, height)
      const nothing = scope === 'old-club/*' || scope.includes('tools')
      const problems = (await page.evaluate(metricsProblems, width >= 960))
        // A scope with nothing in it has no repository to show.
        .filter((p) => !(nothing && p.startsWith('"acme/api" is missing')))
      problems.push(...await page.evaluate(metricsFit, height >= 880))
      const line = () => page.evaluate(() => [...document.querySelectorAll('.mt-head > :not(.mt-range, .mt-busy:not(.on)), .mt-head .mt-pick')].map((e) => {
        const r = e.getBoundingClientRect()
        const out = r.left < 0 || r.right > innerWidth - 27.5 || r.height > 32.5
        return { at: e.matches('.filter, .mt-pick') ? `${r.right} ${r.top}` : `${r.left} ${r.top}`, bad: out ? `"${e.textContent}" does not fit the header` : '' }
      }))
      const before = await line()
      problems.push(...before.map((e) => e.bad).filter(Boolean))
      await page.click('.mt-head .mt-pick')
      await settle(page)
      problems.push(...await page.evaluate(menuProblems))
      const tall = () => page.evaluate(() => [...document.querySelectorAll('.mt-panel')].map((p) => Math.round(p.getBoundingClientRect().height)).join())
      const panels = await tall()
      const items = page.locator('.mt-picks .menu-item')
      for (let i = 1; i < Math.min(5, await items.count()); i += 1) {
        await items.nth(i).click()
        const now = await line()
        problems.push(...now.map((e) => e.bad).filter(Boolean), ...await page.evaluate(menuProblems))
        if (now.map((e) => e.at).join() !== before.map((e) => e.at).join()) problems.push(`ticking ${i} moves the header`)
        if (width >= 960 && await tall() !== panels) problems.push(`ticking ${i} changes a panel's height: ${panels}, then ${await tall()}`)
      }
      return problems
    },
  }))),
  // Every line the footer can add at once: lists cut short, offline, a history that could not be read again.
  ...([[820, 520], [960, 880], [1180, 880], [1280, 1000]] as const).map(([width, height]): Check => ({
    name: `Flow at ${width}×${height}, the footer with every note: ${height >= 1000 ? 'nothing scrolls but the lists' : 'scrolls to its last panel and no further'}, the footer whole`,
    view: 'expanded',
    params: 'frame=window&view=metrics&history=stale&notice=offline',
    run: async (page) => {
      await resize(page, width, height)
      const problems = [...await page.evaluate(metricsProblems, width >= 960), ...await page.evaluate(metricsFit, height >= 1000)]
      const notes = await page.locator('.mt-foot > *').count()
      if (notes < 3) problems.push(`the footer has ${notes} notes, not all of them`)
      problems.push(...await page.evaluate(() => {
        const area = document.querySelector('.mt-scroll')!
        area.scrollTop = area.scrollHeight
        const last = Math.max(...[...document.querySelectorAll('.mt-panel')].map((p) => p.getBoundingClientRect().bottom))
        const [end, foot] = [area.getBoundingClientRect().bottom, document.querySelector('.mt-foot')!.getBoundingClientRect()]
        return [...(last > end + 0.5 ? ['the last panel cannot be reached'] : []), ...(end > foot.top + 0.5 ? ['the footer covers the page'] : [])]
      }))
      return problems
    },
  })),
  // What the repositories chosen leave out changes no panel's height, whatever the page had to show without them.
  ...([[820, 520], [960, 600], [960, 880], [1100, 720], [1280, 1200], [1180, 880], [1280, 1000]] as const).flatMap(([width, height]) => ['', 'empty', 'nopulls', 'busy'].map((history): Check => ({
    name: `Flow at ${width}×${height}, history ${history || 'usual'}: every panel as tall with some repositories chosen as with all`,
    view: 'expanded',
    params: `frame=window&view=metrics&history=${history}`,
    run: async (page) => {
      await resize(page, width, height)
      const tall = () => page.evaluate(() => [...document.querySelectorAll('.mt-panel')].map((p) => Math.round(p.getBoundingClientRect().height * 2) / 2).join())
      const [all, url] = [await tall(), page.url()]
      const fits = height >= 880
      const problems = await page.evaluate(metricsFit, fits)
      for (const scope of ['acme/*', 'acme/api', 'old-club/*']) {
        await page.goto(`${url}&scope=${encodeURIComponent(scope)}`)
        await page.waitForSelector('.mt-foot')
        await settle(page)
        const now = await tall()
        if (now !== all) problems.push(`with "${scope}" the panels are ${now}, not ${all}`)
        problems.push(...(await page.evaluate(metricsFit, fits)).map((p) => `with "${scope}": ${p}`))
      }
      return problems
    },
  }))),
  // Read again behind the page: the ring, the numbers that change and their marks take no place of their own, and fit.
  ...([[820, 520], [960, 880], [1180, 880]] as const).map(([width, height]): Check => ({
    name: `Flow at ${width}×${height}, read again: nothing moves while it is read, as it lands, or if it fails`,
    view: 'expanded',
    params: 'frame=window&view=metrics',
    run: async (page) => {
      await resize(page, width, height)
      const places = () => page.evaluate(() => Object.fromEntries(
        [...document.querySelectorAll('.mt-head > :not(.mt-failed, .mt-range), .mt-panel, .mt-cell, .mt-grid h2, .mt-n, .mt-ctx, .mt-chart, .mt-count, .mt-aside, .mt-def, .mt-grid .mt-pick, .mt-table tr')]
          .map((el, i) => { const r = el.getBoundingClientRect(); return [`${i} ${el.tagName} in ${el.closest('.mt-cell, .mt-panel, .mt-head')?.querySelector('h1, h2')?.textContent}`, [r.left, r.top, r.height].map((n) => Math.round(n * 2) / 2).join(' ')] })))
      const at = await places()
      const problems: string[] = []
      for (const [step, shown] of [['reading', '.mt-busy.on'], ['landed', '.mt-was'], ['failed', '.mt-head .mt-failed']] as const) {
        await harness(`reread('${step}')`)(page)
        // There, if not seen yet: it fades in, and the animations stand still until they are settled.
        await page.waitForSelector(shown, { state: 'attached' })
        await settle(page)
        const now = await places()
        for (const [what, place] of Object.entries(at)) if (now[what] !== place) problems.push(`${step}: ${what} at ${now[what]}, not ${place}`)
        problems.push(...(await page.evaluate(metricsProblems, width >= 960)).map((p) => `${step}: ${p}`))
      }
      return problems
    },
  })),
  // The page with nothing on it, still loading, or failed fits the window too.
  ...(['loading', 'failed', 'empty'] as const).map((history): Check => ({
    name: `Flow at 1180×880, history ${history}: fits the window, nothing scrolls`,
    view: 'expanded',
    params: `frame=window&view=metrics&history=${history}`,
    run: async (page) => {
      await resize(page, 1180, 880)
      return page.evaluate(metricsFit, true)
    },
  })),
  // When the history fails to load: the back button and Try again keep 4px of room for the focus ring inside what
  // clips them (the window and the scroll area).
  {
    name: 'Flow, history failed: the back button and Try again leave 4px for the focus ring',
    view: 'expanded',
    params: 'frame=window&view=metrics&history=failed',
    run: async (page) => {
      await atMinimumWindow(page)
      await page.waitForSelector('.mt-retry')
      const problems: string[] = []
      for (const [sel, clip] of [['.st-back', '.metrics'], ['.mt-retry', '.mt-scroll']] as const) {
        await page.focus(sel)
        const short = await page.evaluate(([sel, clip]) => {
          const r = document.querySelector(sel)!.getBoundingClientRect()
          const c = document.querySelector(clip)!.getBoundingClientRect()
          const RING = 4
          return r.left - RING < c.left - 0.5 || r.right + RING > c.right + 0.5 || r.top - RING < c.top - 0.5 || r.bottom + RING > c.bottom + 0.5
        }, [sel, clip])
        if (short) problems.push(`${sel} has less than 4px of room for its focus ring inside ${clip}`)
      }
      return problems
    },
  },
  // Flow with nothing to show, in the smallest window and a large one: its card whole, in the middle, and the page
  // behind it never makes the window scroll.
  ...(['rate', 'failed', 'loading'] as const).flatMap((why) => ([[820, 520], [1240, 900]] as const).map(([width, height]): Check => ({
    name: `Flow at ${width}×${height}, ${why === 'rate' ? 'GitHub limiting' : why === 'failed' ? 'history failed' : why}: the card whole and centred, nothing scrolls`,
    view: 'expanded',
    params: `frame=window&view=metrics&history=${why === 'loading' ? 'loading' : 'failed'}${why === 'rate' ? '&notice=rate' : ''}`,
    run: async (page) => {
      await page.setViewportSize({ width, height })
      await page.waitForSelector('.fw-card')
      await settle(page)
      return page.evaluate((why) => {
        const problems: string[] = []
        const host = document.querySelector('.mt-scroll')!
        const card = document.querySelector('.fw-card')!
        const [h, c] = [host.getBoundingClientRect(), card.getBoundingClientRect()]
        if (c.top < h.top + 3.5 || c.bottom > h.bottom - 3.5 || c.left < h.left || c.right > h.right) problems.push('the card is cut off')
        if (Math.abs((c.left + c.right) / 2 - (h.left + h.right) / 2) > 1) problems.push('the card is not centred')
        if (host.scrollHeight > host.clientHeight + 1 || host.scrollWidth > host.clientWidth + 1) problems.push('the page scrolls')
        if (card.scrollWidth > card.clientWidth + 1) problems.push('the card is wider than its box')
        if ((why === 'failed') !== (document.querySelector('.fw-ring') === null)) problems.push('a ring for the limit and for loading, none for a failure')
        return problems
      }, why)
    },
  }))),
  // The footer at the smallest window, with each long thing Sync can say beside it: every control whole, inside the
  // line, none over another; the note whole, never cut short.
  ...(['offline', 'rate', 'failed'] as const).map((notice): Check => ({
    name: `Footer at 820×520, ${notice}: every control and the note whole, nothing overlapping`,
    view: 'expanded',
    params: `frame=window&notice=${notice}`,
    run: async (page) => {
      await atMinimumWindow(page)
      return page.evaluate(() => {
        const footer = document.querySelector('.app-ft')!
        const line = footer.getBoundingClientRect()
        const parts = [...footer.querySelectorAll(':scope > :not(.rf-line):not(.vh)')]
          .map((el) => ({ el, r: el.getBoundingClientRect(), name: (el.getAttribute('data-anchor') ?? el.className) || el.tagName }))
          .filter((p) => p.r.width > 0)
        const problems: string[] = []
        for (const p of parts) {
          if (p.r.left < line.left - 0.5 || p.r.right > line.right + 0.5) problems.push(`${p.name} leaves the footer`)
          if (p.r.top < line.top - 0.5 || p.r.bottom > line.bottom + 0.5) problems.push(`${p.name} is taller than the footer`)
          if (p.el.scrollWidth > p.el.clientWidth + 0.5) problems.push(`${p.name} is cut short: "${p.el.textContent}"`)
        }
        for (let i = 1; i < parts.length; i += 1) {
          if (parts[i].r.left < parts[i - 1].r.right - 0.5) problems.push(`${parts[i].name} overlaps ${parts[i - 1].name}`)
        }
        const sync = footer.querySelector('[data-anchor=refresh]')!
        const said = sync.textContent + (footer.querySelector('.ft-note')?.textContent ?? '')
        if (!/Offline|Rate limited|Only your work/.test(said)) problems.push(`the footer does not say the notice: "${said}"`)
        return problems
      })
    },
  })),
  // A new version: the version label becomes the Update pill, whole inside the footer with room for its focus ring, on
  // the footer's centre line, beside the longest thing Sync can say; its panel opens inside the window in each state.
  ...(['available', 'downloading', 'failed'] as const).map((state): Check => ({
    name: `Update at 820×520, ${state}: the pill whole on the footer's line, its ring unclipped, the panel inside the window`,
    view: 'expanded',
    params: `frame=window&notice=rate&update=${state}`,
    run: async (page) => {
      await atMinimumWindow(page)
      const problems = await page.evaluate(() => {
        const footer = document.querySelector('.app-ft')!.getBoundingClientRect()
        const pill = document.querySelector('.ft-up')
        if (!pill) return ['no Update pill in the footer']
        const r = pill.getBoundingClientRect()
        const out: string[] = []
        const RING = 4
        if (r.top - RING < footer.top - 0.5 || r.bottom + RING > footer.bottom + 0.5) out.push('the pill\'s focus ring would be cut by the footer')
        if (r.right + RING > innerWidth + 0.5) out.push('the pill\'s focus ring would leave the window')
        if (Math.abs((r.top + r.bottom) / 2 - (footer.top + footer.bottom) / 2) > 1) out.push('the pill is off the footer\'s centre line')
        if (pill.scrollWidth > pill.clientWidth + 0.5) out.push(`the pill is cut short: "${pill.textContent}"`)
        const sync = document.querySelector('[data-anchor=refresh]')!.getBoundingClientRect()
        const parts = [...document.querySelectorAll('.app-ft > :not(.rf-line):not(.vh)')].map((el) => el.getBoundingClientRect()).filter((b) => b.width > 0)
        for (let i = 1; i < parts.length; i += 1) if (parts[i].left < parts[i - 1].right - 0.5) out.push('two footer controls overlap')
        if (sync.right > r.left) out.push('Sync runs into the pill')
        return out
      })
      // Every line in the panel wraps inside it: nothing runs past its edge.
      await page.click('.ft-up')
      await page.waitForSelector('.menu-update')
      await settle(page)
      problems.push(...await page.evaluate(() => {
        const panel = document.querySelector('.menu:has(.menu-update)')!.getBoundingClientRect()
        return [...document.querySelectorAll('.menu-update p, .menu-update li, .menu-update button, .menu-update h2, .menu-update h3')]
          .filter((el) => el.getBoundingClientRect().right > panel.right + 0.5 || el.scrollWidth > el.clientWidth + 0.5)
          .map((el) => `"${el.textContent}" runs past the update panel`)
      }))
      // Scrolled, a group's name stays over the notes passing under it: nothing of them is drawn on top.
      problems.push(...await page.evaluate(() => {
        const list = document.querySelector('.up-notes')
        if (!list) return []
        const out: string[] = []
        if (list.scrollHeight <= list.clientHeight) out.push('the preview has too few notes to scroll')
        for (let y = 0; y <= list.scrollHeight - list.clientHeight; y += 7) {
          list.scrollTop = y
          const box = list.getBoundingClientRect()
          for (const x of [box.left + 14, box.left + 60]) {
            const top = document.elementFromPoint(x, box.top + 20)
            if (top?.closest('li')) { out.push(`at ${y}px a note shows through its group's name`); return out }
          }
        }
        list.scrollTop = 0
        return out
      }))
      await page.keyboard.press('Escape')
      await page.waitForSelector('.menu-update', { state: 'detached' })
      problems.push(...await opensInside(page, `the update panel (${state})`, (p) => p.click('.ft-up'), '.menu:has(.menu-update)', 360))
      return problems
    },
  })),
  {
    name: 'Settings › App: the section shows, its switches, result and Check now whole',
    view: 'expanded',
    params: 'frame=window&update=latest',
    run: async (page) => {
      const url = new URL(page.url()); url.searchParams.set('view', 'settings')
      await page.goto(url.toString())
      await page.waitForSelector('.settings h1')
      return page.evaluate(() => {
      const sec = document.querySelector('[aria-labelledby=st-app]')
      if (!sec) return ['no App section in Settings']
      const problems: string[] = []
      for (const el of sec.querySelectorAll('.st-row, .st-hint, button, .st-l')) {
        if (el.scrollWidth > el.clientWidth + 0.5) problems.push(`"${el.textContent}" is cut short`)
      }
      if (!/latest version/.test(sec.textContent ?? '')) problems.push('the last check\'s result is not shown')
      return problems
      })
    },
  },
  {
    // The table's Columns icon sits in the command bar, after the Board | Table switch, near the right edge: its
    // menu must open leftward, not off the edge. Nothing takes a row under the bar: the header ends with it.
    name: 'Menus at 820×520: Columns in the command bar, Standup over the whole frame, the suggestions',
    view: 'expanded',
    params: 'frame=window&view=table',
    run: async (page) => {
      await atMinimumWindow(page)
      const columns = page.locator('.cmd').getByRole('button', { name: 'Columns' })
      const [icon, seg] = await Promise.all([columns.boundingBox(), page.locator('.cmd-seg').boundingBox()])
      if (!icon || !seg || icon.x < seg.x + seg.width) return ['the Columns icon is not in the command bar after the Board | Table switch']
      if (await page.$eval('.hd .cmd-wrap', (el) => el.nextElementSibling !== null)) return ['something follows the command bar in the header']
      return [
        ...await opensInside(page, 'the Columns menu', () => columns.click(), '.cols-menu', 232),
        ...await coversFrame(page, 'Standup', (p) => p.click('[data-anchor=standup]'), '.su'),
        ...await opensInside(page, 'the command bar suggestions', (p) => p.click('.cmd input'), '.cmd-pop'),
      ]
    },
  },
  {
    // Many GitHub filter chips in the smallest window: the bar keeps one line and the input its room, the chips clip
    // inside their own row, and nothing under the bar moves for them. One chip can't apply (milestone:v2).
    name: 'Filters at 820×520: six GitHub filter chips keep the command bar one line, the input usable',
    view: 'expanded',
    params: `frame=window&filters=&q=${encodeURIComponent('label:bug -status:Done sprint:@current milestone:v2 priority:High,Urgent repo:acme/app')}`,
    run: async (page) => {
      await atMinimumWindow(page)
      return page.evaluate(() => {
        const problems: string[] = []
        const chips = [...document.querySelectorAll('.cmd .tok.q')]
        if (chips.length !== 6) problems.push(`${chips.length} filter chips, not 6`)
        if (document.querySelectorAll('.cmd .tok.q-off').length !== 1) problems.push('milestone:v2 is not the one chip shown as not applied')
        const bar = document.querySelector('.cmd')!.getBoundingClientRect()
        const input = document.querySelector('.cmd-in')!.getBoundingClientRect()
        const toks = document.querySelector('.cmd .toks')!.getBoundingClientRect()
        if (bar.height > 48) problems.push(`the command bar is ${bar.height.toFixed(0)}px tall: it wrapped`)
        if (input.width < 120) problems.push(`the input is ${input.width.toFixed(0)}px wide`)
        if (toks.right > input.left + 0.5) problems.push('the chips run under the input')
        return problems
      })
    },
  },
  {
    // A sub-issue opens in place: its details unfold right under it, inside the card's width, and nothing above moves.
    name: "A sub-issue's details unfold under it, moving only what is below",
    view: 'expanded',
    params: 'size=large&filters=',
    run: async (page) => {
      const at = () => page.evaluate(() => {
        const kid = document.querySelectorAll('.kid')[1]
        const box = (el: Element) => { const r = el.getBoundingClientRect(); return [r.left, r.right, r.top].map(Math.round) }
        return { kids: [...document.querySelectorAll('.kid')].slice(0, 3).map(box), list: document.querySelector('.kids')!.getBoundingClientRect().right,
          details: kid.nextElementSibling!.getBoundingClientRect(), row: kid.getBoundingClientRect().bottom, open: kid.getAttribute('aria-expanded'),
          number: kid.querySelector('.nm')!.getBoundingClientRect().left, text: kid.nextElementSibling!.querySelector('.cdx')?.getBoundingClientRect().left,
          // How far its band stops short of the card's two edges, as far as the folds around it let it show.
          short: (() => {
            const c = kid.closest('.cd')!.getBoundingClientRect(), b = kid.parentElement!.getBoundingClientRect()
            let [l, r] = [b.left, b.right]
            for (let e = kid.parentElement!.parentElement!; !e.classList.contains('cd'); e = e.parentElement!) {
              if (getComputedStyle(e).overflowX === 'visible') continue
              const o = e.getBoundingClientRect(); l = Math.max(l, o.left); r = Math.min(r, o.right)
            }
            return Math.max(Math.abs(l - c.left), Math.abs(r - c.right))
          })(),
          fill: getComputedStyle(kid.parentElement!).backgroundColor, card: getComputedStyle(kid.closest('.cd')!).backgroundColor }
      })
      // A title of two lines, once it is open.
      await page.evaluate(() => { document.querySelectorAll('.kid .kt')[1].textContent = 'Page layouts: every screen of the portal, from the shared grid' })
      const before = await at()
      const gap = before.kids[2][2] - before.kids[1][2]
      await page.locator('.kid .kt').nth(1).click()
      await page.waitForSelector('.kid-d.open .cdx')
      await settle(page)
      const after = await at()
      const problems: string[] = []
      if (gap > 30) problems.push(`closed sub-issues are ${gap}px apart`)
      if (after.open !== 'true') problems.push('a click on its title does not open it')
      const dy = after.kids[0][2] - before.kids[0][2]
      if (after.kids[1][2] - before.kids[1][2] !== dy) problems.push('the open sub-issue moves against the one above it')
      if (after.kids.some((k, i) => k[0] !== before.kids[i][0] || k[1] !== before.kids[i][1])) problems.push('the list changes width')
      if (after.details.height < 40 || Math.abs(after.details.top - after.row) > 1) problems.push('its details are not right under it')
      const lines = await page.evaluate(() => {
        const kid = document.querySelectorAll('.kid')[1]
        const range = document.createRange(); range.selectNodeContents(kid.querySelector('.kt')!)
        const middle = (r: DOMRect) => r.top + r.height / 2
        const rows = [...range.getClientRects()].map(middle)
        return { count: rows.length, off: ['.km svg', '.nm'].map((s) => Math.abs(middle(kid.querySelector(s)!.getBoundingClientRect()) - rows[0])) }
      })
      if (lines.count !== 2) problems.push(`its title takes ${lines.count} lines, not the 2 this check needs`)
      if (lines.off.some((d) => d > 1.5)) problems.push(`its mark and number are ${lines.off.map((d) => d.toFixed(1)).join(' and ')}px off its title's first line`)
      if (after.text === undefined || Math.abs(after.text - after.number) > 1) problems.push('its details do not line up with its number')
      if (after.fill === after.card || after.fill === 'rgba(0, 0, 0, 0)') problems.push('its band is the colour of the card')
      if (after.short > 1.5) problems.push(`its band stops ${after.short.toFixed(1)}px short of the card's edge`)
      if (after.details.right > after.list + 1) problems.push('its details are wider than the list')
      await page.keyboard.press('Escape')
      await settle(page)
      const folded = await at()
      if (folded.open !== 'false' || folded.kids[2][2] - folded.kids[0][2] !== before.kids[2][2] - before.kids[0][2]) problems.push('Esc does not put the list back')
      return problems
    },
  },
  {
    // Ask for review sits beside my pull request in an open card: whole in the smallest window, in one row's width, and
    // saying "Message copied" (or that it could not) moves nothing around it.
    name: 'Ask for review at 820×520: whole beside the pull request, and answering moves nothing',
    view: 'expanded',
    params: 'frame=window',
    run: async (page) => {
      await atMinimumWindow(page)
      const card = page.locator('.board article[data-peek="I_412"]')
      await card.locator('[data-card]').click()
      await settle(page)
      const read = () => card.evaluate((c) => {
        const box = c.getBoundingClientRect()
        return [...c.querySelectorAll('.cdx-prs .cdx-row > :not(.vh)')].map((e) => {
          const r = e.getBoundingClientRect()
          return { text: e.textContent ?? '', at: [r.left, r.top, r.right, r.bottom].map((v) => Math.round(v * 10) / 10), out: r.right > box.right - 8 || r.left < box.left }
        })
      })
      const before = await read()
      const problems = before.filter((e) => e.out).map((e) => `"${e.text}" runs out of the card`)
      if (!before.some((e) => e.text === 'Ask for review')) return ['no Ask for review beside #431']
      await card.getByRole('button', { name: 'Ask for review of #431' }).click()
      await page.waitForSelector('.ask:is(.copied, .failed)')
      const after = await read()
      after.forEach((e, i) => { if (e.at.join() !== before[i].at.join()) problems.push(`"${before[i].text}" moved when the button answered`) })
      return problems
    },
  },
  {
    // An open pull request's facts in the smallest window: each whole in its place, clear of its neighbour, and asking for a
    // review from among them moves nothing.
    name: "A pull request's facts at 820×520: each whole in its own place, and answering moves nothing",
    view: 'expanded',
    params: 'frame=window',
    run: async (page) => {
      await atMinimumWindow(page)
      const card = page.locator('.board article[data-peek]', { hasText: '#427' })
      await card.locator('[data-card]').click()
      await settle(page)
      const read = () => card.evaluate((c) => [...c.querySelectorAll('.facts > div')].map((d) => {
        const dd = d.querySelector('dd')!, r = d.getBoundingClientRect(), box = c.getBoundingClientRect()
        // The value's own ink, which a grid cell would let run over its neighbour.
        const range = document.createRange()
        range.selectNodeContents(dd)
        const ask = dd.querySelector('.ask')?.getBoundingClientRect().right ?? range.getBoundingClientRect().right
        // Within the card, which its column may still be scrolling into view.
        return { text: d.textContent ?? '', at: [r.left - box.left, r.top - box.top, r.right - box.left, r.bottom - box.top].map((v) => Math.round(v * 10) / 10), over: ask > r.right + 1, cut: dd.scrollHeight > dd.clientHeight + 1 }
      }))
      const before = await read()
      if (before.length < 5) return [`only ${before.length} facts`]
      const covered = await page.evaluate(() => [...document.querySelectorAll('.board .ft')].filter((f) => {
        const last = [...f.querySelectorAll('.ft-l .st, .ft-l .spill')].at(-1)?.getBoundingClientRect(), end = f.querySelector('.ft-r')!.getBoundingClientRect()
        return last && end.width > 0 && last.right > end.left && last.bottom > end.top && last.top < end.bottom
      }).map((f) => `"${f.querySelector('.ft-l')!.textContent}" runs under the people beside it`))
      const problems = covered.concat(before.filter((e) => e.over || e.cut).map((e) => `"${e.text}" does not fit its place`))
      await card.getByRole('button', { name: 'Ask for review of #427' }).click()
      await page.waitForSelector('.ask:is(.copied, .failed)')
      const after = await read()
      after.forEach((e, i) => { if (e.at.join() !== before[i].at.join()) problems.push(`"${before[i].text}" moved when the button answered`) })
      // However long a value is, the two columns stay apart, and the first keeps its room.
      const squeezed = await card.evaluate((c) => {
        const cells = [...c.querySelectorAll<HTMLElement>('.facts > div')]
        for (const d of cells) (d.querySelector('dd.mk span') ?? d.querySelector('dd'))!.textContent = 'Workspace tests, migration checks, bundle size '.repeat(4)
        const all = c.querySelector('.facts')!.getBoundingClientRect().width
        return cells.filter((d, i) => i % 2 === 0 && d.getBoundingClientRect().width < all * .35).length
      })
      if (squeezed) problems.push(`long values squeeze ${squeezed} facts of the first column`)
      return problems
    },
  },
  {
    // Done's earlier work: under today's cards, faded and out of reach until opened. Opening it, then another day,
    // moves nothing above, and every line stays inside the column.
    name: "Done's earlier work at 820×520: under today's, and opening it moves nothing above",
    view: 'expanded',
    params: 'frame=window&done=earlier',
    run: async (page) => {
      await atMinimumWindow(page)
      const read = () => page.locator('.board .col.done').evaluate((col) => {
        const list = col.querySelector('.col-list')!
        const top = list.getBoundingClientRect().top - list.scrollTop, box = col.getBoundingClientRect()
        const above = [...list.querySelectorAll('.col-list > .cg .cgh, .col-list > .cg article, .dn-more')]
        return {
          above: above.map((e) => Math.round((e.getBoundingClientRect().top - top) * 10) / 10).join(),
          out: [...list.querySelectorAll('.dn .cgh, .dn article, .dn-more')].filter((e) => {
            const r = e.getBoundingClientRect()
            return r.left < box.left || r.right > box.right
          }).length,
          reachable: [...list.querySelectorAll('.dn-peek [data-card]')].some((e) => !e.closest('[inert]')),
        }
      })
      const problems: string[] = []
      const before = await read()
      if (before.reachable) problems.push('a faded card can take focus')
      const more = page.locator('.dn-more')
      await more.click()
      await settle(page)
      const days = page.locator('.dn .cgh')
      if (await days.count() < 2) return ['no earlier days to open']
      await days.nth(1).click()
      await settle(page)
      const after = await read()
      if (after.above !== before.above) problems.push('opening the earlier work moved what is above it')
      if (before.out + after.out > 0) problems.push('earlier work runs out of its column')
      return problems
    },
  },
  {
    // A card opens in place on the board: the lowest card in Next, in the smallest window, unfolds its details and
    // comes into its column's view, whole, nothing over it; a table row's details unfold under it the same way.
    name: "Menus at 820×520: a card's details on the board, and a row's details in the table",
    view: 'expanded',
    params: 'frame=window',
    run: async (page) => {
      await atMinimumWindow(page)
      const last = page.locator('.board .col').first().locator('[data-peek] [data-card]').last()
      await last.click({ force: true })
      await page.waitForSelector('.board .col .cd.open .cdx')
      // The fold and the timer that brings the card into view run on the page's clock; the smooth scroll on real time.
      await settle(page)
      await page.waitForFunction(() => {
        const l = document.querySelector('.board .col .col-list') as HTMLElement & { _last?: number }
        const same = l._last === l.scrollTop
        l._last = l.scrollTop
        return same
      }, undefined, { polling: 200, timeout: 3000 })
      const problems: string[] = []
      const fit = await page.evaluate(() => {
        const card = document.querySelector('.board .col .cd.open')!.getBoundingClientRect()
        const list = document.querySelector('.board .col .col-list')!.getBoundingClientRect()
        return { card: [card.top, card.bottom], list: [list.top, list.bottom], popover: document.querySelector('.ydp') !== null }
      })
      if (fit.popover) problems.push('a popover opened over the board')
      const [ct, cb] = fit.card, [lt, lb] = fit.list
      if (cb - ct <= lb - lt ? ct < lt - 1 || cb > lb + 1 : Math.abs(ct - lt) > 1) {
        problems.push(`the open card is not in its column's view: card ${ct.toFixed(0)}–${cb.toFixed(0)}, column ${lt.toFixed(0)}–${lb.toFixed(0)}`)
      }
      // The table opens a row's details under it instead: for the last row they unfold, then come into view inside
      // the table, the row still above them, and as wide as the table's visible area.
      await page.getByRole('button', { name: 'Table' }).click()
      await page.locator('.tw tr.row').last().locator('td').nth(1).click({ force: true })
      await page.waitForSelector('.rd-in')
      // The fold and the timer that scrolls the details in run on the page's clock; the smooth scroll after on real time.
      await settle(page)
      await page.waitForFunction(() => {
        const w = document.querySelector('.tw-wrap') as HTMLElement & { _last?: number }
        const same = w._last === w.scrollTop
        w._last = w.scrollTop
        return same
      }, undefined, { polling: 200, timeout: 3000 })
      const box = await page.evaluate(() => {
        const wrap = document.querySelector('.tw-wrap')!.getBoundingClientRect()
        const d = document.querySelector('.rd-in')!.getBoundingClientRect()
        const row = document.querySelector('.tw tr.row.open')!.getBoundingClientRect()
        return { wrap: [wrap.left, wrap.top, wrap.right, wrap.bottom], d: [d.left, d.top, d.right, d.bottom], rowTop: row.top }
      })
      const [wl, wt, wr, wb] = box.wrap
      const [dl, dt, dr, db] = box.d
      if (dl < wl - TOLERANCE || dr > wr + TOLERANCE || dt < wt - TOLERANCE || db > wb + TOLERANCE || box.rowTop < wt - TOLERANCE) {
        problems.push(`the last row's details are not in view inside the table: ${box.d.map(Math.round).join(', ')} in ${box.wrap.map(Math.round).join(', ')}`)
      }
      // Scrolled sideways, as far as the table goes, the details stay in view: they follow the scroll.
      const side = await page.evaluate(() => {
        const wrap = document.querySelector('.tw-wrap') as HTMLElement
        wrap.scrollLeft = wrap.scrollWidth
        return { scrolled: wrap.scrollLeft, wrap: wrap.getBoundingClientRect().left, d: document.querySelector('.rd-in')!.getBoundingClientRect().left }
      })
      if (side.scrolled < 40) problems.push(`the table does not scroll sideways at 820×520 (${side.scrolled}px), so this check proves nothing`)
      else if (Math.abs(side.d - side.wrap) > TOLERANCE) problems.push(`scrolled ${side.scrolled}px sideways, the details moved off with the table: their left ${Math.round(side.d)}, the table's ${Math.round(side.wrap)}`)
      await page.keyboard.press('Escape')
      await page.waitForSelector('.rd-in', { state: 'detached' })
      return problems
    },
  },
  {
    // The applied view's panel opens under its chip inside the smallest window, 300px wide; the last view's ··· menu
    // inside it too, 200px wide. Its divider stands out from the panel in both themes.
    name: "Menus at 820×520: the saved view's panel, the last view's ··· menu in it, the panel's divider",
    view: 'expanded',
    params: 'frame=window&views=1&applied=v1&project=P_app&filters=needsMe',
    run: async (page) => {
      await atMinimumWindow(page)
      const chip = page.locator('.svc')
      const problems = await opensInside(page, 'the saved view panel', () => chip.click(), '.svc-pop', 300)
      await chip.click()
      await page.waitForSelector('.svc-pop')
      await settle(page)
      const contrast = await page.evaluate(() => {
        const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
        const lum = (c: string) => {
          const [r, g, b] = rgb(c).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 })
          return 0.2126 * r + 0.7152 * g + 0.0722 * b
        }
        const a = lum(getComputedStyle(document.querySelector('.svc-sep')!).backgroundColor)
        const b = lum(getComputedStyle(document.querySelector('.svc-pop')!).backgroundColor)
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      })
      if (contrast < 1.2) problems.push(`the panel's divider barely shows: ${contrast.toFixed(2)}:1 against the panel`)
      const last = page.locator('.svc-row').last()
      await last.hover()
      problems.push(...await opensInside(page, "the last view's ··· menu", () => last.locator('.svc-more').click(), '.svc-menu', 200))
      return problems
    },
  },
  {
    name: 'Dropdown: the brand is the expanded one, in Plus Jakarta Sans 800 at 14px, its 13px mark on the capitals',
    view: 'collapsed',
    run: (page) => brandFont(page, '.yd-h > .yd-brand'),
  },
]

function urlFor(base: string, s: Scenario | Check, theme: Theme): string {
  const params = new URLSearchParams(`dropdown=${s.view}&theme=${theme}&hello=zu&ui=en&harness=1`)
  for (const [k, v] of new URLSearchParams(s.params ?? '')) params.set(k, v)
  return `${base}/preview.html?${params}`
}

const px = (n: number) => `${Math.round(n * 100) / 100}px`
const describe = (m: Move) => `${m.phase}: ${m.anchor} moved on ${m.axis}, ${px(m.before)} to ${px(m.after)}`

/** One scenario in one theme and scale; its problems, empty when nothing moved that should not. */
async function runScenario(browser: Browser, base: string, scenario: Scenario, theme: Theme, scale: number) {
  const problems: string[] = []
  let page: Page | undefined
  try {
    page = await openPage(browser, urlFor(base, scenario, theme), scale)
    const present = await page.$$eval('[data-anchor]', (els) => els.map((el) => (el as HTMLElement).dataset.anchor))
    const missing = EXPECTED[scenario.view].filter((a) => !present.includes(a))
    if (missing.length) problems.push(`missing anchors: ${missing.join(', ')}`)
    for (const step of scenario.steps) {
      const { moves, gone: lost } = await runStep(page, step)
      problems.push(...moves.map(describe), ...lost.map((g) => `${g} disappeared`))
    }
  } catch (e) {
    problems.push(`error: ${e instanceof Error ? e.message : String(e)}`)
  } finally {
    await page?.context().close()
  }
  return problems
}

/** One check in one theme and scale; its problems. */
async function runCheck(browser: Browser, base: string, check: Check, theme: Theme, scale: number) {
  let page: Page | undefined
  try {
    page = await openPage(browser, urlFor(base, check, theme), scale)
    return await check.run(page)
  } catch (e) {
    return [`error: ${e instanceof Error ? e.message : String(e)}`]
  } finally {
    await page?.context().close()
  }
}

async function main() {
  let executable: string
  try {
    executable = resolveBrowser()
  } catch (e) {
    console.error(e instanceof Error ? e.message : e)
    process.exitCode = 1
    return
  }
  let server: Awaited<ReturnType<typeof servePreview>> | undefined
  const browsers: Browser[] = []
  const cleanUp = async () => {
    await Promise.all(browsers.map((b) => b.close().catch(() => {})))
    await server?.close().catch(() => {})
  }
  // Ctrl-C closes the browser and the server and removes the built preview, as a finished run does.
  let interrupted = false
  process.once('SIGINT', () => {
    interrupted = true
    console.log('\ntest:layout: interrupted, cleaning up.')
    setTimeout(() => process.exit(130), 3000).unref()
    void cleanUp().finally(() => process.exit(130))
  })
  const failures: string[] = []
  const started = Date.now()
  try {
    server = await servePreview()
    const { url } = server
    await Promise.all(SCALES.flatMap((scale) => THEMES.map(async (theme) => {
      const browser = await launch(executable)
      browsers.push(browser)
      const report = (view: View, name: string, problems: string[]) => {
        const label = `${theme} · ${scale}x · ${view} · ${name}`
        // One call, so the runs side by side never split a failure from its problems.
        console.log([`${problems.length ? 'FAIL' : 'ok  '} ${label}`, ...problems.map((p) => `       ${p}`)].join('\n'))
        failures.push(...problems.map((p) => `${label}: ${p}`))
      }
      for (const scenario of SCENARIOS) {
        if (interrupted) return
        report(scenario.view, scenario.name, await runScenario(browser, url, scenario, theme, scale))
      }
      for (const check of CHECKS) {
        if (interrupted) return
        report(check.view, check.name, await runCheck(browser, url, check, theme, scale))
      }
    })))
  } finally {
    await cleanUp()
  }
  const total = SCALES.length * THEMES.length * (SCENARIOS.length + CHECKS.length)
  const took = `${Math.round((Date.now() - started) / 1000)}s`
  if (failures.length) {
    // Again at the end: with the runs side by side, a failure is far up the log.
    console.log(`\n${failures.join('\n')}`)
    console.log(`\ntest:layout: ${failures.length} problem(s) across ${total} runs (${took}).`)
    process.exitCode = 1
  } else {
    console.log(`\ntest:layout: ${total} runs, nothing moved that the user did not move and every check held (${took}).`)
  }
}

await main()
