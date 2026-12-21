/** A pull request's number, which opens it on GitHub; the words around it stay plain. `title`: said with the number where the row does not say it first. */
export function PullLink({ number, title, url, onOpen }: { number: number; title?: string; url: string; onOpen?(url: string): void }) {
  return (
    <button type="button" className="rd-link" aria-label={`Open #${number}${title ? ` ${title}` : ''} on GitHub`} onClick={() => onOpen?.(url)}>#{number}</button>
  )
}
