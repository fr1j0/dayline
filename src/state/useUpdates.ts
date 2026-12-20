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

export type UpdatePhase = 'idle' | 'downloading' | 'failed'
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

export const CHECK_EVERY_MS = 6 * 60 * 60 * 1000

/** Tauri's updater plugin: it fetches the manifest and the archive and checks the signature, all in Rust. */
export const pluginApi: UpdaterApi = {
  async check() {
    const u = await check()
    if (!u) return null
    return {
      version: u.version,
      currentVersion: u.currentVersion,
      body: u.body,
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
 * New versions: checked at launch and every 6 hours when automatic, and on Check now; one check at a time. A failed
 * check is quiet. `prefs` is null until the stored settings load, and nothing is checked on its own before then, so a
 * stored "automatic off" or dismissed version holds from launch. Check now offers even a dismissed version. Install downloads with progress, installs and restarts Dayline; Cancel goes back to the offer, and a
 * download that ends after it installs nothing (the plugin cannot stop one). Later hides that version.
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
  const generation = useRef(0)
  const latest = useRef({ api, skipped: prefs?.skipped ?? null })
  latest.current = { api, skipped: prefs?.skipped ?? null }

  const check = useCallback((asked: boolean) => {
    if (checking.current) return
    checking.current = true
    setLast('checking')
    latest.current.api.check().then(
      (f) => {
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
    const timer = setInterval(() => check(false), CHECK_EVERY_MS)
    return () => clearInterval(timer)
  }, [auto, check])

  const install = useCallback(() => {
    const update = found.current
    if (!update) return
    const mine = ++generation.current
    const current = () => generation.current === mine
    setPhase('downloading')
    setProgress({ done: 0, total: null })
    update.download((done, total) => { if (current()) setProgress({ done, total }) })
      .then(async () => {
        if (!current()) return
        await update.install()
        await latest.current.api.restart()
      })
      .catch(() => { if (current()) setPhase('failed') })
  }, [])

  const cancel = useCallback(() => {
    generation.current++
    setPhase('idle')
  }, [])

  const later = useCallback(() => {
    if (offer) onSkip(offer.version)
    setOffer(null)
  }, [offer, onSkip])

  return { offer, phase, progress, last, checkNow, install, cancel, later }
}
