/**
 * The number in a card's or row's title: a click on it opens the issue or pull request on GitHub, and goes no further,
 * so the card or row stays as it is. It is no button: in a title it sits inside the title's own, where a second may not, so it is
 * the pointer's shortcut only: the keyboard and screen readers have Open on GitHub, in the card or its details.
 */
export function NumberLink({ number, url, onOpen, className = 'nm', id }: {
  number: number; url: string; onOpen?(url: string): void; className?: string; id?: string
}) {
  return (
    <span id={id} className={`${className} nm-open`} onClick={(e) => { e.stopPropagation(); onOpen?.(url) }}>#{number}</span>
  )
}
