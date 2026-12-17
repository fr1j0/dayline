import { useEffect, useState } from 'react'

export type ThemeSetting = 'system' | 'light' | 'dark'

/** The header button steps System, Daylight, Night shift, then back to System. */
export function nextTheme(t: ThemeSetting): ThemeSetting {
  return t === 'system' ? 'light' : t === 'light' ? 'dark' : 'system'
}

const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)')

/** The theme in effect: the setting, or the Mac's appearance when it is "system". */
export function useEffectiveTheme(setting: ThemeSetting): 'light' | 'dark' {
  const [systemDark, setSystemDark] = useState(() => darkQuery().matches)
  useEffect(() => {
    const q = darkQuery()
    const onChange = () => setSystemDark(q.matches)
    q.addEventListener('change', onChange)
    return () => q.removeEventListener('change', onChange)
  }, [])
  const theme = setting === 'system' ? (systemDark ? 'dark' : 'light') : setting
  useEffect(() => { document.documentElement.dataset.theme = theme }, [theme])
  return theme
}
