import React, { useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { BoardView } from '../ui/board/BoardView'
import { Header } from '../ui/Header'
import { TableView } from '../ui/table/TableView'
import type { ReadyNotice } from '../state/viewState'
import { board, projects, today } from './fixtures'
import '../ui/theme.css'

// Dev-only preview with invented data: /preview.html, ?view=table, ?theme=dark, ?notice=offline|scope|auth.
function Preview() {
  const params = new URLSearchParams(location.search)
  const [theme, setTheme] = useState<'light' | 'dark'>(params.get('theme') === 'dark' ? 'dark' : 'light')
  const [filter, setFilter] = useState<string | null>(null)
  const [view, setView] = useState<'board' | 'table'>(params.get('view') === 'table' ? 'table' : 'board')
  const [hidden, setHidden] = useState<string[]>(['updated'])
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [updated] = useState(() => new Date(Date.now() - 2 * 60_000).toISOString())
  useEffect(() => { document.documentElement.dataset.theme = theme }, [theme])
  const kind = params.get('notice')
  const notice: ReadyNotice | null = kind === 'offline' ? { kind, since: updated }
    : kind === 'scope' ? { kind, missing: ['read:project'] } : kind === 'auth' ? { kind } : null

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
