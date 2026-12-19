/**
 * The motion language, in milliseconds: theme.css holds the same numbers as --t-* tokens (a test keeps them
 * equal), so CSS transitions and the motion JS drives (FLIP, the crossfade, the day slide) share one source.
 * - fast: hover, press, a highlight moving between rows.
 * - med: folds, popovers, tokens, the crossfade between sizes.
 * - slow: layout (cards sliding to new places, the day slide, the day marker).
 * - glow: a card that changed since the last refresh, once.
 * - shimmer: one sweep of a loading skeleton, and of the refresh line's streak.
 */
export const MOTION = { fast: 120, med: 200, slow: 280, glow: 900, shimmer: 1600 } as const

/** The one ease-out curve (theme.css --ease). */
export const EASE = 'cubic-bezier(.2,.8,.2,1)'

/** Under reduced motion every change is instant: JS-driven motion checks this, CSS has its own guard. */
export const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Whether `el` can run Web Animations (jsdom cannot). */
export const canAnimate = (el: Element | null | undefined): el is HTMLElement =>
  !!el && typeof (el as HTMLElement).animate === 'function'
