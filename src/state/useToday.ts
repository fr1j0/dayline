import { useCallback, useEffect, useState } from 'react'
import { localDate } from '../rules/time'
import { useOnShow } from '../ui/useOnShow'

const CHECK_MS = 30_000

/**
 * Today, YYYY-MM-DD, local. It moves on by itself: read again every half minute, and each time the dropdown shows or
 * takes focus, since a hidden page's timers sleep. It draws anew only when the day changes.
 */
export function useToday(): string {
  const [today, setToday] = useState(() => localDate(new Date()))
  const read = useCallback(() => setToday(localDate(new Date())), [])
  useOnShow(read)
  useEffect(() => {
    const timer = setInterval(read, CHECK_MS)
    window.addEventListener('focus', read)
    return () => { clearInterval(timer); window.removeEventListener('focus', read) }
  }, [read])
  return today
}
