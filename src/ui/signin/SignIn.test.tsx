import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const invokeMock = vi.fn()
const gqlMock = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invokeMock(...a) }))
vi.mock('../../data/graphql', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../data/graphql')>()),
  gql: (...a: unknown[]) => gqlMock(...a),
}))

import { GithubError } from '../../data/graphql'
import { SignIn } from './SignIn'

beforeEach(() => {
  invokeMock.mockReset()
  gqlMock.mockReset()
  invokeMock.mockResolvedValue(undefined)
})

function paste(value: string) {
  const input = screen.getByLabelText('Personal access token') as HTMLInputElement
  fireEvent.change(input, { target: { value } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  return input
}

describe('SignIn', () => {
  it('verifies a pasted token, saves it and clears the field', async () => {
    gqlMock.mockResolvedValue({ viewer: { login: 'sam-lee' } })
    const onSignedIn = vi.fn()
    render(<SignIn onSignedIn={onSignedIn} />)
    const input = paste('ghp_invented')
    await waitFor(() => expect(onSignedIn).toHaveBeenCalled())
    expect(invokeMock).toHaveBeenCalledWith('token_save', { token: 'ghp_invented' })
    expect(input.value).toBe('')
  })

  it('clears the field when GitHub refuses the token too', async () => {
    gqlMock.mockRejectedValue(new GithubError('GitHub answered 401', 401))
    const onSignedIn = vi.fn()
    render(<SignIn onSignedIn={onSignedIn} />)
    const input = paste('ghp_wrong')
    await screen.findByRole('alert')
    expect(input.value).toBe('')
    expect(onSignedIn).not.toHaveBeenCalled()
    expect(invokeMock).not.toHaveBeenCalledWith('token_save', expect.anything())
  })
})
