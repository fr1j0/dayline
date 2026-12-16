/** A window size in points, as kept in settings. */
export interface WindowSize {
  w: number
  h: number
}

/** The full app's size until the user resizes it, in points. The window shrinks it to fit a smaller screen. */
export const DEFAULT_EXPANDED: WindowSize = { w: 1100, h: 720 }
/** The smallest the expanded dropdown can be resized to; the Rust side holds the same minimum. */
export const MIN_EXPANDED: WindowSize = { w: 820, h: 520 }

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

/** A stored expanded size, in whole points and at least the minimum; anything malformed is none. */
export function knownExpandedSize(value: unknown): WindowSize | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { w, h } = value as Record<string, unknown>
  if (!positive(w) || !positive(h)) return null
  return { w: Math.max(Math.round(w), MIN_EXPANDED.w), h: Math.max(Math.round(h), MIN_EXPANDED.h) }
}

/** What the expanded page asks the window for: the remembered size, else the default. */
export function expandedRequest(stored: WindowSize | null): { width: number; height: number } {
  const size = stored ?? DEFAULT_EXPANDED
  return { width: size.w, height: size.h }
}
