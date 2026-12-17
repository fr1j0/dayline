/** The hello's script font, as CSS names it. */
export const SCRIPT_FONT = '500 1em Caveat'

/**
 * Starts loading Caveat at once. It is only used by the hello, so the browser would otherwise fetch it on
 * first use, and the word would show in the fallback font first.
 */
export function preloadScriptFont(fonts: FontFaceSet | undefined = document.fonts): void {
  fonts?.load(SCRIPT_FONT).catch(() => {})
}
