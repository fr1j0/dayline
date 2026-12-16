// npm run test:layout: "Nothing moves unless the user moved it." Drives the preview (invented fixtures, no network,
// no GitHub) through the things that change by themselves, and fails when an anchor moves more than 0.5px.
// To add a scenario: append to SCENARIOS (and its anchors to EXPECTED, if the view is new).
import type { Page } from 'playwright-core'
import { AXES, launch, openPage, resolveBrowser, runStep, servePreview, type Allowance, type Move, type Step } from './harness'

const THEMES = ['light', 'dark'] as const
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
    anchors: /./, axes: AXES, reason: 'The user resized the window: everything lays out again in the new width.',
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
    reason: 'A notice banner is announced (role=status), so it may push the board down; never sideways.',
  },
} satisfies Record<string, Allowance>

/** The anchors each view must show at rest, so a lost anchor fails instead of passing quietly. */
const EXPECTED: Record<View, string[]> = {
  expanded: [
    'brand', 'name', 'date', 'command', 'refresh', 'size', 'keys',
    'heading-next', 'heading-progress', 'heading-done', 'card-next', 'card-progress', 'card-done',
  ],
  // The collapsed dropdown is about to be replaced; its anchors come with the new one.
  collapsed: ['refresh'],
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
const hidden = (selector: string) => (page: Page, timeout?: number) =>
  page.waitForSelector(selector, { state: 'attached', timeout })
const gone = (selector: string) => (page: Page, timeout?: number) =>
  page.waitForSelector(selector, { state: 'detached', timeout })
const harness = (call: string) => (page: Page) => page.evaluate(`window.harness.${call}`)

/** Refresh, idle to busy to "Up to date" (the fake fetch lands after 1.2s) and back to idle 2s later. */
const refreshSteps: Step[] = [
  { name: 'busy', act: click('[data-anchor=refresh]'), until: shows('[data-anchor=refresh][aria-busy=true]') },
  { name: 'success', act: async () => {}, until: shows('[data-anchor=refresh].done') },
  { name: 'idle', act: async () => {}, until: gone('[data-anchor=refresh].done') },
]

const SCENARIOS: Scenario[] = [
  {
    name: 'Greeting: hover opens the dictionary card over the line, unhover closes it',
    view: 'expanded',
    steps: [
      { name: 'hover', act: (p) => p.hover('.hello'), until: shows('.greet .dict:not([hidden])') },
      { name: 'unhover', act: (p) => p.mouse.move(640, 790), until: hidden('.greet .dict[hidden]') },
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
      { name: 'close', act: (p) => p.keyboard.press('Escape'), until: hidden('.greet .dict[hidden]') },
    ],
  },
  { name: 'Refresh: idle, busy, success, idle', view: 'expanded', steps: refreshSteps },
  {
    name: 'Notices: offline, then rate-limited, in the banner and the footer',
    view: 'expanded',
    steps: [
      { name: 'offline', act: harness("notice('offline')"), until: shows('.ft-note'), allow: [ALLOWED.banner] },
      {
        name: 'rate-limited', act: harness("notice('rate')"), until: shows('[data-anchor=refresh][aria-disabled=true]'),
        allow: [ALLOWED.banner],
      },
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
    steps: [{ name: 'narrower', act: (p) => p.setViewportSize({ width: 1180, height: 760 }), allow: [ALLOWED.resize] }],
  },
  // The collapsed dropdown, a smoke test until its replacement brings its own scenarios.
  { name: 'Collapsed footer Refresh: idle, busy, success, idle', view: 'collapsed', steps: refreshSteps },
]

function urlFor(base: string, s: Scenario, theme: Theme): string {
  const params = new URLSearchParams(`dropdown=${s.view}&theme=${theme}&hello=zu&ui=en&harness=1`)
  for (const [k, v] of new URLSearchParams(s.params ?? '')) params.set(k, v)
  return `${base}/preview.html?${params}`
}

const px = (n: number) => `${Math.round(n * 100) / 100}px`
const describe = (m: Move) => `${m.phase}: ${m.anchor} moved on ${m.axis}, ${px(m.before)} to ${px(m.after)}`

async function main() {
  let executable: string
  try {
    executable = resolveBrowser()
  } catch (e) {
    console.error(e instanceof Error ? e.message : e)
    process.exitCode = 1
    return
  }
  const server = await servePreview()
  const failures: string[] = []
  try {
    const browser = await launch(executable)
    try {
      for (const theme of THEMES) {
        for (const scenario of SCENARIOS) {
          const label = `${theme} · ${scenario.view} · ${scenario.name}`
          const page = await openPage(browser, urlFor(server.url, scenario, theme))
          const problems: string[] = []
          try {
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
            await page.context().close()
          }
          console.log(`${problems.length ? 'FAIL' : 'ok  '} ${label}`)
          for (const p of problems) console.log(`       ${p}`)
          failures.push(...problems.map((p) => `${label}: ${p}`))
        }
      }
    } finally {
      await browser.close()
    }
  } finally {
    await server.close()
  }
  const total = THEMES.length * SCENARIOS.length
  if (failures.length) {
    console.log(`\ntest:layout: ${failures.length} unallowed move(s) across ${total} scenario runs.`)
    process.exitCode = 1
  } else {
    console.log(`\ntest:layout: ${total} scenario runs, nothing moved that the user did not move.`)
  }
}

await main()
