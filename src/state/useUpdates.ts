import { invoke } from '@tauri-apps/api/core'
import { check } from '@tauri-apps/plugin-updater'
import { useCallback, useEffect, useRef, useState } from 'react'
import { offerFrom, type FoundVersion, type UpdateOffer } from '../rules/updates'
import type { Settings } from './settings'

/** A new version the updater found, ready to download and install. */
export interface FoundUpdate extends FoundVersion {
  download(onProgress: (done: number, total: number | null) => void): Promise<void>
  install(): Promise<void>
}

/** What the hook needs from the updater: the plugin in the app, a fake in tests. */
export interface UpdaterApi {
  check(): Promise<FoundUpdate | null>
  restart(): Promise<void>
}

/** `installed` is an update put in place that could not restart Dayline: quitting and reopening finishes it. */
export type UpdatePhase = 'idle' | 'downloading' | 'installing' | 'installed' | 'failed'
export type LastCheck = 'never' | 'checking' | 'latest' | 'available' | 'failed'

export interface UpdatesControl {
  offer: UpdateOffer | null
  phase: UpdatePhase
  progress: { done: number; total: number | null }
  last: LastCheck
  checkNow(): void
  install(): void
  cancel(): void
  later(): void
}

/** How old the last good check may get before the next. */
export const CHECK_EVERY_MS = 60 * 60 * 1000
/** How often that age is looked at. By the clock: a timer of the whole hour would stand still while the Mac sleeps. */
export const LOOK_EVERY_MS = 5 * 60 * 1000

/** Tauri's updater plugin: it fetches the manifest and the archive and checks the signature, all in Rust. */
export const pluginApi: UpdaterApi = {
  async check() {
    const u = await check()
    if (!u) return null
    return {
      version: u.version,
      currentVersion: u.currentVersion,
      body: u.body,
      changelog: typeof u.rawJson?.changelog === 'string' ? u.rawJson.changelog : undefined,
      async download(onProgress) {
        let done = 0
        let total: number | null = null
        await u.download((e) => {
          if (e.event === 'Started') total = e.data.contentLength ?? null
          if (e.event === 'Progress') done += e.data.chunkLength
          onProgress(done, total)
        })
      },
      install: () => u.install(),
    }
  },
  restart: () => invoke('app_restart'),
}

/**
 * New versions: checked at launch and every hour when automatic (as Dayline is opened, if that hour passed
 * meanwhile), and on Check now; one check at a time. A failed check is quiet, and tried again within minutes. `prefs` is null until the stored settings load, and nothing is checked on its own before then, so a
 * stored "automatic off" or dismissed version holds from launch. Check now offers even a dismissed version. Install downloads with progress, installs and restarts Dayline, and nothing is
 * checked meanwhile. Cancel goes back to the offer: a download that ends after it installs nothing (the plugin cannot
 * stop one), and Install takes that same download up again. Once it installs, there is no Cancel. Later hides that
 * version.
 */
export function useUpdates(
  prefs: Settings['updates'] | null, onSkip: (version: string) => void, api: UpdaterApi = pluginApi,
): UpdatesControl {
  const [offer, setOffer] = useState<UpdateOffer | null>(null)
  const [phase, setPhase] = useState<UpdatePhase>('idle')
  const [progress, setProgress] = useState<{ done: number; total: number | null }>({ done: 0, total: null })
  const [last, setLast] = useState<LastCheck>('never')
  const found = useRef<FoundUpdate | null>(null)
  const checking = useRef(false)
  const checkedAt = useRef<number | null>(null)
  const generation = useRef(0)
  // From Install until Cancel or a failure. A ref, so a check on its timer sees it too.
  const busy = useRef<'no' | 'downloading' | 'installing'>('no')
  const download = useRef<{ of: FoundUpdate; ended: Promise<void>; progress: { done: number; total: number | null } } | null>(null)
  const latest = useRef({ api, skipped: prefs?.skipped ?? null })
  latest.current = { api, skipped: prefs?.skipped ?? null }

  const check = useCallback((asked: boolean) => {
    if (checking.current || busy.current !== 'no') return
    checking.current = true
    setLast('checking')
    latest.current.api.check().then(
      (f) => {
        checkedAt.current = Date.now()
        found.current = f
        setOffer(offerFrom(f, asked ? null : latest.current.skipped))
        setLast(f ? 'available' : 'latest')
      },
      () => setLast('failed'),
    ).finally(() => { checking.current = false })
  }, [])

  const checkNow = useCallback(() => check(true), [check])
  const auto = prefs?.auto ?? false
  useEffect(() => {
    if (!auto) return
    check(false)
    const look = () => {
      if (checkedAt.current === null || Date.now() - checkedAt.current >= CHECK_EVERY_MS) check(false)
    }
    const timer = setInterval(look, LOOK_EVERY_MS)
    window.addEventListener('focus', look)
    window.addEventListener('online', look)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', look)
      window.removeEventListener('online', look)
    }
  }, [auto, check])

  const install = useCallback(() => {
    const update = found.current
    if (!update || busy.current !== 'no') return
    const mine = ++generation.current
    const current = () => generation.current === mine
    busy.current = 'downloading'
    setPhase('downloading')
    let run = download.current
    if (run?.of !== update) {
      const started = { of: update, ended: Promise.resolve(), progress: { done: 0, total: null as number | null } }
      started.ended = update.download((done, total) => {
        started.progress = { done, total }
        if (download.current === started && busy.current === 'downloading') setProgress(started.progress)
      })
      // A failed download is not one to take up again, cancelled or not.
      started.ended.catch(() => { if (download.current === started) download.current = null })
      download.current = run = started
    }
    setProgress(run.progress)
    const go = async () => {
      await run.ended
      if (!current()) return
      busy.current = 'installing'
      setPhase('installing')
      await update.install()
      await latest.current.api.restart().catch(() => setPhase('installed'))
    }
    go().catch(() => {
      if (!current()) return
      busy.current = 'no'
      setPhase('failed')
    })
  }, [])

  const cancel = useCallback(() => {
    if (busy.current === 'installing') return
    busy.current = 'no'
    generation.current++
    setPhase('idle')
  }, [])

  const later = useCallback(() => {
    if (offer) onSkip(offer.version)
    setOffer(null)
  }, [offer, onSkip])

  return { offer, phase, progress, last, checkNow, install, cancel, later }
}
