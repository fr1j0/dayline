const ENDPOINT = 'https://api.github.com/graphql'

export class GithubError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'GithubError'
    this.status = status
  }
}

export class TokenScopeError extends Error {
  missing: string[]
  constructor(missing: string[]) {
    super(`The GitHub token is missing the ${missing.join(', ')} scope${missing.length === 1 ? '' : 's'}.`)
    this.name = 'TokenScopeError'
    this.missing = missing
  }
}

/** GitHub's rate limit is spent; nothing is fetched before `resetAt` (ISO). */
export class RateLimitError extends Error {
  resetAt: string
  constructor(resetAt: string) {
    super('GitHub rate limit reached')
    this.name = 'RateLimitError'
    this.resetAt = resetAt
  }
}

/** GitHub found a query too heavy to run (its resource limits). A smaller one, fewer items a page, usually passes. */
export class ResourceLimitError extends GithubError {
  constructor(message: string, status: number) {
    super(message, status)
    this.name = 'ResourceLimitError'
  }
}

/** Without a reset time, a minute is waited. */
const FALLBACK_WAIT_MS = 60_000

/** When the limit resets, from x-ratelimit-reset (epoch seconds). */
function resetAt(headers: Headers): string {
  const reset = Number(headers.get('x-ratelimit-reset'))
  return new Date(reset > 0 ? reset * 1000 : Date.now() + FALLBACK_WAIT_MS).toISOString()
}

interface GqlError { type?: string; message?: string }

const tooHeavy = (e: GqlError) =>
  e.type === 'RESOURCE_LIMITS_EXCEEDED' || /resource limits for this query exceeded/i.test(e.message ?? '')

// GitHub names the needed scopes as "requires one of the following scopes: ['read:project']".
function missingScopes(errors: GqlError[]): string[] {
  const found = new Set<string>()
  for (const e of errors) {
    const list = /requires one of the following scopes: \[([^\]]*)\]/.exec(e.message ?? '')?.[1] ?? ''
    for (const m of list.matchAll(/'([^']+)'/g)) found.add(m[1])
  }
  return [...found]
}

/** A request with no full answer by then is cancelled: a sync waits for each one, so one that hangs would hold up all. */
export const REQUEST_TIMEOUT_MS = 30_000

export async function gql<T>(
  token: string, query: string, variables: object, fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  // Raced, not only cancelled: the wait ends on time whatever the web view does with the signal.
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('GitHub took too long to answer'))
      abort.abort()
    }, REQUEST_TIMEOUT_MS)
  })
  try {
    return await Promise.race([request<T>(token, query, variables, fetchImpl, abort.signal), late])
  } finally {
    clearTimeout(timer)
  }
}

async function request<T>(
  token: string, query: string, variables: object, fetchImpl: typeof fetch, signal: AbortSignal,
): Promise<T> {
  const res = await fetchImpl(ENDPOINT, {
    method: 'POST',
    signal,
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  if (!res.ok) {
    if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
      throw new RateLimitError(resetAt(res.headers))
    }
    // A secondary rate limit (too many requests at once): requests remain, but GitHub asks to wait a while.
    if (res.status === 403 || res.status === 429) {
      const wait = Number(res.headers.get('retry-after'))
      const text = await res.text().catch(() => '')
      if (wait > 0 || /secondary rate limit/i.test(text)) {
        throw new RateLimitError(new Date(Date.now() + (wait > 0 ? wait * 1000 : FALLBACK_WAIT_MS)).toISOString())
      }
    }
    throw new GithubError(`GitHub answered ${res.status} ${res.statusText}`.trim(), res.status)
  }

  const body = (await res.json()) as { data?: T | null; errors?: GqlError[] }
  const errors = body.errors ?? []
  if (errors.some((e) => e.type === 'RATE_LIMITED')) throw new RateLimitError(resetAt(res.headers))
  if (errors.some((e) => e.type === 'INSUFFICIENT_SCOPES')) {
    const missing = missingScopes(errors)
    throw new TokenScopeError(missing.length > 0 ? missing : ['read:project'])
  }
  // A node the token cannot see comes back null with NOT_FOUND or FORBIDDEN
  // (for example an org with SAML); the rest of the data is still good.
  const partial = body.data != null && errors.every((e) => e.type === 'NOT_FOUND' || e.type === 'FORBIDDEN')
  if (errors.length > 0 && !partial && errors.some(tooHeavy)) {
    throw new ResourceLimitError(errors.map((e) => e.message ?? 'Unknown error').join('; '), res.status)
  }
  if (errors.length > 0 && !partial) throw new GithubError(errors.map((e) => e.message ?? 'Unknown error').join('; '), res.status)
  if (body.data == null) throw new GithubError('GitHub returned no data', res.status)
  return body.data
}
