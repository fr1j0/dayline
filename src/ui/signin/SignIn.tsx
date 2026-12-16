import { useState, type FormEvent } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { GithubError, TokenScopeError, gql } from '../../data/graphql'
import { VIEWER_QUERY } from '../../data/queries'
import { Icon } from '../Icon'

function describe(e: unknown): string {
  if (e instanceof TokenScopeError) return "This token can't read projects. Add the read:project scope."
  if (e instanceof GithubError && e.status === 401) return 'GitHub refused this token. Check that you copied all of it.'
  if (typeof e === 'string') return e
  if (e instanceof TypeError) return 'Could not reach GitHub. Check your connection and try again.'
  return e instanceof Error ? e.message : 'Sign-in failed. Try again.'
}

/** Checks the token with GitHub, then keeps it in the Keychain. */
async function verifyAndSave(token: string): Promise<void> {
  await gql<{ viewer: { login: string } }>(token, VIEWER_QUERY, {})
  await invoke('token_save', { token })
}

export function SignIn({ onSignedIn }: { onSignedIn(): void }) {
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState<'cli' | 'paste' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async (kind: 'cli' | 'paste', getToken: () => Promise<string>) => {
    setBusy(kind)
    setError(null)
    try {
      await verifyAndSave(await getToken())
      setToken('')
      onSignedIn()
    } catch (e) {
      setError(describe(e))
    } finally {
      // The pasted token never stays in the form, whether it worked or not.
      if (kind === 'paste') setToken('')
      setBusy(null)
    }
  }

  const onPaste = (e: FormEvent) => {
    e.preventDefault()
    const value = token.trim()
    if (value) void run('paste', async () => value)
  }

  return (
    <main className="center">
      <div className="panel">
        <h1>Sign in to GitHub</h1>
        <p>Dayline shows the issues, pull requests and reviews that are yours across your projects. It only reads; it never changes anything on GitHub.</p>
        <button
          type="button" className="bt primary wide" disabled={busy !== null}
          onClick={() => void run('cli', () => invoke<string>('token_from_gh_cli'))}
        >
          <Icon name="mark-github" />{busy === 'cli' ? 'Checking your login' : 'Use my GitHub CLI login'}
        </button>
        <div className="or">or paste a token</div>
        <form onSubmit={onPaste}>
          <label htmlFor="token">Personal access token</label>
          <div className="row">
            <input
              id="token" type="password" autoComplete="off" spellCheck={false} value={token}
              onChange={(e) => setToken(e.target.value)} placeholder="ghp_ or github_pat_"
            />
            <button type="submit" className="bt" disabled={busy !== null || token.trim() === ''}>
              <Icon name="key" />{busy === 'paste' ? 'Checking' : 'Sign in'}
            </button>
          </div>
          <div className="hint">A classic token needs the repo and read:project scopes. The token stays in your Mac's Keychain.</div>
        </form>
        {error && <div className="err" role="alert"><Icon name="alert" />{error}</div>}
      </div>
    </main>
  )
}
