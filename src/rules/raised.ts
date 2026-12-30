import type { WorkItem } from '../domain/types'

/** What was raised on an item's open pull requests. */
export interface Raised {
  /** Failing checks that block merging, by name. */
  blocking: string[]
  /** Failing checks that do not, by name, and the review comments not resolved yet. */
  optional: string[]; comments: number
  /** Those last two in words, each empty when there is none. */
  said: { optional: string; comments: string }
}

export function raisedOn(item: WorkItem): Raised {
  const open = item.pulls.filter((p) => p.state === 'open' && !p.isDraft)
  const names = (of: 'blocking' | 'optional') => [...new Set(open.flatMap((p) => p[of] ?? []))]
  const optional = names('optional')
  const comments = open.reduce((n, p) => n + (p.comments ?? 0), 0)
  return {
    blocking: names('blocking'), optional, comments,
    said: {
      optional: optional.length > 0 ? `${optional.length} optional ${optional.length === 1 ? 'check' : 'checks'} failing: ${optional.join(', ')}` : '',
      comments: comments > 0 ? `${comments} open ${comments === 1 ? 'comment' : 'comments'}` : '',
    },
  }
}
