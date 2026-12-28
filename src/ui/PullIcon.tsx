import type { PullSignal } from '../domain/types'
import { Icon } from './Icon'

/** A linked pull request's icon: open green, merged purple, and closed without merging grey, never as an open one. */
export function PullIcon({ state, size = 12 }: { state: PullSignal['state']; size?: 12 | 14 }) {
  if (state === 'merged') return <Icon name="git-merge" size={size} className="i-mrg" />
  if (state === 'closed') return <Icon name="git-pull-request-closed" size={size} className="i-fa" />
  return <Icon name="git-pull-request" size={size} className="i-ok" />
}
