import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { openUrl } from '@tauri-apps/plugin-opener'
import type { RowKind } from '../domain/types'
import { useMyWork } from '../state/useMyWork'
import { BoardView } from './board/BoardView'
import { Header } from './Header'
import { SettingsView } from './settings/SettingsView'
import { Icon } from './Icon'
import { SignIn } from './signin/SignIn'
import { TableView } from './table/TableView'
import { nextTheme, useEffectiveTheme } from './theme'
import './theme.css'

const SIGN_OUT_FAILED = 'Could not sign out. Try again.'

function open(url: string) {
  openUrl(url).catch(() => console.warn('Could not open the link'))
}

export default function App() {
  const { state, settings, setSettings, refresh, signOut, lastUpdated, projects } = useMyWork('main')
  useEffectiveTheme(settings.theme)
  const [view, setView] = useState<'board' | 'settings'>('board')
  const [toolsSlot, setToolsSlot] = useState<HTMLElement | null>(null)
  const [signOutFailed, setSignOutFailed] = useState(false)
  const signedOut = useRef(false)
  signedOut.current = state.kind === 'signed_out'

  // The menu-bar icon shows a dot while something needs the user.
  const needsYou = state.kind === 'ready' && state.board.needsYou > 0
  useEffect(() => {
    invoke('tray_set_attention', { on: needsYou }).catch(() => console.warn('Could not update the menu-bar icon'))
  }, [needsYou])

  // The panel's gear shows this window and asks it for settings.
  useEffect(() => {
    let unlisten: (() => void) | null = null
    let live = true
    listen('open-settings', () => { if (!signedOut.current) setView('settings') }).then(
      (u) => { if (live) unlisten = u; else u() },
      () => console.warn('Could not follow the panel'),
    )
    return () => { live = false; unlisten?.() }
  }, [])

  const closeSettings = useCallback(() => setView('board'), [])
  // Signing in again starts by signing out; if the Keychain refuses, the user is told.
  const signInAgain = useCallback(() => {
    setSignOutFailed(false)
    signOut().catch(() => setSignOutFailed(true))
  }, [signOut])
  const onSignedIn = useCallback(() => { setView('board'); refresh() }, [refresh])

  const onFilter = useCallback((id: string | null) => setSettings({ ...settings, filterProjectId: id }), [settings, setSettings])
  const onCycleTheme = useCallback(
    () => setSettings({ ...settings, theme: nextTheme(settings.theme) }), [settings, setSettings],
  )
  const onView = useCallback((v: 'board' | 'table') => setSettings({ ...settings, view: v }), [settings, setSettings])
  const onCollapsedRowsChange = useCallback(
    (rows: RowKind[]) => setSettings({ ...settings, collapsedRows: rows }), [settings, setSettings],
  )
  const onHiddenChange = useCallback(
    (cols: string[]) => setSettings({ ...settings, tableHiddenColumns: cols }), [settings, setSettings],
  )

  if (state.kind === 'signed_out') return <SignIn onSignedIn={onSignedIn} />

  if (view === 'settings') {
    return (
      <SettingsView
        settings={settings} projects={projects} onChange={setSettings} onSignOut={signOut} onClose={closeSettings}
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
            : <button type="button" className="bt primary wide" onClick={signInAgain}>Sign in again</button>}
          {signOutFailed && <div className="err" role="alert"><Icon name="alert" />{SIGN_OUT_FAILED}</div>}
        </div>
      </main>
    )
  }

  return (
    <main className="app">
      <Header
        mode={state.board.mode} projects={projects} filterProjectId={settings.filterProjectId} onFilter={onFilter}
        doneWindowDays={settings.doneWindowDays} theme={settings.theme} onCycleTheme={onCycleTheme}
        onOpenSettings={() => setView('settings')} lastUpdated={lastUpdated} onRefresh={refresh}
        notice={state.notice} onSignIn={signInAgain}
        view={settings.view} onView={onView} toolsSlot={setToolsSlot}
      />
      {signOutFailed && <div className="notice bad" role="alert"><Icon name="alert" /><span className="msg">{SIGN_OUT_FAILED}</span></div>}
      {settings.view === 'table'
        ? (
          <TableView
            board={state.board} hidden={settings.tableHiddenColumns} onHiddenChange={onHiddenChange} onOpen={open}
            doneWindowDays={settings.doneWindowDays} menuHost={toolsSlot}
          />
        )
        : (
          <BoardView
            board={state.board} onOpen={open} doneWindowDays={settings.doneWindowDays}
            collapsedRows={settings.collapsedRows} onCollapsedRowsChange={onCollapsedRowsChange}
          />
        )}
    </main>
  )
}
