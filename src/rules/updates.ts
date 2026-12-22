/** A new version Dayline can offer: its number, the one running, and its changelog lines. */
export interface UpdateOffer {
  version: string
  current: string
  notes: string[]
}

/** What the updater found: the plugin's update, or a fake in tests. */
export interface FoundVersion {
  version: string
  currentVersion: string
  body?: string
}

const parts = (v: string): number[] | null => {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v.trim())
  return m ? m.slice(1).map(Number) : null
}

/** a is a later x.y.z than b; anything unreadable is never newer. */
export function isNewer(a: string, b: string): boolean {
  const x = parts(a)
  const y = parts(b)
  if (!x || !y) return false
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

/** The changelog's bullets, each on one line, without the dash or the commit prefix Changesets writes ("34be63a: "). */
export function notesFrom(body: string | undefined): string[] {
  const notes: string[] = []
  let open = false
  for (const line of (body ?? '').split('\n')) {
    const text = line.trim()
    if (text.startsWith('- ')) {
      notes.push(text.slice(2).replace(/^[0-9a-f]{7,40}: /, '').trim())
      open = true
    } else if (open && text && /^\s/.test(line)) {
      notes[notes.length - 1] += ` ${text}`
    } else {
      open = false
    }
  }
  return notes.filter(Boolean)
}

/** What to offer: nothing when nothing was found, or when it is not newer than the version dismissed with Later. */
export function offerFrom(found: FoundVersion | null, skipped: string | null): UpdateOffer | null {
  if (!found) return null
  if (skipped !== null && !isNewer(found.version, skipped)) return null
  return { version: found.version, current: found.currentVersion, notes: notesFrom(found.body) }
}
