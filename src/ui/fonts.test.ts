import { describe, expect, it, vi } from 'vitest'
import { preloadScriptFont } from './fonts'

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
})
