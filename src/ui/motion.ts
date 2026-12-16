/**
 * The motion language, in milliseconds: theme.css holds the same numbers as --t-* tokens (a test keeps them
 * equal), so CSS transitions and the motion JS drives (FLIP, the open, the day slide) share one source.
 * - fast: hover, press, a highlight moving between rows.
 * - med: folds, popovers, tokens, the crossfade between sizes.
 * - slow: layout (cards sliding to new places, the day slide, the day marker).
 * - open: the dropdown growing from the menu bar; it leaves in `fast`.
 * - glow: a card that changed since the last refresh, once.
 * - spin: the sync icon's one turn per refresh.
 * - turn: one turn of the sync icon's steady spin while a refresh the user asked for runs (linear).
 * - shimmer: one sweep of a loading skeleton.
 */
export const MOTION = { fast: 120, med: 200, slow: 280, open: 180, glow: 900, spin: 600, turn: 900, shimmer: 1600 } as const

/** The one ease-out curve (theme.css --ease). */
export const EASE = 'cubic-bezier(.2,.8,.2,1)'
/** The window's gentler curve, with no overshoot (theme.css --ease-window). */
export const EASE_WINDOW = 'cubic-bezier(.22,1,.36,1)'

/** Under reduced motion every change is instant: JS-driven motion checks this, CSS has its own guard. */
export const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Whether `el` can run Web Animations (jsdom cannot). */
export const canAnimate = (el: Element | null | undefined): el is HTMLElement =>
  !!el && typeof (el as HTMLElement).animate === 'function'
