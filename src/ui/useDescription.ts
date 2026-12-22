import { useEffect, useState } from 'react'

/** Loading, failed, or loaded with its text (null for none). */
export type Description = { state: 'loading' | 'failed' } | { state: 'loaded'; text: string | null }

/** An item's description, fetched when its details open. Without `load` there is none to show. */
export function useDescription(id: string, load?: (id: string) => Promise<string | null>): Description {
  const [description, setDescription] = useState<Description>(load ? { state: 'loading' } : { state: 'loaded', text: null })
  useEffect(() => {
    if (!load) return
    let live = true
    setDescription({ state: 'loading' })
    load(id).then(
      (t) => { if (live) setDescription({ state: 'loaded', text: t?.trim() || null }) },
      () => { if (live) setDescription({ state: 'failed' }) },
    )
    return () => { live = false }
  }, [id, load])
  return description
}

/** What stands in for a description that is not there. */
export const missingText = (d: Description) => (d.state === 'failed' ? "Couldn't load the description" : 'No description')
