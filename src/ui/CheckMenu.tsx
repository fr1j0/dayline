import { useState } from 'react'
import { Icon } from './Icon'
import { MenuButton } from './MenuButton'

/** One thing to tick. `group`: the heading of those after it that are `inner`, ticked for all of them. */
export interface CheckItem { key: string; label: string; count: number; checked: boolean; group?: boolean; inner?: boolean }

function Items({ all, count, items, onAll, onToggle }: { all: string; count?: number; items: CheckItem[]; onAll(): void; onToggle(key: string): void }) {
  // What it opened with, in that order: ticking moves nothing under the pointer, and takes nothing away under the focus.
  // What arrives meanwhile goes last.
  const [opened] = useState(items)
  const order = new Map(opened.map((i, n) => [i.key, n]))
  const now = new Set(items.map((i) => i.key))
  const listed = [...items, ...opened.filter((i) => !now.has(i.key)).map((i) => ({ ...i, count: 0, checked: false }))]
  const place = (i: CheckItem) => order.get(i.key) ?? Infinity
  const none = !items.some((i) => i.checked)
  const row = (i: CheckItem | null) => (
    <button
      key={i?.key ?? ''} type="button" role="menuitemcheckbox" aria-checked={i ? i.checked : none} tabIndex={-1}
      className={`menu-item${i?.group ? ' group' : ''}${i?.inner ? ' inner' : ''}`} onClick={() => (i ? onToggle(i.key) : onAll())}
    >
      <span className="tick">{(i ? i.checked : none) && <Icon name="check" size={14} />}</span>
      <span className="grow">{i?.label ?? all}</span>
      {(i ? i.count : count) !== undefined && <span className="mt-pick-n">{i ? i.count : count}</span>}
    </button>
  )
  return <>{row(null)}{listed.map((i, n) => ({ i, n })).sort((a, b) => place(a.i) - place(b.i) || a.n - b.n).map(({ i }) => row(i))}</>
}

/** A quiet button that says what is chosen, and its menu of things to tick: any number of them, with `all` on top for none. It stays open while ticking. */
export function CheckMenu({ label, face, ...items }: {
  /** What it chooses, for a screen reader; `face` is the choice as it shows. */
  label: string; face: string
  all: string; count?: number; items: CheckItem[]; onAll(): void; onToggle(key: string): void
}) {
  return (
    <MenuButton menu label={`${label}: ${face}`} className="mt-pick" popClass="mt-picks" face={<><span>{face}</span><Icon name="chevron-down" size={12} /></>}>
      {() => <Items {...items} />}
    </MenuButton>
  )
}
