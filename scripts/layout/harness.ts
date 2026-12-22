// The layout guard's machinery: a built preview served locally, a headless Chromium, and rect snapshots of every
// [data-anchor] before, during (50% and 100% of each animation) and after a step. Rects only: no screenshots.
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { build, preview, type PreviewServer } from 'vite'

const ROOT = resolve(import.meta.dirname, '../..')
const require = createRequire(import.meta.url)

/** This much, in CSS pixels, or more is a move. */
export const TOLERANCE = 0.5

export type Axis = 'x' | 'y' | 'w' | 'h'
export const AXES: Axis[] = ['x', 'y', 'w', 'h']
export type Rect = Record<Axis, number>
export type Snapshot = Record<string, Rect>

/** Movement the user caused: which anchors may move, along which axes, and why. */
export interface Allowance {
  anchors: RegExp
  axes: Axis[]
  /** The anchors may also go: folded away, filtered out. */
  leave?: boolean
  reason: string
}

/** The headless shell revision the pinned playwright-core was released with (1248 for 1.64.0). */
function expectedRevision(): string | null {
  try {
    const manifest = JSON.parse(readFileSync(require.resolve('playwright-core/browsers.json'), 'utf8')) as {
      browsers: { name: string; revision: string }[]
    }
    return manifest.browsers.find((b) => b.name === 'chromium-headless-shell')?.revision ?? null
  } catch {
    return null
  }
}

/**
 * The Chromium to drive, on macOS: $LAYOUT_BROWSER; else the headless shell revision the pinned playwright-core
 * expects, from Playwright's cache; else another cached headless shell, newest first, with a warning; else
 * Playwright's own Chromium.
 */
export function resolveBrowser(): string {
  const tried: string[] = []
  const given = process.env.LAYOUT_BROWSER
  if (given) {
    if (existsSync(given)) return given
    tried.push(`$LAYOUT_BROWSER (${given})`)
  }
  const expected = expectedRevision()
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), 'Library/Caches/ms-playwright')
  const revisions = existsSync(cache)
    ? readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).map((d) => d.split('-')[1])
      .sort((a, b) => (a === expected ? -1 : b === expected ? 1 : Number(b) - Number(a)))
    : []
  for (const revision of revisions) {
    for (const arch of ['arm64', 'x64']) {
      const bin = join(cache, `chromium_headless_shell-${revision}`, `chrome-headless-shell-mac-${arch}`, 'chrome-headless-shell')
      if (!existsSync(bin)) {
        tried.push(bin)
        continue
      }
      if (expected && revision !== expected) {
        console.warn(`test:layout: using headless shell ${revision}; playwright-core expects ${expected}.`)
      }
      return bin
    }
  }
  try {
    const own = chromium.executablePath()
    if (own && existsSync(own)) return own
    if (own) tried.push(own)
  } catch { /* Playwright knows no browser for this platform. */ }
  throw new Error(
    `test:layout runs on macOS only and found no Chromium. It expects the headless shell revision ${expected ?? '?'}, `
    + 'the one the pinned playwright-core was released with: install it with '
    + '`npx playwright-core install chromium-headless-shell`, or point LAYOUT_BROWSER at a Chromium binary. '
    + `Tried: ${tried.join(', ') || cache}`,
  )
}

/** Builds preview.html (dev-only, so outside the app's build) into a temp folder and serves it on a free port. */
export async function servePreview(): Promise<{ url: string; close(): Promise<void> }> {
  const outDir = mkdtempSync(join(tmpdir(), 'dayline-layout-'))
  const config = { root: ROOT, configFile: join(ROOT, 'vite.config.ts'), logLevel: 'error' as const }
  let server: PreviewServer | undefined
  // The built preview goes first, so an interrupted close still leaves nothing behind.
  const close = async () => {
    rmSync(outDir, { recursive: true, force: true })
    await server?.close()
  }
  try {
    await build({ ...config, build: { outDir, emptyOutDir: true, rollupOptions: { input: join(ROOT, 'preview.html') } } })
    server = await preview({ ...config, build: { outDir }, preview: { port: 0, strictPort: false, open: false } })
    const url = server.resolvedUrls?.local[0]
    if (!url) throw new Error('vite preview gave no local URL')
    return { url: url.replace(/\/$/, ''), close }
  } catch (e) {
    await close()
    throw e
  }
}

export async function launch(executablePath: string): Promise<Browser> {
  return chromium.launch({ executablePath, headless: true })
}

/** The fixed clock: Wednesday 16 December 2026, 09:30 in Bangkok, the fixtures' own morning. */
export const NOW = new Date('2026-12-16T09:30:00+07:00')

/**
 * A page on the preview at a device pixel ratio: its clock fake (timers move only when a step advances them), its
 * animations held still until a step seeks them, its fonts loaded.
 */
export async function openPage(browser: Browser, url: string, scale: number): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 }, deviceScaleFactor: scale, locale: 'en-GB', timezoneId: 'Asia/Bangkok',
    reducedMotion: 'no-preference',
  })
  // tsx names functions with a __name helper, which the functions sent to page.evaluate carry into the page.
  await context.addInitScript('window.__name = (f) => f')
  const page = await context.newPage()
  // The preview is served from localhost; anything else (GitHub included) is refused.
  await context.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname
    return host === 'localhost' || host === '127.0.0.1' ? route.continue() : route.abort()
  })
  // Date, timers and frames all run on this clock, so nothing depends on wall time: a step advances it. Installed alone
  // it would go on by itself, and on a slow machine a timer would run while the animation it waits out is held still.
  // It starts an hour early, as it cannot be stopped at a time it has passed, and runs until it is.
  await page.clock.install({ time: NOW.getTime() - 3_600_000 })
  await page.clock.pauseAt(NOW)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  await page.waitForSelector('[data-anchor]')
  await page.evaluate(async () => { await document.fonts.ready })
  // Every animation's clock stops; a step seeks each one to the moments it measures.
  const cdp = await context.newCDPSession(page)
  await cdp.send('Animation.enable')
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 })
  await settle(page)
  if (errors.length) throw new Error(`The preview threw: ${errors.join('; ')}`)
  return page
}

/** Rects of every rendered anchor; two anchors with one name is a mistake in the markup. */
export async function snapshot(page: Page): Promise<Snapshot> {
  const found = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-anchor]')]
    .filter((el) => el.getClientRects().length > 0 && !el.closest('[hidden], [inert]'))
    .map((el) => {
      const r = el.getBoundingClientRect()
      return { name: el.dataset.anchor ?? '', rect: { x: r.x, y: r.y, w: r.width, h: r.height } }
    }))
  const snap: Snapshot = {}
  for (const { name, rect } of found) {
    if (snap[name]) throw new Error(`Two anchors are named "${name}"`)
    snap[name] = rect
  }
  return snap
}

/** Seeks every animation to `fraction` of its run (one turn, for a spin that never ends). */
async function seek(page: Page, fraction: number): Promise<number> {
  return page.evaluate((f) => {
    const all = document.getAnimations()
    for (const a of all) {
      const t = a.effect?.getComputedTiming()
      if (!t) continue
      const end = Number.isFinite(t.endTime) ? Number(t.endTime) : Number(t.delay ?? 0) + Number(t.duration ?? 0)
      a.currentTime = end * f
    }
    return all.length
  }, fraction)
}

/** Advances the fake clock by `ms`: timers and animation frames due by then run. */
export async function advance(page: Page, ms: number): Promise<void> {
  await page.clock.runFor(ms)
}

/** Fake time a settle covers: past the slowest motion's own timers (280ms layout), short of any app timer. */
const SETTLE_MS = 400
const FRAME_MS = 16

/**
 * Waits until the browser has really drawn, twice: layout done, its observers told, its animation events sent. The
 * page's own requestAnimationFrame cannot tell, as it runs on the fake clock; a new ResizeObserver first reports
 * in the browser's next real frame. A slow machine may take a while over one.
 */
export async function drawn(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let i = 0; i < 2; i += 1) {
      await new Promise<void>((done) => {
        const observer = new ResizeObserver(() => { observer.disconnect(); done() })
        observer.observe(document.documentElement)
      })
    }
  })
}

/**
 * Brings the page to rest: frame by frame over SETTLE_MS of fake time, finishes every animation that ends, so
 * whatever a finished animation starts next runs too.
 */
export async function settle(page: Page): Promise<void> {
  // What the last change set off (a chart following its box, an animation) is under way before it is brought to its end.
  await drawn(page)
  for (let t = 0; t < SETTLE_MS; t += FRAME_MS) {
    await page.evaluate(() => {
      for (const a of document.getAnimations()) {
        const end = Number(a.effect?.getComputedTiming().endTime)
        if (a.playState !== 'finished' && Number.isFinite(end)) a.currentTime = end
      }
    })
    await advance(page, FRAME_MS)
  }
  // And told of here, not in the middle of what comes next.
  await drawn(page)
}

export interface Move {
  phase: string
  anchor: string
  axis: Axis
  before: number
  after: number
}

/** Each anchor that moved past the tolerance on an axis nothing allows, and each that went without leave. */
export function compare(
  phase: string, before: Snapshot, after: Snapshot, allowed: Allowance[], leaves: RegExp | null,
): { moves: Move[]; gone: string[] } {
  const moves: Move[] = []
  const gone: string[] = []
  for (const [anchor, was] of Object.entries(before)) {
    const now = after[anchor]
    if (!now) {
      const mayLeave = leaves?.test(anchor) || allowed.some((a) => a.leave && a.anchors.test(anchor))
      if (!mayLeave) gone.push(`${phase}: ${anchor}`)
      continue
    }
    for (const axis of AXES) {
      if (Math.abs(now[axis] - was[axis]) < TOLERANCE) continue
      if (allowed.some((a) => a.anchors.test(anchor) && a.axes.includes(axis))) continue
      moves.push({ phase, anchor, axis, before: was[axis], after: now[axis] })
    }
  }
  return { moves, gone }
}

/** One thing that happens, and the moment it has happened. */
export interface Step {
  name: string
  act(page: Page): Promise<unknown>
  /**
   * Resolves once the step's change is in the DOM (a timer may bring it). Asked again after measuring, with a
   * short timeout, so a change that undid itself meanwhile (a hover lost) fails instead of passing unmeasured.
   */
  until?(page: Page, timeout?: number): Promise<unknown>
  /** Movement the user caused in this step, from the one list of allowances. */
  allow?: Allowance[]
  /** Anchors this step may take away (switching to the table takes the board's). */
  leaves?: RegExp
}

/**
 * Runs a step: rects at rest before, at 50% and 100% of every animation the change started, then at rest after.
 * Returns every unallowed move, against the rest before.
 */
export async function runStep(page: Page, step: Step): Promise<{ moves: Move[]; gone: string[] }> {
  const before = await snapshot(page)
  await step.act(page)
  await step.until?.(page)
  const shots: [string, Snapshot][] = []
  await seek(page, 0.5)
  shots.push([`${step.name} (50%)`, await snapshot(page)])
  await seek(page, 1)
  shots.push([`${step.name} (100%)`, await snapshot(page)])
  await settle(page)
  shots.push([`${step.name} (after)`, await snapshot(page)])
  if (step.until) {
    await step.until(page, 1000).catch(() => {
      throw new Error(`${step.name}: its change did not hold while it was measured`)
    })
  }
  const moves: Move[] = []
  const gone: string[] = []
  for (const [phase, snap] of shots) {
    const found = compare(phase, before, snap, step.allow ?? [], step.leaves ?? null)
    moves.push(...found.moves)
    gone.push(...found.gone)
  }
  return { moves, gone }
}
