import { useEffect, useRef } from 'react'
import { inCommandBar, isTyping } from './CommandBar'

/**
 * What Esc can close, the bottom one first. Esc closes the topmost that is open, and nothing else. Menus, the command
 * bar and other fields hold the focus while in use and answer their own Esc.
 */
const ORDER = ['window', 'page', 'day', 'card', 'subIssue', 'peek', 'greeting', 'standup'] as const
export type EscapeLayer = typeof ORDER[number]
/** These cover the board, so whatever is under them, a field or a menu included, waits. */
const COVERS: EscapeLayer[] = ['peek', 'standup']
/** These answer last, once whatever has the focus has left the Esc alone. */
const LAST: EscapeLayer[] = ['window', 'page', 'greeting']

interface Open { at: EscapeLayer; run(e: KeyboardEvent): void | false }
/** Every open layer, the topmost first. */
let layers: Open[] = []

export const escapeLayerOpen = (at: EscapeLayer) => layers.some((l) => l.at === at)

const usedByFocus = (e: KeyboardEvent) => isTyping(e.target) || inCommandBar(e.target)
  || document.querySelector('[aria-haspopup][aria-expanded="true"], header.hd [aria-expanded="true"], .app-ft [aria-expanded="true"]') !== null

/** The topmost of these that takes the Esc has it, and it goes no further. */
function give(e: KeyboardEvent, to: Open[]): void {
  if (!to.some((l) => l.run(e) !== false)) return
  e.preventDefault()
  e.stopPropagation()
}
/** On the window, before anything else hears it: a click in the web view leaves a button without focus, so an Esc may come from anywhere. */
function first(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || e.defaultPrevented) return
  const top = layers[0]
  if (COVERS.includes(top.at)) give(e, [top])
  else if (top.at !== 'greeting' && !usedByFocus(e)) give(e, layers.filter((l) => !LAST.includes(l.at)))
}
function last(e: KeyboardEvent): void {
  if (e.key === 'Escape' && !e.defaultPrevented) give(e, layers.filter((l) => LAST.includes(l.at)))
}

function add(layer: Open): () => void {
  if (layers.length === 0) {
    window.addEventListener('keydown', first, true)
    document.addEventListener('keydown', last)
    window.addEventListener('keydown', last)
  }
  // Of two on one level, the one opened last is on top.
  layers = [layer, ...layers].sort((a, b) => ORDER.indexOf(b.at) - ORDER.indexOf(a.at))
  return () => {
    layers = layers.filter((l) => l !== layer)
    if (layers.length > 0) return
    window.removeEventListener('keydown', first, true)
    document.removeEventListener('keydown', last)
    window.removeEventListener('keydown', last)
  }
}

/** Has Esc run this while `open`, unless something above it is open; returning false passes the Esc on to the next one down. */
export function useEscape(at: EscapeLayer, open: boolean, run: (e: KeyboardEvent) => void | false): void {
  const latest = useRef(run)
  useEffect(() => { latest.current = run })
  useEffect(() => (open ? add({ at, run: (e) => latest.current(e) }) : undefined), [at, open])
}
