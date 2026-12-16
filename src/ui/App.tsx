import { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { openUrl } from '@tauri-apps/plugin-opener'
import { useMyWork } from '../state/useMyWork'
import { BoardView } from './board/BoardView'
import { Header } from './Header'
import { SettingsView } from './settings/SettingsView'
import { SignIn } from './signin/SignIn'
import { TableView } from './table/TableView'
import { useEffectiveTheme } from './theme'
import './theme.css'

function open(url: string) {
  openUrl(url).catch(() => console.warn('Could not open the link'))
}

export default function App() {
  const { state, settings, setSettings, refresh, signOut, lastUpdated, projects } = useMyWork('main')
  const theme = useEffectiveTheme(settings.theme)
  const [view, setView] = useState<'board' | 'settings'>('board')
  const [toolsSlot, setToolsSlot] = useState<HTMLElement | null>(null)

  // The menu-bar icon shows a dot while something needs the user.
  const needsYou = state.kind === 'ready' && state.board.needsYou > 0
  useEffect(() => {
    invoke('tray_set_attention', { on: needsYou }).catch(() => console.warn('Could not update the menu-bar icon'))
  }, [needsYou])

  // The panel's gear shows this window and asks it for settings.
  useEffect(() => {
    let unlisten: (() => void) | null = null
    let live = true
    listen('open-settings', () => setView('settings')).then(
      (u) => { if (live) unlisten = u; else u() },
      () => console.warn('Could not follow the panel'),
    )
    return () => { live = false; unlisten?.() }
  }, [])

  const closeSettings = useCallback(() => setView('board'), [])
  const onSignOut = useCallback(() => { setView('board'); void signOut() }, [signOut])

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
      <SettingsView
        settings={settings} projects={projects} onChange={setSettings} onSignOut={onSignOut} onClose={closeSettings}
      />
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
