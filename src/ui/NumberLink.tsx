/**
 * The number in a card's or row's title: a click on it opens the issue or pull request on GitHub, and goes no further,
 * so the card or row stays as it is. It sits inside the title's own button, where a second button may not, so it is
 * the pointer's shortcut only: the keyboard and screen readers have Open on GitHub, in the card or its details.
 */
export function NumberLink({ number, url, onOpen, className = 'nm' }: {
  number: number; url: string; onOpen?(url: string): void; className?: string
}) {
  return (
    <span className={`${className} nm-open`} onClick={(e) => { e.stopPropagation(); onOpen?.(url) }}>#{number}</span>
  )
}
