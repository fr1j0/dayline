import { useEffect, useState } from 'react'

/**
 * The time, re-read every half minute and when the window gains focus, so today's
 * chip stays true while the dropdown is open. A fixed time (tests, the preview) never ticks.
 */
export function useNow(fixed?: Date): Date {
  const [now, setNow] = useState(() => fixed ?? new Date())
  useEffect(() => {
    if (fixed) return
    const tick = () => setNow(new Date())
    const timer = setInterval(tick, 30_000)
    window.addEventListener('focus', tick)
    return () => { clearInterval(timer); window.removeEventListener('focus', tick) }
  }, [fixed])
  return fixed ?? now
}
