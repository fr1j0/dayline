import { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import { useMyWork } from '../state/useMyWork'
import { BoardView } from './board/BoardView'
import { Header } from './Header'
import { SignIn } from './signin/SignIn'
import { TableView } from './table/TableView'
import './theme.css'

const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)')

/** The theme in effect: the setting, or the Mac's appearance when it is "system". */
export function useEffectiveTheme(setting: 'system' | 'light' | 'dark'): 'light' | 'dark' {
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

function open(url: string) {
  openUrl(url).catch(() => console.warn('Could not open the link'))
}

export default function App() {
  const { state, settings, setSettings, refresh, signOut, lastUpdated, projects } = useMyWork('main')
  const theme = useEffectiveTheme(settings.theme)
  // Task 11 replaces the settings stub with the settings view.
  const [view, setView] = useState<'board' | 'settings'>('board')
  const [toolsSlot, setToolsSlot] = useState<HTMLElement | null>(null)

  // The menu-bar icon shows a dot while something needs the user.
  const needsYou = state.kind === 'ready' && state.board.needsYou > 0
  useEffect(() => {
    invoke('tray_set_attention', { on: needsYou }).catch(() => console.warn('Could not update the menu-bar icon'))
  }, [needsYou])

  const onFilter = useCallback((id: string | null) => setSettings({ ...settings, filterProjectId: id }), [settings, setSettings])
  const onToggleTheme = useCallback(
    () => setSettings({ ...settings, theme: theme === 'dark' ? 'light' : 'dark' }), [settings, setSettings, theme],
  )
  const onView = useCallback((v: 'board' | 'table') => setSettings({ ...settings, view: v }), [settings, setSettings])
  const onHiddenChange = useCallback(
    (cols: string[]) => setSettings({ ...settings, tableHiddenColumns: cols }), [settings, setSettings],
  )

  if (state.kind === 'signed_out') return <SignIn onSignedIn={refresh} />

  if (view === 'settings') {
    return (
      <main className="center">
        <div className="panel">
          <h1>Settings</h1>
          <p>Settings arrive in the next version.</p>
          <button type="button" className="bt wide" onClick={() => setView('board')}>Back to the board</button>
        </div>
      </main>
    )
  }

  if (state.kind === 'loading') {
    return <main className="center"><span className="quiet" role="status">Loading your work</span></main>
  }

  if (state.kind === 'error') {
    return (
      <main className="center">
        <div className="panel">
          <h1>Dayline could not load your work</h1>
          <p>{state.message}</p>
          {state.canRetry
            ? <button type="button" className="bt primary wide" onClick={refresh}>Try again</button>
            : <button type="button" className="bt primary wide" onClick={() => void signOut()}>Sign in again</button>}
        </div>
      </main>
    )
  }

  return (
    <main className="app">
      <Header
        mode={state.board.mode} projects={projects} filterProjectId={settings.filterProjectId} onFilter={onFilter}
        doneWindowDays={settings.doneWindowDays} theme={theme} onToggleTheme={onToggleTheme}
        onOpenSettings={() => setView('settings')} lastUpdated={lastUpdated} onRefresh={refresh}
        notice={state.notice} onSignIn={() => void signOut()}
        view={settings.view} onView={onView} toolsSlot={setToolsSlot}
      />
      {settings.view === 'table'
        ? (
          <TableView
            board={state.board} hidden={settings.tableHiddenColumns} onHiddenChange={onHiddenChange} onOpen={open}
            doneWindowDays={settings.doneWindowDays} menuHost={toolsSlot}
          />
        )
        : <BoardView board={state.board} onOpen={open} doneWindowDays={settings.doneWindowDays} />}
    </main>
  )
}
