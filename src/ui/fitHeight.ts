/**
 * The height the collapsed window asks for: `root`'s laid-out height, with what each capped list
 * (`[data-fit-scroll]`) hides added back, rounded up to a whole point so the last fraction of the footer is not cut.
 *
 * The layout height, not getBoundingClientRect: a transform on the page (any scale motion) changes the drawn box
 * but no layout size, so a fit taken mid-motion would come out short, clipping the footer, and no ResizeObserver
 * would correct it.
 */
export function fitHeight(root: HTMLElement): number {
  const layout = parseFloat(getComputedStyle(root).height)
  const height = Number.isFinite(layout) ? layout : root.offsetHeight
  const hidden = [...root.querySelectorAll<HTMLElement>('[data-fit-scroll]')]
    .reduce((n, s) => n + Math.max(s.scrollHeight - s.clientHeight, 0), 0)
  return Math.ceil(height + hidden)
}
