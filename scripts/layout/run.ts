// npm run test:layout: "Nothing moves unless the user moved it." Drives the preview (invented fixtures, no network,
// no GitHub) through the things that change by themselves, and fails when an anchor moves 0.5px or more. Each
// scenario runs in both themes at 1x and 2x (Retina).
// To add a scenario: append to SCENARIOS (and its anchors to EXPECTED, if the view is new).
import type { Browser, Page } from 'playwright-core'
import {
  advance, AXES, launch, openPage, resolveBrowser, runStep, servePreview, type Allowance, type Move, type Step,
} from './harness'

const THEMES = ['light', 'dark'] as const
const SCALES = [1, 2]
type Theme = (typeof THEMES)[number]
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
  scroll: {
    anchors: /^card-next$/, axes: ['y'], reason: 'The user scrolled the Next column: its own cards move up, nothing else.',
  },
  banner: {
    anchors: /^(heading|card)-/, axes: ['y'],
    reason: 'A notice banner appeared or went, announced (role=status): it may move the board down or back up; never sideways.',
  },
  collapsedNotice: {
    anchors: /^yd-(h|card|more)-/, axes: ['y'],
    reason: 'A notice line appeared or went under the header, announced (role=status): the columns move down or back up '
      + 'as the window fits the line; never sideways, and the header holds.',
  },
  // Only for data-refresh steps.
  arrived: {
    anchors: /^card-next$/, axes: ['y'],
    reason: 'A refresh landed a new card first in Next: the cards already there move down. The other columns and the frame hold exactly.',
  },
} satisfies Record<string, Allowance>

/** The anchors each view must show at rest, so a lost anchor fails instead of passing quietly. */
const EXPECTED: Record<View, string[]> = {
  expanded: [
    'brand', 'name', 'date', 'command', 'refresh', 'week', 'size', 'keys',
    'heading-next', 'heading-progress', 'heading-done', 'card-next', 'card-progress', 'card-done',
  ],
  collapsed: [
    'yd-brand', 'yd-need', 'yd-expand', 'yd-h-next', 'yd-h-progress', 'yd-h-done',
    'yd-card-next', 'yd-card-progress', 'yd-card-done', 'yd-more-next', 'yd-more-done',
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
  { name: 'busy', act: click('[data-anchor=refresh]'), until: shows('[data-anchor=refresh][aria-busy=true]') },
  { name: 'success', act: (p) => advance(p, FETCH_MS), until: shows('[data-anchor=refresh].done') },
  { name: 'idle', act: (p) => advance(p, DONE_MS), until: gone('[data-anchor=refresh].done') },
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
    // An overlay: opening, the bones giving way to the note, Copy saying "Copied" and back, and closing move nothing.
    name: 'Copy week: open over the board, the week lands, copy, Copied and back, Esc closes',
    view: 'expanded',
    params: 'week=loading',
    steps: [
      { name: 'open', act: click('[data-anchor=week]'), until: shows('.wk-pop .wk-bones') },
      { name: 'landed', act: harness('weekLoading(false)'), until: shows('.wk-pop pre.wk-text') },
      {
        name: 'copied',
        act: async (p) => {
          // The preview's clipboard is a stand-in: the guard measures the button, not the system clipboard.
          await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} }, configurable: true }))
          await p.click('.wk-acts .bt.primary')
        },
        until: shows('.wk-acts .bt.primary.done'),
      },
      { name: 'copy again', act: (p) => advance(p, DONE_MS), until: gone('.wk-acts .bt.primary.done') },
      { name: 'closed', act: (p) => p.keyboard.press('Escape'), until: gone('.wk-pop') },
    ],
  },
  {
    name: 'Notices: offline, then rate-limited, in the banner and the footer',
    view: 'expanded',
    steps: [
      { name: 'offline', act: harness("notice('offline')"), until: shows('.ft-note'), allow: [ALLOWED.banner] },
      // The banner is already there; only its words change, so nothing may move.
      { name: 'rate-limited', act: harness("notice('rate')"), until: shows('[data-anchor=refresh][aria-disabled=true]') },
      { name: 'cleared', act: harness('notice(null)'), until: gone('.notice'), allow: [ALLOWED.banner] },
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
    name: 'Board to Table and back: the header and footer hold',
    view: 'expanded',
    steps: [
      { name: 'table', act: click('.cmd-seg button:nth-child(2)'), until: shows('.content table'), leaves: BOARD },
      { name: 'board', act: click('.cmd-seg button:nth-child(1)'), until: shows('[data-anchor=heading-next]') },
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
      name: 'applied', act: (p) => p.getByRole('button', { name: 'Bugs this week', exact: true }).click(),
      until: shows('.vchip.on'), allow: [ALLOWED.filters, ALLOWED.filterTokens],
    }],
  },
  {
    name: 'Window resize (allowed: resize)',
    view: 'expanded',
    steps: [{ name: 'narrower', act: (p) => p.setViewportSize({ width: 1180, height: 800 }), allow: [ALLOWED.resize] }],
  },
  {
    // Browsing stops at today: the days after it show but cannot be chosen, so the arrow leaves today shown and no
    // banner comes in.
    name: 'Week bar: Right on today moves nothing',
    view: 'expanded',
    steps: [{
      name: 'right', act: (p) => p.keyboard.press('ArrowRight'),
      until: async (p, timeout) => {
        await shows('.week .day.today[aria-pressed=true]')(p, timeout)
        if (await p.$('.day-bar')) throw new Error('a day banner appeared')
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
    name: 'Collapsed notice: offline shows one line under the header, the columns move down on y only',
    view: 'collapsed',
    steps: [
      { name: 'offline', act: harness("notice('offline')"), until: shows('.yd-notice'), allow: [ALLOWED.collapsedNotice] },
      { name: 'cleared', act: harness('notice(null)'), until: gone('.yd-notice'), allow: [ALLOWED.collapsedNotice] },
    ],
  },
  {
    name: 'Collapsed data refresh: a new failing card lands first in In progress, the counts change, nothing moves',
    view: 'collapsed',
    steps: [{
      name: 'landed', act: harness("refreshData('needs')"),
      until: shows('[data-anchor=yd-card-progress][title="Sync stops after the laptop sleeps"]'),
    }],
  },
]

function urlFor(base: string, s: Scenario, theme: Theme): string {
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
  let browser: Browser | undefined
  const cleanUp = async () => {
    await browser?.close().catch(() => {})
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
    browser = await launch(executable)
    for (const scale of SCALES) {
      for (const theme of THEMES) {
        for (const scenario of SCENARIOS) {
          if (interrupted) return
          const label = `${theme} · ${scale}x · ${scenario.view} · ${scenario.name}`
          const problems = await runScenario(browser, server.url, scenario, theme, scale)
          console.log(`${problems.length ? 'FAIL' : 'ok  '} ${label}`)
          for (const p of problems) console.log(`       ${p}`)
          failures.push(...problems.map((p) => `${label}: ${p}`))
        }
      }
    }
  } finally {
    await cleanUp()
  }
  const total = SCALES.length * THEMES.length * SCENARIOS.length
  const took = `${Math.round((Date.now() - started) / 1000)}s`
  if (failures.length) {
    console.log(`\ntest:layout: ${failures.length} unallowed move(s) across ${total} scenario runs (${took}).`)
    process.exitCode = 1
  } else {
    console.log(`\ntest:layout: ${total} scenario runs, nothing moved that the user did not move (${took}).`)
  }
}

await main()
