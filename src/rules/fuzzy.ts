/**
 * Where `query` matches `text`, as character positions: a run of letters when the text contains the
 * query (a word start preferred), else (from three letters) the letters in order; null when it does not match. `score` is
 * lower for better matches: 0 at a word start, 1 inside a word, 2 scattered.
 */
export function fuzzyMatch(text: string, query: string): { hits: number[]; score: number } | null {
  const q = query.trim().toLowerCase()
  if (!q) return { hits: [], score: 0 }
  const t = text.toLowerCase()
  const run = (at: number) => Array.from({ length: q.length }, (_, i) => at + i)
  for (let at = t.indexOf(q); at >= 0; at = t.indexOf(q, at + 1)) {
    if (at === 0 || /[\s\-_/:,(]/.test(t[at - 1])) return { hits: run(at), score: 0 }
  }
  const inside = t.indexOf(q)
  if (inside >= 0) return { hits: run(inside), score: 1 }
  // One or two letters scattered through a name match nearly everything; they need a run.
  if (q.replace(/ /g, '').length < 3) return null
  const hits: number[] = []
  let from = 0
  for (const ch of q) {
    if (ch === ' ') continue
    const at = t.indexOf(ch, from)
    if (at < 0) return null
    hits.push(at)
    from = at + 1
  }
  return { hits, score: 2 }
}
