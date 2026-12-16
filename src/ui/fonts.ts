/** The hello's script font, as CSS names it. */
export const SCRIPT_FONT = '500 1em Caveat'

/**
 * Starts loading Caveat at once. It is only used by the hello, so the browser would otherwise fetch it on
 * first use, after the reveal has already measured the word in the fallback font.
 */
export function preloadScriptFont(fonts: FontFaceSet | undefined = document.fonts): void {
  fonts?.load(SCRIPT_FONT).catch(() => {})
}

/** Runs `then` once fonts still loading have arrived; nothing when none are loading. */
export function afterFontsLoad(then: () => void, fonts: FontFaceSet | undefined = document.fonts): void {
  if (!fonts || fonts.status !== 'loading') return
  void fonts.ready.then(then)
}
