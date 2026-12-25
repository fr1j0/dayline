export type NoteKind = 'New' | 'Improved' | 'Fixed'
/** One change of a version, as the update panel lists it. */
export interface UpdateNote { kind: NoteKind; title: string; detail: string | null }

/** A new version Dayline can offer: its number, the one running, and what changed since that one. */
export interface UpdateOffer {
  version: string
  current: string
  notes: UpdateNote[]
}

/** What the updater found: the plugin's update, or a fake in tests. */
export interface FoundVersion {
  version: string
  currentVersion: string
  /** Its own section of the changelog. */
  body?: string
  /** The latest versions' sections, its own included, for the versions an update skips. */
  changelog?: string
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

const KINDS: readonly NoteKind[] = ['New', 'Improved', 'Fixed']

/** "Fixed: Dates line up. In Flow too." as its kind, title and detail; without a kind of its own, the heading's. */
function noteFrom(text: string, heading: NoteKind): UpdateNote {
  const kind = KINDS.find((k) => text.startsWith(`${k}: `))
  const said = kind ? text.slice(kind.length + 2) : text
  // The title is the first sentence: a stop before a capital, so "13.1" and "..." end none.
  const [, title, detail] = /^(.*?)[.](?:\s+(?=["“]?\p{Lu})(.*))?$/u.exec(said) ?? [null, said, undefined]
  return { kind: kind ?? heading, title, detail: detail || null }
}

/**
 * The changelog's bullets, without the dash or the commit prefix Changesets writes ("34be63a: "). A note is written
 * "Kind: Title. Detail." (.changeset/README.md); one without a kind is new under Minor Changes, else a fix.
 */
export function notesFrom(body: string | undefined): UpdateNote[] {
  const notes: { text: string; heading: NoteKind }[] = []
  let heading: NoteKind = 'Fixed'
  let open = false
  for (const line of (body ?? '').split('\n')) {
    const text = line.trim()
    if (text.startsWith('- ')) {
      notes.push({ text: text.slice(2).replace(/^[0-9a-f]{7,40}: /, '').trim(), heading })
      open = true
    } else if (open && text && /^\s/.test(line)) {
      notes[notes.length - 1].text += ` ${text}`
    } else {
      open = false
      if (text.startsWith('#')) heading = /^### (Minor|Major) /.test(text) ? 'New' : 'Fixed'
    }
  }
  return notes.filter((n) => n.text).map((n) => noteFrom(n.text, n.heading))
}

/** The notes of every version after `current`, up to `version`, newest first. */
export function notesSince(changelog: string | undefined, current: string, version: string): UpdateNote[] {
  return (changelog ?? '').split(/^## /m).slice(1).flatMap((section) => {
    const of = section.split('\n', 1)[0]
    return isNewer(of, current) && !isNewer(of, version) ? notesFrom(section) : []
  })
}

/** What to offer: nothing when nothing was found, or when it is not newer than the version dismissed with Later. */
export function offerFrom(found: FoundVersion | null, skipped: string | null): UpdateOffer | null {
  if (!found) return null
  if (skipped !== null && !isNewer(found.version, skipped)) return null
  const since = notesSince(found.changelog, found.currentVersion, found.version)
  return { version: found.version, current: found.currentVersion, notes: since.length > 0 ? since : notesFrom(found.body) }
}
