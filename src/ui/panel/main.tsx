import React, { useEffect, useRef } from 'react'
import ReactDOM from 'react-dom/client'
import { invoke } from '@tauri-apps/api/core'
import { LogicalSize } from '@tauri-apps/api/dpi'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { openUrl } from '@tauri-apps/plugin-opener'
import { useMyWork } from '../../state/useMyWork'
import { useEffectiveTheme } from '../theme'
import { YourDay, YourDayMessage } from './YourDay'
import '../theme.css'

const PANEL_WIDTH = 560

const openMain = () => { invoke('show_main').catch(() => console.warn('Could not open Dayline')) }
const openSettings = () => { invoke('open_settings').catch(() => console.warn('Could not open the settings')) }
const quit = () => { invoke('app_quit').catch(() => console.warn('Could not quit Dayline')) }

function open(url: string) {
  openUrl(url).catch(() => console.warn('Could not open the link'))
  getCurrentWindow().hide().catch(() => {})
}

/** Keeps the window as tall as the panel, so the rounded vibrancy fits the content exactly. */
function useFitWindow(ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      getCurrentWindow().setSize(new LogicalSize(PANEL_WIDTH, Math.ceil(el.getBoundingClientRect().height)))
        .catch(() => console.warn('Could not size the panel'))
    }
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
}

function Panel() {
  // The panel never fetches: it reads the cache the main window writes and follows its changes.
  const { state, lastUpdated, settings } = useMyWork('panel')
  useEffectiveTheme(settings.theme)
  const root = useRef<HTMLDivElement>(null)
  useFitWindow(root)

  const footer = { lastUpdated, onOpenMain: openMain, onOpenSettings: openSettings, onQuit: quit }
  return (
    <div ref={root}>
      {state.kind === 'ready'
        ? <YourDay board={state.board} onOpen={open} {...footer} />
        : (
          <YourDayMessage {...footer}>
            {state.kind === 'signed_out' ? 'Sign in to Dayline to see your day.'
              : state.kind === 'loading' ? 'Loading your work.'
              : state.message}
          </YourDayMessage>
        )}
    </div>
  )
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Panel />
  </React.StrictMode>,
)
