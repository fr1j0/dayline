import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { MAX_CHIPS, sameTokens, type SavedView, type ViewTokens } from '../rules/filters'
import { isTyping } from './CommandBar'
import { Icon } from './Icon'
import { usePopoverPlacement } from './placement'

export interface ViewChipsProps {
  /** Every saved view, in order; the first six are chips. */
  views: SavedView[]
  /** The current tokens: the applied view's chip says "edited" when they differ from it. */
  tokens: ViewTokens
  appliedViewId: string | null
  defaultViewId: string | null
  onApply(id: string): void
  /** Saves the current tokens into this view. */
  onUpdate(id: string): void
  onRename(id: string, name: string): void
  onDelete(id: string): void
  /** Makes this view the default, or (null) goes back to the built-in one. */
  onMakeDefault(id: string | null): void
  onMove(id: string, dir: -1 | 1): void
  onMoveTo(id: string, index: number): void
}

const DRAG_TYPE = 'text/x-dayline-view'

/** One chip's menu: Make default, Rename, Move left and right, Delete. Arrows move, Esc closes. */
function ChipMenu({ view, isDefault, first, last, onClose, actions }: {
  view: SavedView; isDefault: boolean; first: boolean; last: boolean; onClose(refocus: boolean): void
  actions: { makeDefault(): void; rename(): void; move(dir: -1 | 1): void; remove(): void }
}) {
  const root = useRef<HTMLDivElement>(null)
  // Against its chip: on the chip's start edge, or its end near the window's right.
  usePopoverPlacement(root, true)
  // The first item takes focus when the menu opens, never again on a re-render.
  useEffect(() => { root.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus() }, [])
  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) onClose(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [onClose])
  const run = (fn: () => void) => () => { onClose(false); fn() }
  const onKey = (e: KeyboardEvent) => {
    const items = [...(root.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)') ?? [])]
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(true) }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
    } else if (e.key === 'Tab') onClose(false)
  }
  return (
    <div className="menu vc-menu" role="menu" aria-label={`${view.name} actions`} ref={root} onKeyDown={onKey}>
      <button type="button" role="menuitem" className="menu-item" onClick={run(actions.makeDefault)}>
        <span className="grow">{isDefault ? 'Remove default' : 'Make default'}</span>
      </button>
      <button type="button" role="menuitem" className="menu-item" onClick={run(actions.rename)}><span className="grow">Rename</span></button>
      <button type="button" role="menuitem" className="menu-item" disabled={first} aria-keyshortcuts="Alt+ArrowLeft" onClick={run(() => actions.move(-1))}>
        <span className="grow">Move left</span><kbd aria-hidden="true">⌥←</kbd>
      </button>
      <button type="button" role="menuitem" className="menu-item" disabled={last} aria-keyshortcuts="Alt+ArrowRight" onClick={run(() => actions.move(1))}>
        <span className="grow">Move right</span><kbd aria-hidden="true">⌥→</kbd>
      </button>
      <button type="button" role="menuitem" className="menu-item danger" onClick={run(actions.remove)}><span className="grow">Delete</span></button>
    </div>
  )
}

/**
 * Saved views as one-click chips under the command bar: the default one starred, the applied one pressed
 * (with "edited", Save and Revert when the tokens moved on), each with its menu on right-click or "…".
 * Chips reorder by drag or ⌥← ⌥→; ⌥1 to ⌥9 apply the views in order, chips first.
 */
export function ViewChips(props: ViewChipsProps) {
  const { views, tokens, appliedViewId, defaultViewId } = props
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [dropAt, setDropAt] = useState<number | null>(null)
  const root = useRef<HTMLUListElement>(null)
  const chips = views.slice(0, MAX_CHIPS)

  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || isTyping(e.target)) return
      const n = /^Digit([1-9])$/.exec(e.code)?.[1]
      if (!n) return
      const view = latest.current.views[Number(n) - 1]
      if (!view) return
      e.preventDefault()
      latest.current.onApply(view.id)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const focusChip = (id: string) => requestAnimationFrame(() => {
    root.current?.querySelector<HTMLButtonElement>(`[data-view="${CSS.escape(id)}"]`)?.focus()
  })
  // Stable, so the open menu's listeners are not torn down on each render.
  const menuOpenFor = useRef<string | null>(null)
  menuOpenFor.current = menuFor
  const closeMenu = useCallback((refocus: boolean) => {
    const id = menuOpenFor.current
    setMenuFor(null)
    if (refocus && id) root.current?.querySelector<HTMLButtonElement>(`[data-more="${CSS.escape(id)}"]`)?.focus()
  }, [])
  const startRename = (view: SavedView) => { setDraft(view.name); setRenaming(view.id) }
  const endRename = (save: boolean) => {
    const id = renaming
    if (save && id && draft.trim()) props.onRename(id, draft.trim())
    setRenaming(null)
    if (id) focusChip(id)
  }

  if (chips.length === 0) return null
  return (
    <ul className="vchips" aria-label="Saved views" ref={root} data-cmdbar="">
      {chips.map((view, i) => {
        const applied = view.id === appliedViewId
        const isDefault = view.id === defaultViewId
        const edited = applied && !sameTokens(view, tokens)
        const classes = ['vchip', applied && 'on', edited && 'edited', dropAt === i && 'drop'].filter(Boolean).join(' ')
        return (
          <li
            key={view.id} className={classes} draggable={renaming !== view.id}
            onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, view.id); e.dataTransfer.effectAllowed = 'move' }}
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropAt(i) }}
            onDragLeave={() => setDropAt((d) => (d === i ? null : d))}
            onDrop={(e) => {
              e.preventDefault()
              setDropAt(null)
              const id = e.dataTransfer.getData(DRAG_TYPE)
              if (id && id !== view.id) props.onMoveTo(id, i)
            }}
            onDragEnd={() => setDropAt(null)}
          >
            {renaming === view.id
              ? (
                <input
                  className="vc-name" aria-label={`Rename ${view.name}`} value={draft} autoFocus
                  onChange={(e) => setDraft(e.target.value)} onBlur={() => endRename(true)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); endRename(true) }
                    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endRename(false) }
                  }}
                />
              )
              : (
                <button
                  type="button" className="vc-b" data-view={view.id} aria-pressed={applied}
                  title={`${view.name}${i < 9 ? ` (⌥${i + 1})` : ''}`}
                  onClick={() => props.onApply(view.id)}
                  onContextMenu={(e) => { e.preventDefault(); setMenuFor(view.id) }}
                  onKeyDown={(e) => {
                    if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
                    e.preventDefault()
                    const dir = e.key === 'ArrowLeft' ? -1 : 1
                    // Chips move among the chips: the last one does not swap with a view beyond them.
                    if ((dir === -1 && i === 0) || (dir === 1 && i === chips.length - 1)) return
                    props.onMove(view.id, dir)
                    focusChip(view.id)
                  }}
                >
                  {isDefault && <Icon name="star-fill" size={12} className="vc-star" />}
                  <span className="vc-n">{view.name}</span>
                  {isDefault && <span className="vh">, default</span>}
                </button>
              )}
            {edited && (
              <>
                <span className="vc-ed">edited</span>
                <button type="button" className="vc-act" aria-label={`Save changes to ${view.name}`} onClick={() => props.onUpdate(view.id)}>Save</button>
                <button type="button" className="vc-act" aria-label={`Revert ${view.name}`} onClick={() => props.onApply(view.id)}>Revert</button>
              </>
            )}
            <button
              type="button" className="vc-more" data-more={view.id} aria-label={`More for ${view.name}`} title="More"
              aria-haspopup="menu" aria-expanded={menuFor === view.id}
              onClick={() => setMenuFor(menuFor === view.id ? null : view.id)}
            >
              <Icon name="kebab-horizontal" size={12} />
            </button>
            {menuFor === view.id && (
              <ChipMenu
                view={view} isDefault={isDefault} first={i === 0} last={i === chips.length - 1} onClose={closeMenu}
                actions={{
                  makeDefault: () => props.onMakeDefault(isDefault ? null : view.id),
                  rename: () => startRename(view),
                  move: (dir) => { props.onMove(view.id, dir); focusChip(view.id) },
                  remove: () => props.onDelete(view.id),
                }}
              />
            )}
          </li>
        )
      })}
    </ul>
  )
}
