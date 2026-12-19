/**
 * GitHub Projects' filter syntax, one qualifier at a time: `field:value`, commas for OR, `-` to exclude,
 * `no:field` and `has:field`, comparisons and ranges, and plain words or quoted phrases as a title search.
 */

export type Op = '=' | '>' | '>=' | '<' | '<=' | 'range'

export interface Qualifier {
  /** The text the chip shows: trimmed, otherwise as typed. */
  text: string
  kind: 'field' | 'has' | 'no' | 'title'
  /** Lowercased; '' for a title search. */
  field: string
  negated: boolean
  op: Op
  /** OR'd, quotes removed; a range is exactly [from, to], '*' for an open end. */
  values: string[]
  /** A syntax problem, in words, or null. */
  error: string | null
}

/** Splits `text` on `sep` where it is outside double quotes. */
function splitOutside(text: string, sep: (ch: string) => boolean): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (const ch of text) {
    if (ch === '"') quoted = !quoted
    if (!quoted && sep(ch)) { out.push(cur); cur = '' } else cur += ch
  }
  out.push(cur)
  return out
}

/** Pasted text into chip texts: split on whitespace outside quotes. */
export function splitQuery(text: string): string[] {
  return splitOutside(text, (ch) => /\s/.test(ch)).filter((t) => t !== '')
}

/** The index of the first colon outside quotes, before any whitespace; -1 if none. */
function colonAt(text: string): number {
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') quoted = !quoted
    else if (!quoted && /\s/.test(ch)) return -1
    else if (!quoted && ch === ':') return i
  }
  return -1
}

/**
 * A field name and a colon outside quotes, the value right after it (or nothing yet): the text is a qualifier, not
 * title words. "size: m", with a space, is the bar's own "Size: Medium".
 */
export function looksLikeQualifier(text: string): boolean {
  const t = text.trim()
  const at = colonAt(t)
  return at > (t.startsWith('-') ? 1 : 0) && !/\s/.test(text.slice(text.indexOf(t) + at + 1, text.indexOf(t) + at + 2))
}

const unquote = (v: string) => (v.length >= 2 && v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1) : v.replace(/"/g, ''))

export function parseQualifier(raw: string): Qualifier {
  const text = raw.trim()
  const negated = text.startsWith('-') && text.length > 1
  const body = negated ? text.slice(1) : text
  const at = colonAt(body)
  if (at <= 0) {
    return { text, kind: 'title', field: '', negated, op: '=', values: [unquote(body)], error: null }
  }
  const name = body.slice(0, at).toLowerCase()
  let rest = body.slice(at + 1)
  const base = { text, field: name, negated }
  if (rest.trim() === '') return { ...base, kind: 'field', op: '=', values: [], error: `A value is missing after “${body.slice(0, at)}:”` }
  if (name === 'no' || name === 'has') {
    return { text, kind: name, field: unquote(rest).toLowerCase(), negated, op: '=', values: [], error: null }
  }
  let op: Op = '='
  const prefix = /^(>=|<=|>|<)/.exec(rest)?.[1] as Op | undefined
  if (prefix) { op = prefix; rest = rest.slice(prefix.length) }
  const range = !prefix && !rest.startsWith('"') ? /^(.+?)\.\.(.+)$/.exec(rest) : null
  if (range) return { ...base, kind: 'field', op: 'range', values: [unquote(range[1]), unquote(range[2])], error: null }
  // A space outside quotes: two qualifiers typed as one ("label:bug -status:Done"), or a value missing its quotes.
  if (splitOutside(rest.trim(), (ch) => /\s/.test(ch)).length > 1) {
    return { ...base, kind: 'field', op, values: [rest], error: 'Put quotes around a value with spaces, or add each filter as its own chip' }
  }
  const values = splitOutside(rest, (ch) => ch === ',').map(unquote).filter((v) => v !== '')
  if (values.length === 0) return { ...base, kind: 'field', op, values, error: `A value is missing after “${body.slice(0, at)}:”` }
  return { ...base, kind: 'field', op, values, error: null }
}
