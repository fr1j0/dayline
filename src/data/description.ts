import { gql } from './graphql'

/**
 * One issue's or pull request's description, as plain text, fetched when its preview opens: the board's own fetch
 * leaves descriptions out, as every refresh would carry them all. One small request a card, remembered for the
 * session; an empty description is remembered too, as "".
 */
const QUERY = `query Description($id: ID!) {
  node(id: $id) { ... on Issue { bodyText } ... on PullRequest { bodyText } }
}`

const known = new Map<string, string>()
// Bumped by each sign-out: a request still on its way then is not remembered.
let session = 0

export async function fetchDescription(token: string, id: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const hit = known.get(id)
  if (hit !== undefined) return hit
  const started = session
  const data = await gql<{ node: { bodyText?: string } | null }>(token, QUERY, { id }, fetchImpl)
  const text = (data.node?.bodyText ?? '').trim()
  if (session === started) known.set(id, text)
  return text
}

/** Forgets every description: on sign-out. */
export function clearDescriptions(): void {
  session += 1
  known.clear()
}
