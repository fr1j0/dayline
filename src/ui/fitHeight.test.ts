import { afterEach, describe, expect, it, vi } from 'vitest'
import { fitHeight } from './fitHeight'

/** A root laid out `height` tall, drawn at `scale` (the open motion scales it from .97). */
function root(height: number, scale = 1, scrollers: { scroll: number; client: number }[] = []): HTMLElement {
  const el = document.createElement('div')
  el.style.height = `${height}px`
  el.getBoundingClientRect = () => ({ height: height * scale }) as DOMRect
  for (const s of scrollers) {
    const list = el.appendChild(document.createElement('div'))
    list.setAttribute('data-fit-scroll', '')
    Object.defineProperty(list, 'scrollHeight', { value: s.scroll })
    Object.defineProperty(list, 'clientHeight', { value: s.client })
  }
  document.body.appendChild(el)
  return el
}

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks() })

describe('fitHeight', () => {
  it('asks for the content height, padding and footer included, rounded up to a whole point', () => {
    expect(fitHeight(root(311.4))).toBe(312)
  })

  it('measures the layout height, not the drawn one, while the open motion scales the page', () => {
    // At scale .97 the drawn box is 9px short: asking for it clipped the footer.
    expect(fitHeight(root(300, 0.97))).toBe(300)
  })

  it('adds back what a capped list hides, so the window asks for the whole', () => {
    expect(fitHeight(root(400, 1, [{ scroll: 260, client: 200 }, { scroll: 100, client: 100 }]))).toBe(460)
  })
})
