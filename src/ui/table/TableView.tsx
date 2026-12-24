import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Board, Card, ChecksState, Lane, ParentSummary, Person, ProjectValues, PullSignal, WorkItem } from '../../domain/types'
import type { CardSize } from '../../rules/cardSize'
import { statusTone } from '../../rules/statusTone'
import { isHighPriority } from '../../rules/note'
import { NO_CHANGES, type CardChange, type CardChanges } from '../../rules/changed'
import { chooseValues } from '../../rules/projectChoice'
import { cardValues } from '../../rules/signal'
import { dateOf, dueSignal } from '../../rules/time'
import { laneName, stepFocus } from '../board/BoardView'
import { DimNote } from '../board/Card'
import { arrived, changedPart, ChangeTag } from '../ChangeTag'
import { Collapse, FOLD_MS, FoldRows } from '../Collapse'
import { NumberLink } from '../NumberLink'
import { Icon, type OcticonName } from '../Icon'
import { usePopoverPlacement } from '../placement'
import { useScrollFade } from '../useScrollFade'
import { useEscape } from '../escape'
import { RowDetail } from './RowDetail'
import { DEFAULT_SETTINGS } from '../../state/settings'

export type ColumnId = 'title' | 'project' | 'status' | 'size' | 'priority' | 'target' | 'prs' | 'checks' | 'updated'
/** The table's columns, each with the icon the Columns menu shows it by. */
export const COLUMNS: { id: ColumnId; label: string; icon: OcticonName }[] = [
  { id: 'title', label: 'Title', icon: 'typography' },
  { id: 'project', label: 'Project', icon: 'project' },
  { id: 'status', label: 'Status', icon: 'issue-opened' },
  { id: 'size', label: 'Size', icon: 'stack' },
  { id: 'priority', label: 'Priority', icon: 'arrow-up' },
  { id: 'target', label: 'Target date', icon: 'calendar' },
  { id: 'prs', label: 'Pull request', icon: 'git-pull-request' },
  { id: 'checks', label: 'Checks', icon: 'check-circle' },
  { id: 'updated', label: 'Updated', icon: 'history' },
]

const GROUPS: Lane[] = ['progress', 'next', 'done']
const FOLDED_KIDS = 3
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const REVIEW_STATUS: Record<Lane, string> = { next: 'Review requested', progress: 'Re-review requested', done: 'Reviewed' }
const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL']
const PRIORITY_ORDER = ['urgent', 'critical', 'highest', 'high', 'medium', 'low', 'lowest']
/** Project priority options read as high when they lead the usual scales. */

/** "Fri 19 Dec" */
function dayLabel(d: Date): string {
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** One table row's facts, for a card or for a parent's sub-issue. */
interface RowData {
  key: string; item: WorkItem; lane: Lane; values: ProjectValues | null; project: string | null
  /** The lane its status means on its own: the status chip's colour, the same in every group. */
  statusLane: Lane | null
  isBug: boolean; review: boolean; from: string | null
  /** Who asked for the review, for the avatar beside "From …". */
  requester: Person | null
  /** A browsed day's de-emphasis, from the card; a sub-issue follows its parent. */
  dim: Card['dim']
}

function cardRow(card: Card): RowData {
  return {
    key: card.key, item: card.item, lane: card.lane, statusLane: card.statusLane ?? null, values: cardValues(card),
    project: card.project?.title ?? null,
    isBug: card.isBug, review: card.row === 'reviews', from: card.signal?.kind === 'from' ? card.signal.text : null,
    requester: card.row === 'reviews' ? card.item.people[0] ?? null : null, dim: card.dim,
  }
}

/** A sub-issue reads its entry in the parent's project first, else its own most recent one. */
function childRow(card: Card, child: ParentSummary['children'][number], titles: Map<string, string>): RowData {
  const { item } = child
  const values = item.projectValues.find((v) => v.projectId === card.project?.id) ?? chooseValues(item, null).values
  return {
    key: `${card.key}/${item.id}`, item, lane: child.lane, statusLane: child.statusLane ?? null, values,
    project: values ? titles.get(values.projectId) ?? null : null,
    isBug: false, review: false, from: null, requester: null, dim: card.dim,
  }
}

/**
 * The pulls a row lists: the item itself for a pull request; else its open pulls, failing first, or failing
 * that, its merged one.
 */
function rowPulls(item: WorkItem): PullSignal[] {
  if (item.kind === 'pr') {
    return [item.pulls.find((p) => p.number === item.number)
      ?? { number: item.number, url: item.url, state: item.state, isDraft: false, checks: 'none', reviewDecision: null }]
  }
  const open = item.pulls.filter((p) => p.state === 'open')
  if (open.length > 0) return [...open.filter((p) => p.checks === 'fail'), ...open.filter((p) => p.checks !== 'fail')]
  const merged = item.pulls.find((p) => p.state === 'merged')
  return merged ? [merged] : []
}
/** Pull requests listed in a cell before "+N". */
const SHOWN_PULLS = 2
const CHECKS_RANK: Record<ChecksState, number | null> = { fail: 0, pending: 1, pass: 2, none: null }
const checksOf = (p: PullSignal): ChecksState => (p.state === 'open' ? p.checks : 'none')

const sizeText = (v: ProjectValues | null): string | null =>
  v?.size !== null && v?.size !== undefined && v.size !== '' ? String(v.size) : v?.estimate != null ? String(v.estimate) : null

// Sorting -----------------------------------------------------------------------------------------

type SortKey = string | number | null
type Sort = { column: ColumnId; dir: 'asc' | 'desc' } | null

function rankOf(text: string, order: string[]): SortKey {
  const i = order.indexOf(text.toLowerCase())
  return i >= 0 ? i : 100 + text.toLowerCase().charCodeAt(0)
}

function sortKey(row: RowData, column: ColumnId): SortKey {
  const v = row.values
  switch (column) {
    case 'title': return row.item.title.toLowerCase()
    case 'project': return row.project?.toLowerCase() ?? null
    case 'status': return (row.review ? REVIEW_STATUS[row.lane] : v?.status?.option)?.toLowerCase() ?? null
    case 'size': {
      const s = sizeText(v)
      if (s === null) return null
      return Number.isFinite(Number(s)) ? Number(s) : rankOf(s.toUpperCase(), SIZE_ORDER.map((x) => x.toLowerCase()))
    }
    case 'priority': return v?.priority ? rankOf(v.priority, PRIORITY_ORDER) : null
    case 'target': return v?.targetDate ?? null
    case 'prs': return rowPulls(row.item)[0]?.number ?? null
    case 'checks': {
      const pulls = rowPulls(row.item)
      return pulls.length > 0 ? CHECKS_RANK[checksOf(pulls[0])] : null
    }
    case 'updated': return row.item.updatedAt
    default: {
      const _exhaustive: never = column
      return _exhaustive
    }
  }
}

/** Missing values sit last in both directions. */
function compare(a: RowData, b: RowData, sort: NonNullable<Sort>): number {
  const ka = sortKey(a, sort.column)
  const kb = sortKey(b, sort.column)
  if (ka === null || kb === null) return ka === kb ? 0 : ka === null ? 1 : -1
  const c = ka < kb ? -1 : ka > kb ? 1 : 0
  return sort.dir === 'asc' ? c : -c
}

// Cells -------------------------------------------------------------------------------------------

const DASH = <span className="fa">—</span>

function rowIcon(row: RowData, isParent: boolean): { name: OcticonName; tone: string } {
  if (row.review) return { name: 'eye', tone: 'i-rv' }
  if (row.isBug) return { name: 'bug', tone: 'i-bad' }
  if (isParent) return { name: 'issue-tracks', tone: 'i-ac' }
  if (row.item.kind === 'pr') return row.lane === 'done' ? { name: 'git-merge', tone: 'i-mrg' } : { name: 'git-pull-request', tone: 'i-ok' }
  return row.lane === 'done' ? { name: 'issue-closed', tone: 'i-mrg' } : { name: 'issue-opened', tone: 'i-ok' }
}

function StatusCell({ row, change }: { row: RowData; change?: CardChange }) {
  if (row.review) return <span className="pl review">{REVIEW_STATUS[row.lane]}</span>
  const option = row.values?.status?.option
  if (!option) return <span className="fa">No status</span>
  // By its value, never by the group it sits in: the same status reads the same here as on a board card.
  return <span className={`pl ${statusTone(option, row.statusLane ?? row.lane)}${changedPart(change, 'status')}`}>{option}</span>
}

function TargetCell({ row, today }: { row: RowData; today: Date }) {
  const date = row.values?.targetDate
  if (!date) return DASH
  const due = row.lane === 'done' ? null : dueSignal(date, today)
  if (due?.kind === 'overdue') {
    return <span className="dt over"><Icon name="alert" size={12} />Overdue {due.days} {due.days === 1 ? 'day' : 'days'}</span>
  }
  if (due?.kind === 'due_soon') return <span className="dt soon"><Icon name="calendar" size={12} />{dayLabel(dateOf(date))}</span>
  return <span className="dt">{dayLabel(dateOf(date))}</span>
}

/** The Pull request column: each pull's icon and number, one per line, two at most, then "+N". */
/** Its pull requests' numbers, each opening its own on GitHub; the click goes no further, so the row stays as it is. */
function PullsCell({ row, onOpen }: { row: RowData; onOpen?(url: string): void }) {
  const pulls = rowPulls(row.item)
  if (pulls.length === 0) return DASH
  const more = pulls.length - SHOWN_PULLS
  return (
    <span className="pr-lines">
      {pulls.slice(0, SHOWN_PULLS).map((p) => (
        <span key={p.number} className="pr-line">
          <Icon name={p.state === 'merged' ? 'git-merge' : 'git-pull-request'} size={12} className={p.state === 'merged' ? 'i-mrg' : 'i-ok'} />
          <button
            type="button" className="pr-n pr-link" aria-label={`Open #${p.number} on GitHub`}
            onClick={(e) => { e.stopPropagation(); onOpen?.(p.url) }}
          >
            #{p.number}
          </button>
        </span>
      ))}
      {more > 0 && <span className="pr-line pr-more">+{more}</span>}
    </span>
  )
}

const CHECKS_PILL: Record<Exclude<ChecksState, 'none'>, { text: string; tone: string; icon: OcticonName }> = {
  fail: { text: 'Failing', tone: 'bad', icon: 'x-circle' },
  pending: { text: 'Running', tone: 'due', icon: 'clock' },
  pass: { text: 'Passing', tone: 'ok', icon: 'check' },
}

/**
 * The Checks column: a quiet pill per listed pull, on the same line as its number, an empty line where a pull
 * has none; then, on its own line, who asked for the review. Nothing to say leaves the cell empty.
 */
function ChecksCell({ row, change }: { row: RowData; change?: CardChange }) {
  const pulls = rowPulls(row.item).slice(0, SHOWN_PULLS)
  const checks = pulls.map(checksOf)
  const anyChecks = checks.some((c) => c !== 'none')
  if (!anyChecks && !row.from) return null
  return (
    <span className="pr-lines">
      {anyChecks && checks.map((c, i) => {
        if (c === 'none') return <span key={i} className="pr-line" />
        const pill = CHECKS_PILL[c]
        return <span key={i} className="pr-line"><span className={`ck ${pill.tone}${changedPart(change, `checks:${pulls[i].number}`)}`}><Icon name={pill.icon} size={12} />{pill.text}</span></span>
      })}
      {row.from && (
        <span className="pr-line pr-from">
          {row.requester && (
            <img
              className="av" src={row.requester.avatarUrl} alt="" width={16} height={16} referrerPolicy="no-referrer"
              onError={(e) => { e.currentTarget.hidden = true }}
            />
          )}
          {row.from}
        </span>
      )}
    </span>
  )
}

function Cell({ column, row, today, onOpen, change }: {
  column: Exclude<ColumnId, 'title'>; row: RowData; today: Date; onOpen?(url: string): void; change?: CardChange
}) {
  const v = row.values
  switch (column) {
    case 'project': return row.project ?? <span className="fa">No project</span>
    case 'status': return <StatusCell row={row} change={change} />
    case 'size': return sizeText(v) ?? DASH
    case 'priority': {
      if (!v?.priority) return DASH
      return <span className={isHighPriority(v.priority) ? 'pri hi' : 'pri'}>{v.priority}</span>
    }
    case 'target': return <TargetCell row={row} today={today} />
    case 'prs': return <PullsCell row={row} onOpen={onOpen} />
    case 'checks': return <ChecksCell row={row} change={change} />
    case 'updated': return dayLabel(new Date(row.item.updatedAt))
    default: {
      const _exhaustive: never = column
      return _exhaustive
    }
  }
}

// Columns menu ------------------------------------------------------------------------------------

/** The columns a fresh install hides; Reset to default brings these back. */
const DEFAULT_HIDDEN = DEFAULT_SETTINGS.tableHiddenColumns

/**
 * The Columns menu: a heading with how many columns show, then each column by its icon and name with a switch
 * (Title is always shown: a lock in place of its switch), then Reset to default. Every row keeps its place.
 */
function ColumnsMenu({ hidden, onChange }: { hidden: string[]; onChange(cols: string[]): void }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  usePopoverPlacement(list, open)

  const close = (refocus: boolean) => { setOpen(false); if (refocus) button.current?.focus() }
  const toggle = (id: ColumnId) =>
    onChange(hidden.includes(id) ? hidden.filter((c) => c !== id) : [...hidden, id])
  const isShown = (id: ColumnId) => id === 'title' || !hidden.includes(id)
  const shownCount = COLUMNS.filter((c) => isShown(c.id)).length
  const atDefault = COLUMNS.every((c) => isShown(c.id) === (c.id === 'title' || !DEFAULT_HIDDEN.includes(c.id)))

  useEffect(() => {
    if (!open) return
    list.current?.querySelector<HTMLElement>('[role=menuitemcheckbox]:not([aria-disabled=true])')?.focus()
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) close(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const onMenuKey = (e: ReactKeyboardEvent) => {
    const items = [...(list.current?.querySelectorAll<HTMLElement>('[role^=menuitem]') ?? [])]
    const at = items.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape') { e.preventDefault(); close(true) }
    else if (e.key === 'Tab') close(false) // focus moves on to the next control as usual
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(at + 1, items.length - 1)]?.focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[Math.max(at - 1, 0)]?.focus() }
  }

  return (
    <div className="filter" ref={root}>
      <button
        ref={button} type="button" className="ib" aria-label="Columns" title="Columns" aria-haspopup="menu"
        aria-expanded={open} onClick={() => (open ? close(false) : setOpen(true))}
      >
        <Icon name="sliders" />
      </button>
      {open && (
        <div className="menu cols-menu" role="menu" aria-label="Columns" ref={list} onKeyDown={onMenuKey}>
          <div className="cols-h" aria-hidden="true">
            <span className="cols-t">Columns</span>
            <span className="cols-n">{shownCount} of {COLUMNS.length} shown</span>
          </div>
          {COLUMNS.map((c) => {
            const fixed = c.id === 'title'
            const shown = isShown(c.id)
            return (
              <button
                key={c.id} type="button" role="menuitemcheckbox" aria-checked={shown} aria-disabled={fixed || undefined}
                title={fixed ? 'Always shown' : undefined}
                className={shown ? 'menu-item col-row' : 'menu-item col-row hidden-col'}
                onClick={() => { if (!fixed) toggle(c.id) }}
              >
                <Icon name={c.icon} className="col-ic" />
                <span className="grow">{c.label}</span>
                {fixed
                  ? <Icon name="lock" size={12} className="col-lock" />
                  : <span className={shown ? 'sw on' : 'sw'} aria-hidden="true"><i /></span>}
              </button>
            )
          })}
          <div className="cols-sep" role="separator" />
          <button
            type="button" role="menuitem" className="menu-item col-reset" aria-disabled={atDefault || undefined}
            onClick={() => { if (!atDefault) onChange([...DEFAULT_HIDDEN]) }}
          >
            <Icon name="undo" />Reset to default
          </button>
        </div>
      )}
    </div>
  )
}

// Table -------------------------------------------------------------------------------------------

function ProgressBar({ s, className }: { s: ParentSummary; className: string }) {
  return (
    <>
      <span className="mb" aria-hidden="true">
        <i className="d" style={{ flexGrow: s.done }} />
        <i className="p" style={{ flexGrow: s.progress }} />
        <i className="t" style={{ flexGrow: s.next }} />
      </span>
      <span className={`mbc${className}`}>{s.done} of {s.total}</span>
    </>
  )
}

export interface TableViewProps {
  board: Board
  hidden: string[]
  onHiddenChange: (cols: string[]) => void
  doneWindowDays?: number
  /** Where the Columns icon goes, normally the command bar's tools slot. Without one it sits above the table. */
  menuHost?: HTMLElement | null
  /** The card size sets the row height: 28, 36 or 44px. */
  cardSize?: CardSize
  /** Opens a link on GitHub: the details' Open on GitHub and pull request numbers, the only ways out. */
  onOpen?(url: string): void
  /** Fetches an item's description when its details open. */
  loadDescription?(id: string): Promise<string | null>
  /** What the last refresh changed, by card: marked until it has been seen, then `fading`. */
  changes?: CardChanges
  fading?: boolean
}

/** What a click in a row may hit and still mean "the row": anything but its own controls. */
const CONTROL = 'a, button, input, select, textarea'

export function TableView({
  board, hidden, onHiddenChange, doneWindowDays = 7, menuHost, cardSize = 'medium', onOpen, loadDescription,
  changes = NO_CHANGES, fading = false,
}: TableViewProps) {
  const wrap = useRef<HTMLDivElement>(null)
  // One scroller both ways, so the head can stick while the rows scroll: both axes fade (CSS .fade-xy).
  const fadeX = useScrollFade<HTMLDivElement>('x')
  const fadeY = useScrollFade<HTMLDivElement>('y')
  const wrapRef = useCallback((el: HTMLDivElement | null) => {
    wrap.current = el
    const stopX = fadeX(el)
    const stopY = fadeY(el)
    // The details are as wide as the table's visible area, so they stay in view when it scrolls sideways.
    const sync = () => el?.style.setProperty('--tw-w', `${el.clientWidth}px`)
    sync()
    const observer = el && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null
    if (el) observer?.observe(el)
    return () => { stopX?.(); stopY?.(); observer?.disconnect() }
  }, [fadeX, fadeY])
  // The top fade starts under the sticky head, so it never covers the head's hairline. The head measures
  // itself into the scroller's --hh whenever it mounts, and again whenever it changes height.
  const headRef = useCallback((head: HTMLTableSectionElement | null) => {
    const scroller = head?.closest<HTMLElement>('.tw-wrap')
    if (!head || !scroller) return
    const sync = () => scroller.style.setProperty('--hh', `${head.offsetHeight}px`)
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(sync)
    observer.observe(head)
    return () => observer.disconnect()
  }, [])
  const [folded, setFolded] = useState<Set<Lane>>(() => new Set(['done']))
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [allKids, setAllKids] = useState<Set<string>>(() => new Set())
  const [chosenSort, setSort] = useState<Sort>(null)
  // The one row whose details show, by its row key.
  const [openKey, setOpenKey] = useState<string | null>(null)
  // "Updated 2h ago" is as of the opening.
  const [openedAt, setOpenedAt] = useState(() => new Date())
  const openRow = (key: string | null) => { setOpenKey(key); setOpenedAt(new Date()) }
  const today = new Date(board.generatedAt)

  // A past day is about what was done on it, so its Done group opens.
  const pastDay = board.day?.date ?? null
  useEffect(() => {
    if (pastDay) setFolded((f) => { const next = new Set(f); next.delete('done'); return next })
  }, [pastDay])

  // An open row that is no longer drawn (its group folded, its parent's sub-issues hidden, a refresh or filter took
  // it) is forgotten, so it never comes back on its own and the next Esc is not spent on it. Any render may do that,
  // so it looks after each one; with the key gone it sets nothing more.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (openKey && !wrap.current?.querySelector('tr.rd')) setOpenKey(null)
  })

  // Esc shuts the open details, focus back on the row's title.
  useEscape('card', openKey !== null, () => {
    const title = wrap.current?.querySelector<HTMLElement>(`tr[data-row="${CSS.escape(openKey!)}"] [data-card]`)
    setOpenKey(null)
    title?.focus({ preventScroll: true })
  })
  // Opened details come into view once they have unfolded (a row near the bottom, or a sub-issue opened from its
  // parent's details), the row itself kept in view above them.
  useEffect(() => {
    if (!openKey) return
    const t = setTimeout(() => {
      const row = wrap.current?.querySelector(`tr[data-row="${CSS.escape(openKey)}"]`)
      const details = row?.nextElementSibling
      if (!details?.classList.contains('rd')) return
      details.scrollIntoView?.({ block: 'nearest' })
      row?.scrollIntoView?.({ block: 'nearest' })
    }, FOLD_MS)
    return () => clearTimeout(t)
  }, [openKey])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => stepFocus(e, wrap.current)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const flip = <T,>(set: Set<T>, key: T) => {
    const next = new Set(set)
    if (!next.delete(key)) next.add(key)
    return next
  }
  const columns = COLUMNS.filter((c) => c.id === 'title' || !hidden.includes(c.id))
  // A sort on a column that is now hidden would be invisible, so it lapses to board order.
  const sort = chosenSort && columns.some((c) => c.id === chosenSort.column) ? chosenSort : null
  // Ascending, then descending, then back to the board's own order.
  const onSort = (column: ColumnId) => setSort(
    sort?.column !== column ? { column, dir: 'asc' } : sort.dir === 'asc' ? { column, dir: 'desc' } : null)
  const titles = new Map<string, string>()
  for (const lanes of Object.values(board.cells)) {
    for (const cards of Object.values(lanes)) for (const c of cards) if (c.project) titles.set(c.project.id, c.project.title)
  }

  /** A cell's content inside its own fold, so a row opens and shuts with motion. */
  const cell = (open: boolean, enter: boolean, content: ReactNode, className = 'cell') => (
    <Collapse open={open} className={enter ? 'enter' : undefined}><div className={className}>{content}</div></Collapse>
  )

  /** A click anywhere in a row but on its own controls opens its details, or shuts them; selecting text opens nothing. */
  const onRowClick = (key: string) => (e: React.MouseEvent) => {
    const ctl = (e.target as Element).closest(CONTROL)
    if (ctl && !ctl.matches('[data-card]')) return
    if (window.getSelection()?.toString()) return
    openRow(openKey === key ? null : key)
  }

  const renderRow = (row: RowData, open: boolean, enter: boolean, opts: { parent?: Card; kid?: boolean } = {}) => {
    const s = opts.parent?.parent ?? null
    const kidsOpen = opts.parent ? expanded.has(opts.parent.key) : false
    const icon = rowIcon(row, s !== null)
    const isOpen = open && openKey === row.key
    const change = changes.get(row.key)
    const classes = ['row', s && 'parent', opts.kid && 'child', isOpen && 'open',
      row.lane === 'done' && 'done', row.dim && 'dim', !open && 'shut', arrived(change) && 'chg-row'].filter(Boolean).join(' ')
    return (
      // A click on the row opens its details under it; only Open on GitHub and a number, its own or a pull request's, leave the app.
      <tr key={row.key} className={classes} data-row={row.key} onClick={onRowClick(row.key)}>
        <td className="c-t">
          {cell(open, enter, (
            <>
              <Icon name={icon.name} className={icon.tone} />
              <button type="button" className="tl" data-card="" aria-expanded={isOpen}>
                <NumberLink number={row.item.number} url={row.item.url} onOpen={onOpen} />{' '}{row.item.title}<DimNote dim={row.dim} />
              </button>
              {s && s.total > 0 && <ProgressBar s={s} className={changedPart(change, 'progress')} />}
              {/* A chevron beside the progress, so it never reads like a group heading's triangle. */}
              {s && s.children.length > 0 && (
                <button
                  type="button" className="fold" aria-expanded={kidsOpen}
                  aria-label={`${kidsOpen ? 'Hide' : 'Show'} sub-issues of #${row.item.number}`}
                  onClick={(e) => { e.stopPropagation(); setExpanded(flip(expanded, opts.parent!.key)) }}
                >
                  <Icon name="chevron-down" size={12} className="chev" />
                </button>
              )}
              <ChangeTag change={change} />
            </>
          ), 'cell ct')}
        </td>
        {columns.filter((c) => c.id !== 'title').map((c) => (
          <td key={c.id} className={`c-${c.id}`}>{cell(open, enter, <Cell column={c.id as Exclude<ColumnId, 'title'>} row={row} today={today} onOpen={onOpen} change={change} />)}</td>
        ))}
      </tr>
    )
  }

  /** A card's row, then its sub-issue rows, which fold open under it; past the first few, "Show N more". */
  const renderCard = (card: Card, open: boolean, enter: boolean) => {
    const s = card.parent
    const kidsShown = expanded.has(card.key)
    /** The details under a row, when it is the open one. */
    const detail = (key: string, item: WorkItem, of: Card | null, o: boolean) => (o && openKey === key
      ? [
        <RowDetail
          key={`${key}/details`} item={item} card={of} columns={columns.length} kid={of === null} now={openedAt}
          kidsOpen={kidsShown} onOpen={onOpen} loadDescription={loadDescription}
          onOpenSub={(id) => {
            const at = s?.children.findIndex((c) => c.item.id === id) ?? -1
            setExpanded((x) => new Set(x).add(card.key))
            if (at >= FOLDED_KIDS) setAllKids((x) => new Set(x).add(card.key))
            openRow(`${card.key}/${id}`)
          }}
          onShowAll={() => {
            if (kidsShown) { setExpanded(flip(expanded, card.key)); return }
            setExpanded((x) => new Set(x).add(card.key))
            setAllKids((x) => new Set(x).add(card.key))
          }}
        />,
      ]
      : [])
    const row = [renderRow(cardRow(card), open, enter, { parent: s ? card : undefined }), ...detail(card.key, card.item, card, open)]
    if (!s || s.children.length === 0) return row
    const all = allKids.has(card.key)
    const kidRow = (k: ParentSummary['children'][number], o: boolean, e: boolean) => {
      const data = childRow(card, k, titles)
      return [renderRow(data, o, e, { kid: true }), ...detail(data.key, k.item, null, o)]
    }
    const more = s.children.length - FOLDED_KIDS
    return [
      ...row,
      <FoldRows
        key={`${card.key}/kids`} open={open && expanded.has(card.key)}
        render={(o, e) => [
          ...s.children.slice(0, FOLDED_KIDS).flatMap((k) => kidRow(k, o, e)),
          <FoldRows
            key={`${card.key}/rest`} open={o && all}
            render={(o2, e2) => s.children.slice(FOLDED_KIDS).flatMap((k) => kidRow(k, o2, e2))}
          />,
          ...(more > 0
            ? [
              <tr key={`${card.key}/more`} className={o ? 'sub-more' : 'sub-more shut'}>
                <td colSpan={columns.length}>
                  {cell(o, e, (
                    <button
                      type="button" className="more" aria-expanded={all} onClick={() => setAllKids(flip(allKids, card.key))}
                    >
                      {all ? 'Show fewer sub-issues' : `Show ${more} more ${more === 1 ? 'sub-issue' : 'sub-issues'}`}
                    </button>
                  ))}
                </td>
              </tr>,
            ]
            : []),
        ]}
      />,
    ]
  }

  const groupCards = (lane: Lane): Card[] => {
    const bugs = [...board.cells.bugs[lane]]
    const rest = [...board.cells.work[lane], ...board.cells.reviews[lane]]
    // Bugs stay pinned above the rest whatever the sort; each part sorts on its own.
    if (sort) {
      const by = (a: Card, b: Card) => compare(cardRow(a), cardRow(b), sort)
      bugs.sort(by)
      rest.sort(by)
    }
    return [...bugs, ...rest]
  }

  const menu = <ColumnsMenu hidden={hidden} onChange={onHiddenChange} />

  return (
    <>
      {menuHost ? createPortal(menu, menuHost) : <div className="table-tools">{menu}</div>}
      <div className="tw">
        <div className="tw-wrap fade-xy" ref={wrapRef}>
          <table className={`tbl size-${cardSize}${pastDay ? ' past-day' : ''}${fading ? ' chg-fading' : ''}`}>
            <thead ref={headRef}>
              <tr>
                {columns.map((c) => {
                  const dir = sort?.column === c.id ? sort.dir : null
                  return (
                    <th
                      key={c.id} scope="col" className={`h-${c.id}${dir ? ' sorted' : ''}`}
                      aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}
                    >
                      <button type="button" className="sort" onClick={() => onSort(c.id)}>
                        {c.label}
                        {dir && <Icon name={dir === 'asc' ? 'triangle-up' : 'triangle-down'} size={12} />}
                      </button>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {GROUPS.map((lane) => {
                const cards = groupCards(lane)
                const isFolded = folded.has(lane)
                const open = !isFolded
                return [
                  <tr key={`group-${lane}`} className="gr">
                    <td colSpan={columns.length}>
                      <h2 className="gh">
                        <button type="button" className="gt" aria-expanded={!isFolded} onClick={() => setFolded(flip(folded, lane))}>
                          <Icon name="triangle-down" size={12} className="chev" />
                          <span className="gn">{laneName(lane, board, doneWindowDays)}</span>
                          <span className="gc">{cards.length}</span>
                          {lane !== 'done' && board.day && <span className="now-tag">Now</span>}
                        </button>
                      </h2>
                    </td>
                  </tr>,
                  <FoldRows key={`rows-${lane}`} open={open} render={(o, e) => cards.flatMap((c) => renderCard(c, o, e))} />,
                ]
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
