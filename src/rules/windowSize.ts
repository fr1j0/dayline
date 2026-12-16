/** A window size in points, as kept in settings. */
export interface WindowSize {
  w: number
  h: number
}

/** The full app's size until the user resizes it, in points. The window shrinks it to fit a smaller screen. */
export const DEFAULT_EXPANDED: WindowSize = { w: 1100, h: 720 }
/** The smallest the expanded dropdown can be resized to; the Rust side holds the same minimum. */
export const MIN_EXPANDED: WindowSize = { w: 820, h: 520 }

/** The largest stored size kept, in points: larger than any screen, so a corrupt value cannot ask for more. */
export const MAX_EXPANDED = 10000

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

/** A stored expanded size, in whole points, from the minimum up to MAX_EXPANDED; anything malformed is none. */
export function knownExpandedSize(value: unknown): WindowSize | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { w, h } = value as Record<string, unknown>
  if (!positive(w) || !positive(h)) return null
  const fit = (n: number, min: number) => Math.min(Math.max(Math.round(n), min), MAX_EXPANDED)
  return { w: fit(w, MIN_EXPANDED.w), h: fit(h, MIN_EXPANDED.h) }
}

/** What the expanded page asks the window for: the remembered size, else the default. */
export function expandedRequest(stored: WindowSize | null): { width: number; height: number } {
  const size = stored ?? DEFAULT_EXPANDED
  return { width: size.w, height: size.h }
}
