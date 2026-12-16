import React, { useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { BoardView } from '../ui/board/BoardView'
import { Header } from '../ui/Header'
import { Icon } from '../ui/Icon'
import { YourDay } from '../ui/panel/YourDay'
import { SettingsView } from '../ui/settings/SettingsView'
import { TableView } from '../ui/table/TableView'
import { DEFAULT_SETTINGS, type Settings } from '../state/settings'
import type { ReadyNotice } from '../state/viewState'
import { board, projects, today } from './fixtures'
import '../ui/theme.css'

// The menu-bar panel on a stand-in for the desktop: the wall, the menu bar, and a CSS blur in place of vibrancy.
const PANEL_SCENE = `
  html, body { background: #fff; }
  .scene { width: 600px; padding-bottom: 20px; background: linear-gradient(160deg, #B7C4EE, #E5E9F7 55%, #F1E9F2); }
  [data-theme=dark] .scene { background: linear-gradient(160deg, #10162A, #1D2440 55%, #2A2140); }
  .scene .bar {
    height: 30px; display: flex; justify-content: flex-end; align-items: center; gap: 16px; padding: 0 16px;
    font-size: 13px; font-weight: 500; background: rgba(255,255,255,.5); color: #1B2230;
  }
  [data-theme=dark] .scene .bar { background: rgba(16,20,32,.55); color: #E6E9F0; }
  .scene .tray { display: inline-flex; padding: 3px 7px; border-radius: 6px; background: rgba(127,127,127,.25); position: relative; }
  .scene .tray i { position: absolute; top: 2px; right: 3px; width: 6px; height: 6px; border-radius: 50%; background: #E5484D; }
  .scene .yd {
    width: 560px; margin: 8px 20px 0; backdrop-filter: blur(30px) saturate(1.5);
    box-shadow: 0 24px 60px rgba(10,14,30,.28), inset 0 0 0 1px var(--yd-line);
  }
`

// The fixture projects carry no status fields; the settings preview gives them some, all invented.
const settingsProjects = projects.map((p, i) => ({
  ...p,
  statusFields: i === 0
    ? [
      { id: 'F_s', name: 'Status', options: ['Backlog', 'Ready', 'In progress', 'In review', 'Shipped'] },
      { id: 'F_b', name: 'Bug Status', options: ['Triage', 'Fixing', 'Fixed'] },
    ]
    : [{ id: `F_${i}`, name: 'Status', options: ['Todo', 'Doing', 'Done'] }],
}))

function SettingsPreview() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  return (
    <SettingsView
      settings={settings} projects={settingsProjects} onChange={setSettings} onSignOut={async () => console.info('sign out')}
      onClose={() => console.info('back to board')}
    />
  )
}

function PanelPreview() {
  const now = today
  const updated = new Date(now.getTime() - 2 * 60_000).toISOString()
  return (
    <div className="scene">
      <style>{PANEL_SCENE}</style>
      <div className="bar"><span className="tray"><Icon name="issue-tracks" /><i /></span><span>Wed 16 Dec 11:36</span></div>
      <YourDay
        board={board} lastUpdated={updated} now={now} onOpen={(url) => console.info('open', url)}
        onOpenMain={() => console.info('open main')} onOpenSettings={() => console.info('open settings')}
        onQuit={() => console.info('quit')}
      />
    </div>
  )
}

// Dev-only preview with invented data: /preview.html, ?view=table|panel|settings, ?theme=dark, ?notice=offline|scope|auth.
function Preview() {
  const params = new URLSearchParams(location.search)
  const [theme, setTheme] = useState<'light' | 'dark'>(params.get('theme') === 'dark' ? 'dark' : 'light')
  const [filter, setFilter] = useState<string | null>(null)
  const [view, setView] = useState<'board' | 'table'>(params.get('view') === 'table' ? 'table' : 'board')
  const panel = params.get('view') === 'panel'
  const [hidden, setHidden] = useState<string[]>(['updated'])
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [updated] = useState(() => new Date(Date.now() - 2 * 60_000).toISOString())
  useEffect(() => { document.documentElement.dataset.theme = theme }, [theme])
  const kind = params.get('notice')
  const notice: ReadyNotice | null = kind === 'offline' ? { kind, since: updated }
    : kind === 'scope' ? { kind, missing: ['read:project'] } : kind === 'auth' ? { kind } : null
  if (panel) return <PanelPreview />
  if (params.get('view') === 'settings') return <SettingsPreview />

  return (
    <main className="app">
      <Header
        mode={board.mode} today={today} projects={projects} filterProjectId={filter} onFilter={setFilter}
        doneWindowDays={7} theme={theme} onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        onOpenSettings={() => {}} lastUpdated={updated} onRefresh={() => {}} notice={notice} onSignIn={() => {}}
        view={view} onView={setView} toolsSlot={setSlot}
      />
      {view === 'table'
        ? <TableView board={board} hidden={hidden} onHiddenChange={setHidden} onOpen={(url) => console.info('open', url)} menuHost={slot} />
        : <BoardView board={board} onOpen={(url) => console.info('open', url)} />}
    </main>
  )
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Preview />
  </React.StrictMode>,
)
