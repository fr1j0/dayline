import { useEffect, useMemo, useState } from 'react'
import { cardChanges, cardStates, NO_CHANGES, type BoardNews, type CardChanges, type CardStates } from '../rules/changed'
import { MOTION } from './motion'
import { HOLD_MS } from './useChanges'

interface Seen { news: BoardNews | null; states: CardStates | null; asked: string | null; changes: CardChanges; fading: boolean }
const NOTHING: Seen = { news: null, states: null, asked: null, changes: NO_CHANGES, fading: false }

function next(seen: Seen, news: BoardNews | null): Seen {
  if (!news) return NOTHING
  const states = cardStates(news.board)
  // The same data shown another way (a project, a setting) is what the next refresh compares with.
  if (seen.news?.id === news.id) return { ...seen, news, states }
  const comparable = seen.states !== null && seen.news?.of === news.of && seen.asked === news.asked
  const changes = comparable ? cardChanges(seen.states!, states, seen.changes) : NO_CHANGES
  return { news, states, asked: news.asked, changes, fading: seen.fading && changes === seen.changes }
}

/**
 * The cards a refresh changed, to mark them: held for a while, then faded, then forgotten. The time runs only while the
 * board is on screen (`onScreen`) and the window is the one in use, so nothing changes unseen. After a launch the first
 * refresh compares with the cached board, so it marks what changed while Dayline was closed.
 */
export function useCardChanges(news: BoardNews | null, onScreen: boolean): { changes: CardChanges; fading: boolean } {
  const [state, setState] = useState(() => next(NOTHING, news))
  const now = state.news?.board === news?.board && state.news?.id === news?.id && state.news?.of === news?.of ? state : next(state, news)
  if (now !== state) setState(now)

  const { changes, fading } = now
  useEffect(() => {
    if (changes.size === 0) return
    if (fading) {
      const done = setTimeout(() => setState((s) => ({ ...s, changes: NO_CHANGES, fading: false })), MOTION.glow)
      return () => clearTimeout(done)
    }
    if (!onScreen) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const run = () => {
      clearTimeout(timer)
      if (document.hasFocus()) timer = setTimeout(() => setState((s) => ({ ...s, fading: true })), HOLD_MS)
    }
    run()
    window.addEventListener('focus', run)
    window.addEventListener('blur', run)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', run)
      window.removeEventListener('blur', run)
    }
  }, [changes, fading, onScreen])
  return useMemo(() => ({ changes, fading }), [changes, fading])
}
