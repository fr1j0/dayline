import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { Board, ProjectMeta } from '../domain/types'
import { escBelongsElsewhere } from './escape'
import { CardPeek, type PeekSource } from './panel/CardPeek'

/** The card with this item on the board, or a parent's sub-issue with this item (it has no card of its own). */
export function findPeekSource(board: Board, id: string): PeekSource | null {
  let kid: PeekSource | null = null
  for (const lanes of Object.values(board.cells)) {
    for (const cards of Object.values(lanes)) {
      for (const card of cards) {
        if (card.item.id === id) return { item: card.item, card }
        const child = card.parent?.children.find((c) => c.item.id === id)
        if (child && !kid) kid = { item: child.item, card: null }
      }
    }
  }
  return kid
}

/** What a click on a card may hit and still mean "the card": anything but its own controls and links. */
const CONTROL = 'a, button, input, select, textarea, [role=menuitem]'

/**
 * The detail popover of the collapsed view, on the expanded board: a click on a card (anything marked `data-peek`),
 * or Enter on its focused title, shows it by that card. (The table opens a row's details in place instead.) Its own controls keep their actions. Esc, a
 * press elsewhere or a scroll closes it; Esc puts focus back on the card's title and never reaches the window.
 * Render it last inside the content area, which must be positioned.
 */
export function ExpandedPeek({ area, board, projects, onOpen, loadDescription }: {
  area: RefObject<HTMLElement | null>
  board: Board
  projects: readonly ProjectMeta[]
  onOpen(url: string): void
  loadDescription?(id: string): Promise<string | null>
}) {
  const host = useRef<HTMLDivElement>(null)
  const [peek, setPeek] = useState<{ id: string; cardTop: number; cardBottom: number; left: number } | null>(null)
  const anchor = useRef<HTMLElement | null>(null)

  const show = useCallback((id: string, el: HTMLElement) => {
    const box = host.current?.getBoundingClientRect()
    if (!box) return
    const r = el.getBoundingClientRect()
    const width = Math.min(300, box.width - 16)
    anchor.current = el
    setPeek({
      id, cardTop: r.top - box.top, cardBottom: r.bottom - box.top,
      left: Math.max(8, Math.min(r.left - box.left + 12, box.width - width - 8)),
    })
  }, [])
  const close = useCallback((refocus: boolean) => {
    setPeek(null)
    if (refocus) anchor.current?.querySelector<HTMLElement>('[data-card]')?.focus({ preventScroll: true })
  }, [])

  // A click on a card or row: on the open one it closes, on another it moves there.
  const latest = useRef(peek)
  latest.current = peek
  useEffect(() => {
    const el = area.current
    if (!el) return
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element | null
      const card = t?.closest<HTMLElement>('[data-peek]')
      if (!t || !card || !el.contains(card) || t.closest('.ydp')) return
      const ctl = t.closest(CONTROL)
      if (ctl && card.contains(ctl) && !ctl.matches('[data-card]')) return
      if (window.getSelection()?.toString()) return
      const id = card.dataset.peek!
      if (latest.current?.id === id) close(false)
      else show(id, card)
    }
    el.addEventListener('click', onClick)
    return () => el.removeEventListener('click', onClick)
  }, [area, show, close])

  useEffect(() => {
    if (!peek) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || escBelongsElsewhere(e)) return
      e.preventDefault()
      e.stopPropagation()
      close(true)
    }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element | null
      if (t?.closest('.ydp') || (t && anchor.current?.contains(t))) return
      setPeek(null)
    }
    // A scroll in the content (a column, the table; also the one a click on a half-hidden card starts, as its title
    // takes focus) carries the popover with its card, until the card leaves the content's view: then it closes.
    const onScroll = () => {
      const el = anchor.current
      const box = host.current?.getBoundingClientRect()
      if (!el?.isConnected || !box) { setPeek(null); return }
      const r = el.getBoundingClientRect()
      if (r.bottom <= box.top || r.top >= box.bottom) { setPeek(null); return }
      show(peek.id, el)
    }
    const el = area.current
    window.addEventListener('keydown', onKey, true)
    document.addEventListener('mousedown', onDown, true)
    el?.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.removeEventListener('mousedown', onDown, true)
      el?.removeEventListener('scroll', onScroll, true)
    }
  }, [peek, close, area, show])

  const source = useMemo(() => (peek ? findPeekSource(board, peek.id) : null), [peek, board])
  // "Updated 2h ago" is as of the opening, not of each render.
  const now = useMemo(() => new Date(), [peek?.id])
  // The card gone (a refresh, a filter): nothing to point at.
  useEffect(() => { if (peek && !source) setPeek(null) }, [peek, source])

  return (
    <div className="yd yd-host" ref={host}>
      {peek && source && (
        <CardPeek
          source={source} projects={projects} now={now} cardTop={peek.cardTop} cardBottom={peek.cardBottom}
          left={peek.left} onOpen={onOpen} onClose={() => close(true)} loadDescription={loadDescription}
        />
      )}
    </div>
  )
}
