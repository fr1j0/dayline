import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { CARD_SIZES, knownSize, type CardSize } from '../rules/cardSize'
import {
  FILTER_KEYS, FILTER_LABEL, viewDiff, type FilterKey, type SavedView, type ViewTokens,
} from '../rules/filters'
import type { GoToItem } from '../state/useMyWork'
import type { Card } from '../domain/types'
import { looksLikeQualifier, parseQualifier, splitQuery } from '../rules/query'
import { qualifierProblem, type QueryContext } from '../rules/queryMatch'
import { querySuggestions } from '../rules/querySuggest'
import { chipDate, weekdayName } from './Header'
import { Icon, type OcticonName } from './Icon'
import { SavedViewChip, type ViewActions } from './SavedViewChip'
import { usePopoverPlacement } from './placement'
import { MOTION } from './motion'
import { useFlip } from './useFlip'

export const FILTER_ICON: Record<FilterKey, OcticonName> = {
  mine: 'person-fill', assigned: 'person', created: 'pencil', review: 'eye', needsMe: 'bell', bugs: 'bug', dueThisWeek: 'calendar',
  openPull: 'git-pull-request',
}
const VIEW_LABEL = { board: 'Board', table: 'Table' } as const
const VIEW_ICON = { board: 'project', table: 'table' } as const
const SIZE_LABEL: Record<CardSize, string> = { small: 'Size: Small', medium: 'Size: Medium', large: 'Size: Large' }
/** At most this many suggestions per group. */
const PER_GROUP = 6

export interface BarProject { id: string; title: string; colorIndex: number }

import { fuzzyMatch } from '../rules/fuzzy'

export { fuzzyMatch }

/** The text with its matched characters in bold. */
export function Highlight({ text, hits }: { text: string; hits: number[] }) {
  if (hits.length === 0) return <>{text}</>
  const set = new Set(hits)
  const parts: ReactNode[] = []
  let i = 0
  while (i < text.length) {
    const on = set.has(i)
    let j = i
    while (j < text.length && set.has(j) === on) j++
    const piece = text.slice(i, j)
    parts.push(on ? <mark key={i}>{piece}</mark> : piece)
    i = j
  }
  return <>{parts}</>
}

/** The bar's own groups, then a field's name ("Label", "Sprint") while a qualifier is typed. */
type GroupName = string
interface Suggestion {
  key: string; group: GroupName; label: string; hits: number[]; score: number
  icon?: OcticonName; mark?: number | null; hint?: string; checked?: boolean
  /** Fills the input instead of applying: the list stays open (a field name, "label:"). */
  stay?: boolean
  /** A filter value that is exactly what was typed. */
  exact?: boolean
  run(): void
}

const NO_CARDS: Card[] = []

export const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

/** True inside the command bar or its saved view chips: the board's own keys leave it alone. */
export const inCommandBar = (t: EventTarget | null) => t instanceof Element && t.closest('[data-cmdbar]') !== null

/** The day chip: a past day in the bar, like a filter, so nothing above the board moves for it. */
export interface DayChip {
  /** YYYY-MM-DD, local, before today. */
  day: string
  loading: boolean
  failed?: boolean
  onRetry?(): void
  onBack(): void
}

export interface CommandBarProps {
  tokens: ViewTokens
  onTokens(tokens: ViewTokens): void
  projects: BarProject[]
  views: SavedView[]
  appliedViewId: string | null
  /** Applies a saved view's tokens, or (null) drops the applied view and keeps the tokens. */
  onApplyView(id: string | null): void
  /** Issues and pull requests Go to can open. */
  items: GoToItem[]
  onOpen(url: string): void
  /** The view that opens at launch, marked "Default" in the saved view's panel. */
  defaultViewId?: string | null
  /** Managing saved views from the applied view's panel; applying one is `onApplyView`. */
  viewActions?: Omit<ViewActions, 'onApply'>
  /** The star's inline prompt: saves the current tokens under this name. Absent, there is no star. */
  onSaveView?(name: string): void
  /** The name the prompt starts with. */
  suggestedName?: string
  /** Receives the element after the Board | Table switch where the active view puts its own tools (the table's
   * Columns icon). It stays mounted while naming, hidden, so the tools never fall back to a row of their own. */
  toolsSlot?: (el: HTMLElement | null) => void
  /** A past day shown: the first chip, its × back to today. Absent on today. */
  day?: DayChip
  /** The board's cards, for the values a filter field suggests (the labels on the board, say). */
  cards?: Card[]
  /** The projects, "@me" and today, for GitHub filters: what they suggest and whether they can apply. */
  queryContext?: QueryContext
}

/**
 * The expanded view's command bar: the current tokens (view, project, filters, applied view) and a
 * "Filter or jump to…" combobox with grouped suggestions (WAI-ARIA combobox with a listbox).
 */
export function CommandBar(props: CommandBarProps) {
  const { tokens, onTokens, projects, views, appliedViewId } = props
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [naming, setNaming] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const highlight = useRef<HTMLDivElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const [whyOpen, setWhyOpen] = useState(false)
  usePopoverPlacement(pop, (open || whyOpen) && !naming)
  const listId = useId()
  const optionId = (i: number) => `${listId}-o${i}`
  // aria-labelledby is a space-separated id list, so a group name like "Go to" is slugged.
  const groupId = (name: string) => `${listId}-g-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

  const applied = views.find((v) => v.id === appliedViewId) ?? null
  const project = projects.find((p) => p.id === tokens.project) ?? null
  // An applied view is one chip; beside it, only what the tokens changed from it.
  const diff = applied ? viewDiff(applied, tokens) : null
  const shownProject = diff && !diff.project ? null : project
  const shownFilters = diff ? diff.added : tokens.filters
  const shownQuery = diff ? diff.queryAdded : tokens.query ?? []
  const qctx = useMemo<QueryContext>(
    () => props.queryContext ?? { projects: [], viewer: '', today: new Date() }, [props.queryContext],
  )
  /** Why a qualifier chip can't apply, in words, or null. */
  const problemOf = (text: string) => qualifierProblem(parseQualifier(text), qctx)
  // The qualifier chip with focus: one that can't apply says why in the list's place.
  const [chipFocus, setChipFocus] = useState<string | null>(null)
  // The qualifier chip being edited in the input: it stays until the edit is committed, which takes its place.
  const [editing, setEditing] = useState<string | null>(null)
  const why = chipFocus !== null ? problemOf(chipFocus) : null
  const [host, setHost] = useState<HTMLElement | null>(null)
  useEffect(() => { setHost(root.current) }, [])
  // The bar's suggestions and the view's panel never show together: the suggestions opening closes the panel.
  const [panelClose, setPanelClose] = useState(0)
  useEffect(() => { if (open) setPanelClose((n) => n + 1) }, [open])
  // The applied view gone from under the pointer (deleted from its panel): focus goes back to the input, not nowhere.
  const wasApplied = useRef(applied?.id ?? null)
  useEffect(() => {
    const gone = wasApplied.current !== null && !applied
    wasApplied.current = applied?.id ?? null
    if (gone && (document.activeElement === null || document.activeElement === document.body)) input.current?.focus()
  }, [applied])
  // Tokens pop in and shrink away; the ones that stay slide over.
  useFlip(root, `${props.day?.day ?? ''}|${applied?.id ?? ''}|${project?.id ?? ''}|${tokens.filters.join(',')}|${(tokens.query ?? []).join(' ')}`, {
    moveMs: MOTION.med, enterFrom: { opacity: 0, transform: 'scale(.9)' }, leaveTo: { opacity: 0, transform: 'scale(.9)' },
  })

  const set = (patch: Partial<ViewTokens>) => onTokens({ ...tokens, ...patch })
  const toggleFilter = (f: FilterKey) =>
    set({ filters: tokens.filters.includes(f) ? tokens.filters.filter((x) => x !== f) : [...tokens.filters, f] })
  /** Adds qualifier chips, each once, after the ones there; or, for a chip being edited, in its place. */
  const addQuery = (texts: string[]) => {
    const now = tokens.query ?? []
    const at = editing !== null ? now.indexOf(editing) : -1
    const rest = at >= 0 ? now.filter((_, i) => i !== at) : now
    const add = texts.map((t) => parseQualifier(t).text).filter((t, i, all) => t !== '' && !rest.includes(t) && all.indexOf(t) === i)
    setEditing(null)
    const next = at >= 0 ? [...rest.slice(0, at), ...add, ...rest.slice(at)] : [...rest, ...add]
    if (next.length !== now.length || next.some((q, i) => q !== now[i])) set({ query: next })
  }
  const removeQuery = (text: string) => set({ query: (tokens.query ?? []).filter((q) => q !== text) })
  // Closing drops what is typed; a chip being edited stays as it was.
  const close = () => { setOpen(false); setQuery(''); setEditing(null) }
  const focusInput = () => input.current?.focus()

  const suggestions = useMemo(() => {
    const out: Suggestion[] = []
    const typed = query.trim()
    const cards = props.cards ?? NO_CARDS
    const fromQuery = querySuggestions(query, cards, qctx)
    const queryOptions = fromQuery.list.map((q): Suggestion => {
      const stay = q.insert.endsWith(':')
      return {
        key: `q:${q.insert}`, group: fromQuery.group, label: q.label, hits: q.hits, score: q.score, exact: q.exact, icon: q.icon, hint: q.hint, stay,
        run: () => { if (stay) { setQuery(q.insert); setActive(0) } else addQuery([q.insert]) },
      }
    })
    // A qualifier being typed ("label:b") gets its field's values and nothing else.
    if (looksLikeQualifier(typed)) {
      return queryOptions.length > 0 ? [{ name: fromQuery.group, list: queryOptions }] : []
    }
    const add = (s: Omit<Suggestion, 'hits' | 'score'>, text = s.label) => {
      const m = fuzzyMatch(text, query)
      if (m) out.push({ ...s, hits: m.hits, score: m.score })
    }
    for (const v of ['board', 'table'] as const) {
      add({ key: `view:${v}`, group: 'View', label: VIEW_LABEL[v], icon: VIEW_ICON[v], checked: tokens.view === v, run: () => set({ view: v }) })
    }
    // The card size is a view setting but never a token in the bar.
    for (const size of CARD_SIZES) {
      add({ key: `size:${size}`, group: 'View', label: SIZE_LABEL[size], icon: 'rows', checked: knownSize(tokens.size) === size, run: () => set({ size }) })
    }
    add({ key: 'project:all', group: 'Projects', label: 'All projects', mark: null, checked: tokens.project === null, run: () => set({ project: null }) })
    // One project at a time: with one in scope, every other says beforehand that it takes its place.
    const scoped = projects.find((p) => p.id === tokens.project)
    for (const p of projects) {
      const hint = scoped && scoped.id !== p.id ? `Replaces ${scoped.title}` : undefined
      add({ key: `project:${p.id}`, group: 'Projects', label: p.title, mark: p.colorIndex, hint, checked: tokens.project === p.id, run: () => set({ project: p.id }) })
    }
    for (const f of FILTER_KEYS) {
      add({ key: `filter:${f}`, group: 'Filters', label: FILTER_LABEL[f], icon: FILTER_ICON[f], checked: tokens.filters.includes(f), run: () => toggleFilter(f) })
    }
    for (const v of views) {
      add({ key: `saved:${v.id}`, group: 'Views', label: v.name, icon: 'star', checked: v.id === appliedViewId, run: () => props.onApplyView(v.id) })
    }
    const q = query.trim()
    const digits = /^#?(\d+)$/.exec(q)?.[1]
    if (digits || q.length >= 2) {
      for (const item of props.items) {
        const label = `#${item.number} ${item.title}`
        const hit = digits
          // The exact number ranks first, then the numbers it starts.
          ? (String(item.number).startsWith(digits) ? { hits: Array.from({ length: digits.length }, (_, i) => i + 1), score: String(item.number) === digits ? -1 : 0 } : null)
          : ((at) => (at < 0 ? null : { hits: Array.from({ length: q.length }, (_, i) => at + i), score: 1 }))(label.toLowerCase().indexOf(q.toLowerCase(), String(item.number).length + 2))
        if (hit) out.push({ key: `go:${item.url}`, group: 'Go to', label, icon: 'link-external', hint: item.repo, ...hit, run: () => props.onOpen(item.url) })
      }
    }
    out.push(...queryOptions)
    // Plain words, last: a title search chip, as plain words are on GitHub.
    if (typed.length >= 2) {
      const label = `Titles containing “${typed}”`
      const start = label.indexOf('“') + 1
      out.push({
        key: 'search:title', group: 'Search', label, icon: 'search', score: 0, hits: Array.from({ length: typed.length }, (_, i) => start + i),
        run: () => addQuery([/\s/.test(typed) ? `"${typed.replace(/"/g, '')}"` : typed]),
      })
    }
    const groups: GroupName[] = ['View', 'Projects', 'Filters', 'Views', 'Go to', 'Fields', 'Search']
    return groups.map((g) => ({
      name: g,
      list: out.filter((s) => s.group === g).map((s, i) => ({ s, i })).sort((a, b) => a.s.score - b.s.score || a.i - b.i)
        // With nothing typed, the Fields group lists every field (it comes last): the bar's way of saying what it can filter.
        .slice(0, g === 'Fields' && typed === '' ? undefined : PER_GROUP).map((x) => x.s),
    })).filter((g) => g.list.length > 0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, tokens, projects, views, appliedViewId, props.items, props.cards, qctx])
  const flat = suggestions.flatMap((g) => g.list)
  const current = Math.min(active, Math.max(flat.length - 1, 0))

  const show = () => { setActive(0); setOpen(true) }
  const apply = (s: Suggestion | undefined) => {
    if (!s) return
    s.run()
    if (!s.stay) close()
    focusInput()
  }
  /** What is typed, as chips: each qualifier its own, as written. */
  const commitTyped = () => {
    addQuery(splitQuery(query))
    close()
  }
  /** Enter on a qualifier being typed: the highlighted suggestion when it is what was meant, else the text as typed. */
  const enterQualifier = () => {
    const typed = query.trim()
    const parts = splitQuery(typed)
    if (parts.length > 1) { commitTyped(); return }
    const s = open ? flat[current] : undefined
    const complete = parseQualifier(typed).error === null
    // A field name fills in; an exact value, or one that matched at least inside a word, is taken; scattered letters
    // never replace a qualifier typed in full ("updated:>@today-7d" is not ">=").
    if (s && (s.stay || s.exact || !complete || s.score < 2)) apply(s)
    else commitTyped()
  }
  const editChip = (text: string) => {
    setEditing(text)
    setQuery(text)
    setChipFocus(null)
    setWhyOpen(false)
    input.current?.focus()
    setActive(0)
    setOpen(true)
  }
  const onPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (naming) return
    const parts = splitQuery(e.clipboardData.getData('text'))
    // A GitHub filter pasted becomes chips; plain words stay text to search or jump with.
    if (!parts.some(looksLikeQualifier)) return
    e.preventDefault()
    addQuery(parts)
    close()
  }
  const onChipKey = (text: string) => (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter') {
      e.preventDefault()
      editChip(text)
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      removeQuery(text)
      setChipFocus(null)
      setWhyOpen(false)
      focusInput()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setWhyOpen(false)
    }
  }

  /** The removable tokens, in reading order; Backspace takes the last. */
  const removable: { key: string; remove(): void }[] = [
    ...(applied ? [{ key: 'saved', remove: () => props.onApplyView(null) }] : []),
    ...(shownProject ? [{ key: 'project', remove: () => set({ project: null }) }] : []),
    ...shownFilters.map((f) => ({ key: f, remove: () => toggleFilter(f) })),
    ...shownQuery.map((q) => ({ key: `q:${q}`, remove: () => removeQuery(q) })),
  ]

  // ⌘K and / open the bar; ⌘1 and ⌘2 switch Board and Table.
  const latest = useRef({ tokens, onTokens })
  latest.current = { tokens, onTokens }
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const plain = !e.metaKey && !e.ctrlKey && !e.altKey
      const commandK = e.metaKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k'
      // ⌘K from the bar itself is fine; from another field (a chip rename, the view name) it stays there.
      if ((commandK && (!isTyping(e.target) || e.target === input.current)) || (plain && e.key === '/' && !isTyping(e.target))) {
        e.preventDefault()
        input.current?.focus()
        setActive(0)
        setOpen(true)
      } else if (e.metaKey && !e.shiftKey && !e.altKey && (e.code === 'Digit1' || e.code === 'Digit2' || e.key === '1' || e.key === '2')) {
        e.preventDefault()
        const view = e.code === 'Digit1' || e.key === '1' ? 'board' : 'table'
        latest.current.onTokens({ ...latest.current.tokens, view })
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) close() }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  // Keep the active option in view as the arrows move it.
  useEffect(() => {
    if (!open) return
    document.getElementById(optionId(current))?.scrollIntoView?.({ block: 'nearest' })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, current])

  // One highlight slides to the active option by transform. It lands without sliding when the list opens.
  // It moves when the list opens, the active option changes or the suggestions change; a resize re-places it.
  const placed = useRef(false)
  const placeHighlight = useCallback(() => {
    const hl = highlight.current
    if (!open || !hl) { placed.current = false; return }
    const option = document.getElementById(optionId(current))
    hl.hidden = !option
    if (!option) return
    if (!placed.current) hl.style.transition = 'none'
    hl.style.transform = `translateY(${option.offsetTop}px)`
    hl.style.height = `${option.offsetHeight}px`
    if (!placed.current) {
      void hl.offsetWidth // commit the first place before transitions come back
      hl.style.transition = ''
      placed.current = true
    }
  // optionId is stable for the component's life.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, current])
  useLayoutEffect(placeHighlight, [placeHighlight, suggestions])
  useEffect(() => {
    const list = highlight.current?.parentElement
    if (!open || !list || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => placeHighlight())
    observer.observe(list)
    return () => observer.disconnect()
  }, [open, placeHighlight])

  const startNaming = () => {
    close()
    setNaming(true)
    setQuery(props.suggestedName ?? '')
    requestAnimationFrame(() => { input.current?.focus(); input.current?.select() })
  }
  const stopNaming = () => { setNaming(false); setQuery('') }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (naming) {
      if (e.key === 'Enter') {
        e.preventDefault()
        const name = query.trim()
        if (name) { props.onSaveView?.(name); stopNaming() }
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        stopNaming()
      }
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) { show(); return }
      if (flat.length === 0) return
      setActive((current + (e.key === 'ArrowDown' ? 1 : flat.length - 1)) % flat.length)
    } else if (e.key === 'Tab' && open && query.trim() !== '' && flat[current]) {
      // Tab takes the highlighted suggestion, as in a shell; with nothing typed it moves focus on as usual.
      e.preventDefault()
      apply(flat[current])
    } else if (e.key === 'Enter') {
      if (looksLikeQualifier(query.trim())) { e.preventDefault(); enterQualifier(); return }
      if (!open) return
      e.preventDefault()
      apply(flat[current])
    } else if (e.key === 'Escape') {
      // The first Esc closes the list, the second leaves the bar; neither closes the dropdown.
      e.preventDefault()
      e.stopPropagation()
      if (open) close()
      else input.current?.blur()
    } else if (e.key === 'Backspace' && query === '' && removable.length > 0) {
      e.preventDefault()
      removable[removable.length - 1].remove()
    }
  }

  const tokenX = (label: string, remove: () => void) => (
    <button
      type="button" className="tok-x" aria-label={`Remove ${label}`} title={`Remove ${label}`}
      onClick={() => { remove(); focusInput() }}
    >
      <Icon name="x" size={12} />
    </button>
  )

  let index = -1
  return (
    <div
      className={naming ? 'cmd-wrap naming' : 'cmd-wrap'} ref={root} data-cmdbar=""
      onBlur={(e) => {
        // Tabbing out closes the list. A null relatedTarget is left alone: WebKit does not focus a clicked
        // button, so a click inside reads as focus going nowhere (the outside mousedown handles real clicks).
        if (open && e.relatedTarget instanceof Element && !root.current?.contains(e.relatedTarget)) close()
      }}
    >
      <div className="cmd" onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); focusInput() } }}>
        <Icon name={naming ? 'star-fill' : 'search'} className="cmd-i" />
        <span className="toks" role="group" aria-label="Current view" data-flip-clip="">
          {props.day && (
            <span
              className={props.day.failed && !props.day.loading ? 'tok day-tok bad' : 'tok day-tok'} data-flip="day"
              aria-busy={props.day.loading || undefined}
            >
              <Icon name="history" size={12} />{chipDate(props.day.day)}
              {props.day.failed && !props.day.loading && props.day.onRetry && (
                <button
                  type="button" className="tok-x"
                  aria-label={`Couldn't load ${weekdayName(props.day.day)}. Try again`}
                  title={`Couldn't load ${weekdayName(props.day.day)}. Try again`} onClick={props.day.onRetry}
                >
                  <Icon name="refresh" size={12} />
                </button>
              )}
              <button
                type="button" className="tok-x" aria-label="Back to today" title="Back to today (Esc)"
                onClick={() => { props.day?.onBack(); focusInput() }}
              >
                <Icon name="x" size={12} />
              </button>
            </span>
          )}
          {applied && (
            <SavedViewChip
              view={applied} views={views} tokens={tokens} projects={projects} defaultViewId={props.defaultViewId ?? null}
              onTokens={onTokens} onSaveAsNew={startNaming} host={host} closeSignal={panelClose}
              onOpenChange={(shown) => { if (shown) setOpen(false) }} disabled={naming}
              onApply={(id) => { props.onApplyView(id); if (id === null) focusInput() }}
              onUpdate={(id) => props.viewActions?.onUpdate(id)} onRename={(id, name) => props.viewActions?.onRename(id, name)}
              onDelete={(id) => props.viewActions?.onDelete(id)} onMakeDefault={(id) => props.viewActions?.onMakeDefault(id)}
              onMove={(id, dir) => props.viewActions?.onMove(id, dir)}
            />
          )}
          {shownProject && project && (
            <span className="tok" data-flip="project"><span className={`pm c${project.colorIndex % 6}`} aria-hidden="true" />{project.title}{tokenX(project.title, () => set({ project: null }))}</span>
          )}
          {shownFilters.map((f) => (
            <span key={f} className="tok" data-flip={f}><Icon name={FILTER_ICON[f]} size={12} />{FILTER_LABEL[f]}{tokenX(FILTER_LABEL[f], () => toggleFilter(f))}</span>
          ))}
          {shownQuery.map((q, i) => {
            const problem = problemOf(q)
            return (
              <span
                key={q} className={problem ? 'tok q q-off' : 'tok q'} data-flip={`q:${q}`} tabIndex={0}
                aria-describedby={problem ? `${listId}-why${i}` : undefined}
                onFocus={(e) => { if (e.target === e.currentTarget) { setChipFocus(q); setOpen(false); setWhyOpen(problem !== null) } }}
                onBlur={(e) => { if (e.target === e.currentTarget) { setChipFocus(null); setWhyOpen(false) } }}
                onKeyDown={onChipKey(q)}
                onClick={(e) => { if (!(e.target as Element).closest('.tok-x')) editChip(q) }}
              >
                <Icon name={problem ? 'alert' : 'filter'} size={12} /><span className="q-t">{q}</span>{tokenX(q, () => removeQuery(q))}
              </span>
            )
          })}
        </span>
        {/* What a chip that can't apply says, for screen readers; outside the chips so their text stays theirs. */}
        {shownQuery.map((q, i) => {
          const problem = problemOf(q)
          return problem ? <span key={q} id={`${listId}-why${i}`} hidden>{`isn't applied: ${problem}`}</span> : null
        })}
        <input
          ref={input} className="cmd-in" data-anchor="command" value={query} spellCheck={false} autoComplete="off"
          placeholder={naming ? 'Name this view' : 'Filter or jump to…'}
          aria-label={naming ? 'Name for the saved view' : 'Filter or jump to'}
          role={naming ? undefined : 'combobox'}
          aria-expanded={naming ? undefined : open} aria-controls={naming ? undefined : listId}
          aria-autocomplete={naming ? undefined : 'list'}
          aria-activedescendant={!naming && open && flat.length > 0 ? optionId(current) : undefined}
          onChange={(e) => {
            const v = e.target.value
            // A space after a complete qualifier, outside quotes, makes it a chip, as on GitHub.
            if (!naming && /\s$/.test(v) && (v.match(/"/g)?.length ?? 0) % 2 === 0) {
              const parts = splitQuery(v)
              if (parts.length > 0 && parts.every((p) => looksLikeQualifier(p) && parseQualifier(p).error === null)) {
                addQuery(parts)
                setQuery('')
                show()
                return
              }
            }
            setQuery(v)
            if (!naming) show()
          }}
          onPaste={onPaste}
          onKeyDown={onKeyDown}
          onBlur={(e) => {
            if (naming && !root.current?.contains(e.relatedTarget as Node | null)) stopNaming()
          }}
          onClick={() => { if (!naming && !open) show() }}
        />
        {naming
          ? <span className="cmd-hint"><kbd>Enter</kbd> Save <kbd>Esc</kbd> Cancel</span>
          : (
            /* Both views always show; the current one sits on the plate. One click switches, ⌘1 and ⌘2 too. */
            <span className="cmd-seg" role="group" aria-label="Board or table">
              {(['board', 'table'] as const).map((v, i) => (
                <button
                  key={v} type="button" className={tokens.view === v ? 'seg seg-on' : 'seg'} aria-pressed={tokens.view === v}
                  title={`${VIEW_LABEL[v]} (⌘${i + 1})`} aria-keyshortcuts={`Meta+${i + 1}`} onClick={() => { if (tokens.view !== v) set({ view: v }) }}
                >
                  <Icon name={VIEW_ICON[v]} size={14} />{VIEW_LABEL[v]}
                </button>
              ))}
            </span>
          )}
        <span className={naming ? 'slot cmd-tools off' : 'slot cmd-tools'} ref={props.toolsSlot} />
        {!naming && props.onSaveView && (
          <button type="button" className="ib cmd-star" aria-label="Save as a view" title="Save as a view" onClick={startNaming}>
            <Icon name="star" />
          </button>
        )}
        {!naming && <kbd className="cmd-k" aria-hidden="true">⌘K</kbd>}
      </div>
      {whyOpen && why && chipFocus && !open && !naming && (
        <div className="cmd-pop" ref={pop}>
          <div className="sg-why"><Icon name="alert" /><span><b>{chipFocus}</b> isn't applied: {why}.</span></div>
          <div className="sg-f" aria-hidden="true">
            <span><kbd>Enter</kbd>Edit</span><span><kbd>Delete</kbd>Remove</span><span><kbd>Esc</kbd>Close</span>
          </div>
        </div>
      )}
      {open && !naming && (
        <div className="cmd-pop" ref={pop}>
          <div className="cmd-list" role="listbox" id={listId} aria-label="Suggestions">
            <div className="sg-hl" ref={highlight} aria-hidden="true" />
            {suggestions.map((g) => (
              <div key={g.name} role="group" aria-labelledby={groupId(g.name)} className="sg">
                <div className="sg-h" id={groupId(g.name)} role="presentation">{g.name}</div>
                {g.list.map((s) => {
                  index += 1
                  const i = index
                  return (
                    <div
                      key={s.key} id={optionId(i)} role="option" aria-selected={i === current}
                      aria-checked={s.checked === undefined || s.group === 'Go to' ? undefined : s.checked}
                      className={i === current ? 'sg-o active' : 'sg-o'}
                      onMouseDown={(e) => e.preventDefault()} onMouseMove={() => { if (i !== current) setActive(i) }}
                      onClick={() => apply(s)}
                    >
                      {s.mark !== undefined
                        ? <span className={s.mark === null ? 'pm' : `pm c${s.mark % 6}`} aria-hidden="true" />
                        : s.icon && <Icon name={s.icon} className="sg-i" />}
                      <span className="grow"><Highlight text={s.label} hits={s.hits} /></span>
                      {s.hint && <span className="sg-hint">{s.hint}</span>}
                      {s.checked && <Icon name="check" className="sg-ck" />}
                    </div>
                  )
                })}
              </div>
            ))}
            {flat.length === 0 && <div className="sg-empty" role="presentation">No matches. Try a project, a filter or #123.</div>}
          </div>
          <div className="sg-f" aria-hidden="true">
            <span><kbd>Enter</kbd>Apply</span><span><kbd>Esc</kbd>Close</span><span><kbd>Delete</kbd>Remove last</span>
          </div>
        </div>
      )}
    </div>
  )
}
