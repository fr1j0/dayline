/**
 * The height the collapsed window asks for: `root`'s laid-out height, with what each capped list
 * (`[data-fit-scroll]`) hides added back, rounded up to a whole point so the last fraction of the footer is not cut.
 *
 * The layout height, not getBoundingClientRect: the open motion scales the page from .97, and a fit asked for
 * mid-motion (a refresh landing as the dropdown opens) measured the drawn box, 3% short, clipping the footer until
 * the next resize. A transform changes no layout size, so no ResizeObserver corrected it.
 */
export function fitHeight(root: HTMLElement): number {
  const layout = parseFloat(getComputedStyle(root).height)
  const height = Number.isFinite(layout) ? layout : root.offsetHeight
  const hidden = [...root.querySelectorAll<HTMLElement>('[data-fit-scroll]')]
    .reduce((n, s) => n + Math.max(s.scrollHeight - s.clientHeight, 0), 0)
  return Math.ceil(height + hidden)
}
