// The layout guard's machinery: a built preview served locally, a headless Chromium, and rect snapshots of every
// [data-anchor] before, during (50% and 100% of each animation) and after a step. Rects only: no screenshots.
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { build, preview, type PreviewServer } from 'vite'

const ROOT = resolve(import.meta.dirname, '../..')

/** More than this, in CSS pixels, is a move. */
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

/** The Chromium to drive: $LAYOUT_BROWSER, the newest headless shell in Playwright's cache, or Playwright's own. */
export function resolveBrowser(): string {
  const tried: string[] = []
  const given = process.env.LAYOUT_BROWSER
  if (given) {
    if (existsSync(given)) return given
    tried.push(`$LAYOUT_BROWSER (${given})`)
  }
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), 'Library/Caches/ms-playwright')
  const shells = existsSync(cache)
    ? readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-'))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    : []
  for (const dir of shells) {
    for (const arch of ['arm64', 'x64']) {
      const bin = join(cache, dir, `chrome-headless-shell-mac-${arch}`, 'chrome-headless-shell')
      if (existsSync(bin)) return bin
      tried.push(bin)
    }
  }
  try {
    const own = chromium.executablePath()
    if (own && existsSync(own)) return own
    if (own) tried.push(own)
  } catch { /* Playwright knows no browser for this platform. */ }
  throw new Error(
    'test:layout found no Chromium. Install one with `npx playwright-core install chromium-headless-shell`, '
    + `or point LAYOUT_BROWSER at a Chromium binary. Tried: ${tried.join(', ') || cache}`,
  )
}

/** Builds preview.html (dev-only, so outside the app's build) into a temp folder and serves it on a free port. */
export async function servePreview(): Promise<{ url: string; close(): Promise<void> }> {
  const outDir = mkdtempSync(join(tmpdir(), 'dayline-layout-'))
  const config = { root: ROOT, configFile: join(ROOT, 'vite.config.ts'), logLevel: 'error' as const }
  await build({ ...config, build: { outDir, emptyOutDir: true, rollupOptions: { input: join(ROOT, 'preview.html') } } })
  let server: PreviewServer
  try {
    server = await preview({ ...config, build: { outDir }, preview: { port: 0, strictPort: false, open: false } })
  } catch (e) {
    rmSync(outDir, { recursive: true, force: true })
    throw e
  }
  const url = server.resolvedUrls?.local[0]
  if (!url) throw new Error('vite preview gave no local URL')
  return {
    url: url.replace(/\/$/, ''),
    async close() {
      await server.close()
      rmSync(outDir, { recursive: true, force: true })
    },
  }
}

export async function launch(executablePath: string): Promise<Browser> {
  return chromium.launch({ executablePath, headless: true })
}

/** The fixed clock: Wednesday 16 December 2026, 09:30 in Bangkok, the fixtures' own morning. */
export const NOW = new Date('2026-12-16T09:30:00+07:00')

/** A page on the preview, its animations held still until a step moves them, its fonts loaded. */
export async function openPage(browser: Browser, url: string): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, locale: 'en-GB', timezoneId: 'Asia/Bangkok',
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
  await page.clock.setFixedTime(NOW)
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

/** Finishes every animation that ends, until none starts anew, so the page is at rest. */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    for (let round = 0; round < 20; round++) {
      const finite = document.getAnimations().filter((a) => {
        const end = a.effect?.getComputedTiming().endTime
        return a.playState !== 'finished' && end !== undefined && Number.isFinite(Number(end))
      })
      await frame()
      if (finite.length === 0) return
      for (const a of finite) {
        const end = Number(a.effect?.getComputedTiming().endTime)
        a.currentTime = end
      }
    }
  })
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
      if (Math.abs(now[axis] - was[axis]) <= TOLERANCE) continue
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
