import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { usePopoverPlacement } from './placement'
import { SHORTCUTS } from './shortcuts'

/**
 * A button and its popover (the settings gear, the shortcuts cap): opened by the button, closed by Esc (back on the button), an outside click, or
 * focus leaving it. The popover's first button takes the focus, or the popover itself when it has none.
 */
export function MenuButton({ label, title, face, className, children }: {
  label: string; title: string; face: ReactNode; className?: string
  children(close: () => void): ReactNode
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  usePopoverPlacement(menu, open)
  const close = (refocus: boolean) => { setOpen(false); if (refocus) trigger.current?.focus() }

  useEffect(() => {
    if (!open) return
    ;(menu.current?.querySelector<HTMLElement>('button') ?? menu.current)?.focus()
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(true) }
  }

  return (
    <div
      className="filter" ref={root}
      // Close only when focus moves to a real element outside. WebKit does not focus a clicked button, so a
      // click on another item blurs to nowhere (null); outside clicks and Esc are handled on their own.
      onBlur={(e) => {
        const to = e.relatedTarget
        if (open && to instanceof Node && !root.current?.contains(to)) setOpen(false)
      }}
    >
      <button
        ref={trigger} type="button" className={className ?? 'ib'} aria-label={label} title={title}
        aria-expanded={open} onClick={() => setOpen(!open)}
      >
        {face}
      </button>
      {open && (
        <div className="menu" ref={menu} tabIndex={-1} onKeyDown={onKey}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

/** A key cap at the end of the command bar, beside ⌘K: it opens the keys worth knowing, Quit included. */
export function ShortcutsMenu() {
  return (
    <MenuButton label="Keyboard shortcuts" title="Keyboard shortcuts" face={<kbd aria-hidden="true">A</kbd>} className="ib ib-cap">
      {() => (
        <div className="menu-shortcuts">
          <h2 className="menu-h">Keyboard shortcuts</h2>
          <ul className="menu-keys" aria-label="Keyboard shortcuts">
            {SHORTCUTS.map((k) => (
              <li key={k.what}>
                <span className="keys">{k.keys.map((key, i) => <span key={key}>{i > 0 && ' '}<kbd>{key}</kbd></span>)}</span>
                <span>{k.what}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </MenuButton>
  )
}
