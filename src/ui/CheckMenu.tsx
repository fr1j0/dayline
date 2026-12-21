import { useRef } from 'react'
import { Icon } from './Icon'
import { MenuButton } from './MenuButton'

/** One thing to tick. `inner`: those under it, a group it heads; `mixed` when only some of them are ticked. `says`: its name in full, for a screen reader. */
export interface CheckItem { key: string; label: string; count: number; checked: boolean | 'mixed'; says?: string; inner?: CheckItem[] }

/** `now` in the order of `before`, group by group: what has gone stays with 0, ticked only as part of a group that is; what is new goes last in its group. */
function keep(before: CheckItem[], now: CheckItem[], whole = false): CheckItem[] {
  const [was, is] = [before, now].map((list) => new Map(list.map((i) => [i.key, i])))
  return [
    ...before.map((b): CheckItem => {
      const n = is.get(b.key) ?? { ...b, count: 0, checked: whole, inner: b.inner && [] }
      return b.inner || n.inner ? { ...n, inner: keep(b.inner ?? [], n.inner ?? [], n.checked === true) } : n
    }),
    ...now.filter((n) => !was.has(n.key)),
  ]
}

function Items({ all, count, items, onAll, onToggle }: { all: string; count?: number; items: CheckItem[]; onAll(): void; onToggle(key: string, shown: CheckItem[]): void }) {
  // While it is open ticking moves nothing under the pointer, and takes nothing away under the focus.
  const shown = useRef(items)
  shown.current = keep(shown.current, items)
  const none = !items.some((i) => i.checked || i.inner?.some((r) => r.checked))
  const row = (i: CheckItem | null, className = '') => {
    const [checked, n] = i ? [i.checked, i.count] : [none, count]
    return (
      <button
        key={i?.key ?? ''} type="button" role="menuitemcheckbox" aria-checked={checked} aria-label={n === undefined ? undefined : `${i?.says ?? i?.label ?? all}, ${n}`} tabIndex={-1}
        className={`menu-item${className}`} onClick={() => (i ? onToggle(i.key, shown.current) : onAll())}
      >
        <span className="tick">{checked && <Icon name={checked === 'mixed' ? 'dash' : 'check'} size={14} />}</span>
        <span className="grow">{i?.label ?? all}</span>
        {n !== undefined && <span className="mt-pick-n">{n}</span>}
      </button>
    )
  }
  return (
    <>
      {row(null)}
      {shown.current.map((i) => (i.inner
        ? <div key={i.key} role="group" aria-label={i.label}>{row(i, ' group')}{i.inner.map((r) => row(r, ' inner'))}</div>
        : row(i)))}
    </>
  )
}

/** A quiet button that says what is chosen, and its menu of things to tick: any number of them, with `all` on top for none. It stays open while ticking; `onToggle` gets what it shows, the kept ones too. */
export function CheckMenu({ label, face, ...items }: {
  /** What it chooses, for a screen reader; `face` is the choice as it shows. */
  label: string; face: string
  all: string; count?: number; items: CheckItem[]; onAll(): void; onToggle(key: string, shown: CheckItem[]): void
}) {
  return (
    <MenuButton menu label={`${label}: ${face}`} className="mt-pick" popClass="mt-picks" face={<><span>{face}</span><Icon name="chevron-down" size={12} /></>}>
      {() => <Items {...items} />}
    </MenuButton>
  )
}
