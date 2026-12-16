import { describe, expect, it, vi } from 'vitest'
import { afterFontsLoad, preloadScriptFont } from './fonts'

const fakeFonts = (status: 'loading' | 'loaded') => {
  let resolve = () => {}
  const ready = new Promise<void>((r) => { resolve = r })
  return { fonts: { status, ready, load: vi.fn(() => Promise.resolve([])) } as unknown as FontFaceSet, resolve }
}

describe('the script font', () => {
  it('starts loading Caveat 500 up front', () => {
    const { fonts } = fakeFonts('loaded')
    preloadScriptFont(fonts)
    expect(fonts.load).toHaveBeenCalledWith('500 1em Caveat')
  })

  it('does nothing where the browser has no font loading API', () => {
    expect(() => preloadScriptFont(undefined)).not.toThrow()
  })

  it('re-runs a measurement once late fonts arrive, and only then', async () => {
    const late = fakeFonts('loading')
    const then = vi.fn()
    afterFontsLoad(then, late.fonts)
    expect(then).not.toHaveBeenCalled()
    late.resolve()
    await late.fonts.ready
    expect(then).toHaveBeenCalledTimes(1)

    const ready = vi.fn()
    afterFontsLoad(ready, fakeFonts('loaded').fonts)
    await Promise.resolve()
    expect(ready).not.toHaveBeenCalled()
  })
})
