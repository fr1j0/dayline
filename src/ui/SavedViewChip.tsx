import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { FILTER_KEYS, FILTER_LABEL, viewDiff, type FilterKey, type SavedView, type ViewTokens } from '../rules/filters'
import type { BarProject } from './CommandBar'
import { FILTER_ICON } from './CommandBar'
import { Icon } from './Icon'
import { placePopover } from './placement'

/** The pointer rests this long on the chip before its panel opens, so crossing it on the way to the input opens nothing. */
export const OPEN_DELAY = 150
/** And the panel stays this long after the pointer leaves both, so a slip on the way into it does not close it. */
export const CLOSE_DELAY = 200

export interface ViewActions {
  onApply(id: string | null): void
  onUpdate(id: string): void
  onRename(id: string, name: string): void
  onDelete(id: string): void
  onMakeDefault(id: string | null): void
  onMove(id: string, dir: -1 | 1): void
}

export interface SavedViewChipProps extends ViewActions {
  /** The applied view. */
  view: SavedView
  /** Every saved view, in order: their ⌥ keys follow it. */
  views: SavedView[]
  tokens: ViewTokens
  projects: BarProject[]
  defaultViewId: string | null
  /** Taking a filter off from the panel. */
  onTokens(tokens: ViewTokens): void
  /** Starts the bar's naming prompt, to keep the edited tokens as a new view. */
  onSaveAsNew(): void
  onOpenChange?(open: boolean): void
  /** Each change closes the panel: the bar bumps it when it opens its own suggestions. */
  closeSignal?: number
  /** Where the panel is drawn: outside the tokens, which clip what overflows them. Absent, next to the chip. */
  host?: HTMLElement | null
  /** The panel does not open: the bar is naming a view. */
  disabled?: boolean
}

/** One view's menu in the panel: Make default, Rename, Move up and down, Delete. Arrows move, Esc closes. */
function ViewMenu({ view, isDefault, first, last, onClose, actions }: {
  view: SavedView; isDefault: boolean; first: boolean; last: boolean; onClose(refocus: boolean): void
  actions: { makeDefault(): void; rename(): void; move(dir: -1 | 1): void; remove(): void }
}) {
  const root = useRef<HTMLDivElement>(null)
  // Fixed over the panel, which scrolls and would clip it: under its ···, end edges aligned, or above it when the
  // window ends first (the last views of a short window).
  const [up, setUp] = useState(false)
  useLayoutEffect(() => {
    const el = root.current
    const more = el?.previousElementSibling
    if (!el || !more) return
    const size = el.getBoundingClientRect()
    const at = placePopover(
      more.getBoundingClientRect(), { width: size.width, height: size.height },
      { width: window.innerWidth, height: window.innerHeight }, { gap: 4 },
    )
    Object.assign(el.style, { left: `${at.left}px`, top: `${at.top}px`, maxHeight: at.maxHeight === null ? '' : `${at.maxHeight}px` })
    setUp(at.y === 'above')
  }, [])
  // The first item takes focus when the menu opens, never again on a re-render.
  useEffect(() => { root.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus() }, [])
  const run = (fn: () => void, refocus = false) => () => { onClose(refocus); fn() }
  const onKey = (e: KeyboardEvent) => {
    const items = [...(root.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)') ?? [])]
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(true) }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
    } else if (e.key === 'Tab') onClose(false)
  }
  // Default and the moves keep the row: focus goes back to its ···. Rename focuses its box; Delete leaves it to the panel.
  const item = (label: string, fn: () => void, disabled = false, danger = false, refocus = false) => (
    <button type="button" role="menuitem" className={danger ? 'menu-item danger' : 'menu-item'} disabled={disabled} onClick={run(fn, refocus)}>
      <span className="grow">{label}</span>
    </button>
  )
  return (
    <div className={up ? 'menu svc-menu up' : 'menu svc-menu'} role="menu" aria-label={`${view.name} actions`} ref={root} onKeyDown={onKey}>
      {item(isDefault ? 'Remove default' : 'Make default', actions.makeDefault, false, false, true)}
      {item('Rename', actions.rename)}
      {item('Move up', () => actions.move(-1), first, false, true)}
      {item('Move down', () => actions.move(1), last, false, true)}
      {item('Delete', actions.remove, false, true)}
    </div>
  )
}

/**
 * The applied saved view as one chip in the command bar: a filled star, its name and a dot when its filters have moved
 * on. Resting the pointer on it (or a click, Enter or Space) opens a panel with the view's filters, Save, Save as new
 * and Revert when it is edited, and the other views to switch to, each with its menu.
 */
export function SavedViewChip(props: SavedViewChipProps) {
  const { view, views, tokens, projects, defaultViewId, onOpenChange } = props
  const [open, setOpen] = useState(false)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const chip = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const pinned = useRef(false)
  // Focus is somewhere in the panel: when the control holding it goes away, the panel takes it, not the page.
  const focusIn = useRef(false)
  // After this render: focus this view's ···, or the panel's first control when opened from the keyboard.
  const focusNext = useRef<{ more: string } | 'first' | null>(null)
  const openTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const panelId = useId()
  const diff = viewDiff(view, tokens)

  const setShown = useCallback((next: boolean) => {
    clearTimeout(openTimer.current)
    clearTimeout(closeTimer.current)
    if (!next) { pinned.current = false; focusIn.current = false; setMenuFor(null); setRenaming(null) }
    setOpen((was) => {
      if (was !== next) onOpenChange?.(next)
      return next
    })
  }, [onOpenChange])
  useEffect(() => () => { clearTimeout(openTimer.current); clearTimeout(closeTimer.current) }, [])

  // The bar's suggestions opening closes the panel; the first value is where it starts, not a change.
  const signal = useRef(props.closeSignal)
  useEffect(() => {
    if (signal.current !== props.closeSignal) setShown(false)
    signal.current = props.closeSignal
  }, [props.closeSignal, setShown])

  // A press outside the chip and the panel closes it.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!chip.current?.contains(t) && !pop.current?.contains(t)) setShown(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open, setShown])

  // Focus going anywhere but the chip and the panel (Tab out of both) closes it.
  useEffect(() => {
    if (!open) return
    const onFocus = (e: FocusEvent) => {
      const t = e.target as Node
      const inPanel = !!pop.current?.contains(t)
      focusIn.current = inPanel
      if (!inPanel && !chip.current?.contains(t)) setShown(false)
    }
    document.addEventListener('focusin', onFocus)
    return () => document.removeEventListener('focusin', onFocus)
  }, [open, setShown])

  // Focus that the panel should hold after this render: a view's ···, its first control, or itself when the control
  // that had it went away (a filter taken off, a view deleted), so Esc still reaches it and not the window.
  useLayoutEffect(() => {
    const el = pop.current
    if (!open || !el) return
    const want = focusNext.current
    focusNext.current = null
    if (want === 'first') el.querySelector<HTMLElement>('button, input')?.focus()
    else if (want) el.querySelector<HTMLElement>(`[data-more="${CSS.escape(want.more)}"]`)?.focus()
    if (focusIn.current && (document.activeElement === null || document.activeElement === document.body)) el.focus()
  })

  // Under the chip, or over it without room below, kept inside the window; re-placed when the window resizes.
  const [, setResized] = useState(0)
  useEffect(() => {
    if (!open) return
    const onResize = () => setResized((n) => n + 1)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [open])
  useLayoutEffect(() => {
    const el = pop.current
    const anchor = chip.current?.parentElement
    if (!open || !el || !anchor) return
    // Measured at its full height: a cap left from the last render would make it look as if it fits.
    el.style.maxHeight = ''
    const at = placePopover(
      anchor.getBoundingClientRect(), { width: el.offsetWidth, height: el.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight }, { gap: 8 },
    )
    Object.assign(el.style, { left: `${at.left}px`, top: `${at.top}px`, maxHeight: at.maxHeight === null ? '' : `${at.maxHeight}px` })
  })

  const enter = () => {
    clearTimeout(closeTimer.current)
    if (!open && !props.disabled) openTimer.current = setTimeout(() => setShown(true), OPEN_DELAY)
  }
  const leave = () => {
    clearTimeout(openTimer.current)
    if (open && !pinned.current && menuFor === null && renaming === null) {
      closeTimer.current = setTimeout(() => setShown(false), CLOSE_DELAY)
    }
  }
  // A click on a panel the pointer opened pins it; one on a pinned panel closes it.
  const toggle = (fromKey: boolean) => {
    if (props.disabled) return
    if (open && !pinned.current) { pinned.current = true; return }
    if (open) { setShown(false); return }
    pinned.current = true
    if (fromKey) focusNext.current = 'first'
    setShown(true)
  }
  const closeToChip = () => { setShown(false); chip.current?.focus() }

  const remove = (label: string, fn: () => void) => (
    <button type="button" className="tok-x" aria-label={`Remove ${label}`} onClick={fn}><Icon name="x" size={12} /></button>
  )
  const project = projects.find((p) => p.id === tokens.project) ?? null
  const shown: FilterKey[] = FILTER_KEYS.filter((f) => tokens.filters.includes(f))
  const others = views.map((v, i) => ({ v, i })).filter(({ v }) => v.id !== view.id)
  const endRename = (save: boolean) => {
    const id = renaming
    if (save && id && draft.trim()) props.onRename(id, draft.trim())
    if (id) focusNext.current = { more: id }
    setRenaming(null)
  }

  const renameBox = (v: SavedView) => (
    <input
      className="svc-name" aria-label={`Rename ${v.name}`} value={draft} autoFocus
      onChange={(e) => setDraft(e.target.value)} onBlur={() => endRename(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); endRename(true) }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endRename(false) }
      }}
    />
  )
  // A view's ··· and its menu: for each view to switch to, and for the applied view at the panel's top.
  const more = (v: SavedView, i: number) => (
    <>
      <button
        type="button" className="svc-more" aria-label={`More for ${v.name}`} aria-haspopup="menu" data-more={v.id}
        aria-expanded={menuFor === v.id} onClick={() => setMenuFor(menuFor === v.id ? null : v.id)}
      >
        <Icon name="kebab-horizontal" size={14} />
      </button>
      {menuFor === v.id && (
        <ViewMenu
          view={v} isDefault={v.id === defaultViewId} first={i === 0} last={i === views.length - 1}
          onClose={(refocus) => {
            setMenuFor(null)
            if (refocus) {
              focusNext.current = { more: v.id }
              pop.current?.querySelector<HTMLElement>(`[data-more="${CSS.escape(v.id)}"]`)?.focus()
            }
          }}
          actions={{
            makeDefault: () => props.onMakeDefault(v.id === defaultViewId ? null : v.id),
            rename: () => { setDraft(v.name); setRenaming(v.id) },
            move: (dir) => props.onMove(v.id, dir),
            remove: () => props.onDelete(v.id),
          }}
        />
      )}
    </>
  )
  const at = views.findIndex((v) => v.id === view.id)

  const panel: ReactNode = open && (
    <div
      className="menu svc-pop" role="dialog" id={panelId} aria-label={view.name} ref={pop} data-cmdbar="" tabIndex={-1}
      onMouseEnter={enter} onMouseLeave={leave}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && menuFor === null && renaming === null) { e.preventDefault(); e.stopPropagation(); closeToChip() }
      }}
    >
      <div className="svc-h svc-top">
        {renaming === view.id ? renameBox(view) : <span className="grow">Filters in this view</span>}
        {diff.edited && <span className="svc-ed">Edited</span>}
        {more(view, at)}
      </div>
      <div className="svc-fs">
        {project && (
          <span className={diff.project ? 'tok added' : 'tok'}>
            <span className={`pm c${project.colorIndex % 6}`} aria-hidden="true" />{project.title}
            {remove(project.title, () => props.onTokens({ ...tokens, project: null }))}
          </span>
        )}
        {shown.map((f) => (
          <span key={f} className={diff.added.includes(f) ? 'tok added' : 'tok'}>
            <Icon name={FILTER_ICON[f]} size={12} />{FILTER_LABEL[f]}
            {remove(FILTER_LABEL[f], () => props.onTokens({ ...tokens, filters: tokens.filters.filter((x) => x !== f) }))}
          </span>
        ))}
      </div>
      {diff.edited && (
        <div className="svc-acts">
          <button type="button" className="svc-act main" onClick={() => { props.onUpdate(view.id); closeToChip() }}>
            <Icon name="check" size={12} />Save changes
          </button>
          <button type="button" className="svc-act" data-act="new" onClick={() => { setShown(false); props.onSaveAsNew() }}>
            <Icon name="plus" size={12} />Save as new view
          </button>
          <button type="button" className="svc-act" onClick={() => { props.onApply(view.id); closeToChip() }}>Revert</button>
        </div>
      )}
      {others.length > 0 && (
        <>
          <div className="svc-sep" />
          <div className="svc-h"><span className="grow">Switch to</span></div>
          <ul className="svc-list">
            {others.map(({ v, i }) => (
              <li key={v.id} className="svc-row">
                {renaming === v.id
                  ? renameBox(v)
                  : (
                    <button type="button" className="svc-go" onClick={() => { props.onApply(v.id); closeToChip() }}>
                      <Icon name="star" size={14} />
                      <span className="grow">{v.name}</span>
                      {v.id === defaultViewId && <span className="svc-def">Default</span>}
                      {i < 9 && <kbd aria-hidden="true">⌥{i + 1}</kbd>}
                    </button>
                  )}
                {more(v, i)}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )

  return (
    <span className="tok saved svc-wrap" data-flip="saved">
      <button
        ref={chip} type="button" className="svc" aria-label={`${view.name}, saved view`} aria-haspopup="dialog"
        aria-expanded={open} aria-controls={open ? panelId : undefined}
        onMouseEnter={enter} onMouseLeave={leave} onClick={() => toggle(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(true) }
          else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); closeToChip() }
        }}
      >
        <Icon name="star-fill" size={12} />
        <span className="svc-n">{view.name}</span>
        {diff.edited && <span className="svc-dot" aria-hidden="true" />}
        <Icon name="chevron-down" size={12} className="svc-chev" />
      </button>
      <button type="button" className="tok-x" aria-label={`Remove view ${view.name}`} onClick={() => props.onApply(null)}>
        <Icon name="x" size={12} />
      </button>
      {panel && (props.host ? createPortal(panel, props.host) : panel)}
    </span>
  )
}
