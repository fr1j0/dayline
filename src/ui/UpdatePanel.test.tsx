import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { UpdatesControl } from '../state/useUpdates'
import { megabytes, UpdatePanel } from './UpdatePanel'

export const updates = (over: Partial<UpdatesControl> = {}): UpdatesControl => ({
  offer: { version: '0.8.2', current: '0.8.1', notes: [
    { kind: 'Fixed', title: 'Dates line up', detail: null },
    { kind: 'New', title: 'Faster sync', detail: 'It asks for less.' },
    { kind: 'Fixed', title: 'Quieter footer', detail: null },
  ] },
  phase: 'idle', progress: { done: 0, total: null }, last: 'available',
  checkNow: vi.fn(), install: vi.fn(), cancel: vi.fn(), later: vi.fn(),
  ...over,
})

describe('megabytes', () => {
  it('reads in MB with one decimal', () => {
    expect(megabytes(4_300_000)).toBe('4.1')
    expect(megabytes(10_276_045)).toBe('9.8')
  })
})

describe('UpdatePanel', () => {
  it('offers the version: what you have, what is new, Later and Install and restart', () => {
    const u = updates()
    render(<UpdatePanel updates={u} onClose={() => {}} />)
    expect(screen.getByRole('heading', { name: 'Dayline 0.8.2' })).toBeInTheDocument()
    expect(screen.getByText('you have 0.8.1')).toBeInTheDocument()
    // Grouped by kind, new first, a kind with nothing left out.
    const groups = screen.getAllByRole('list').map((l) => [l.getAttribute('aria-label'), [...l.children].map((li) => li.textContent)])
    expect(groups).toEqual([['New', ['Faster syncIt asks for less.']], ['Fixed', ['Dates line up', 'Quieter footer']]])
    fireEvent.click(screen.getByRole('button', { name: 'Install and restart' }))
    expect(u.install).toHaveBeenCalled()
  })

  it('opens the release on GitHub', () => {
    const open = vi.fn()
    render(<UpdatePanel updates={updates()} onClose={() => {}} onOpen={open} />)
    fireEvent.click(screen.getByRole('link', { name: 'Release on GitHub' }))
    expect(open).toHaveBeenCalledWith('https://github.com/fr1j0/dayline/releases/tag/v0.8.2')
  })

  it('has no What\'s new list without notes', () => {
    render(<UpdatePanel updates={updates({ offer: { version: '0.8.2', current: '0.8.1', notes: [] } })} onClose={() => {}} />)
    expect(screen.queryByRole('region', { name: "What's new" })).toBeNull()
  })

  it('Later dismisses the version and closes the panel', () => {
    const u = updates()
    const close = vi.fn()
    render(<UpdatePanel updates={u} onClose={close} />)
    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    expect(u.later).toHaveBeenCalled()
    expect(close).toHaveBeenCalled()
  })

  it('downloading: how much, that Dayline restarts on its own, and Cancel', () => {
    const u = updates({ phase: 'downloading', progress: { done: 4_300_000, total: 10_276_045 } })
    render(<UpdatePanel updates={u} onClose={() => {}} />)
    expect(screen.getByText('4.1 of 9.8 MB')).toBeInTheDocument()
    expect(screen.getByText("Dayline restarts on its own when it's done. Your board and settings stay as they are.")).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(u.cancel).toHaveBeenCalled()
  })

  it('downloading with no known size says only how much so far', () => {
    render(<UpdatePanel updates={updates({ phase: 'downloading', progress: { done: 4_300_000, total: null } })} onClose={() => {}} />)
    expect(screen.getByText('4.1 MB')).toBeInTheDocument()
  })

  it('failed: says Dayline is unchanged, and Try again installs again', () => {
    const u = updates({ phase: 'failed' })
    render(<UpdatePanel updates={u} onClose={() => {}} />)
    expect(screen.getByText("The update couldn't be installed. Dayline is unchanged.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(u.install).toHaveBeenCalled()
  })

  it('installing: says so, with nothing to cancel', () => {
    render(<UpdatePanel updates={updates({ phase: 'installing' })} onClose={() => {}} />)
    expect(screen.getByRole('status')).toHaveTextContent('Installing. Dayline restarts in a moment.')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('installed but not restarted: asks to quit and reopen, and offers no second install', () => {
    render(<UpdatePanel updates={updates({ phase: 'installed' })} onClose={() => {}} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Dayline 0.8.2 is installed. Quit and reopen Dayline to use it.')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('lists two notes that read the same', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<UpdatePanel updates={updates({ offer: { version: '0.8.2', current: '0.8.1', notes: [{ kind: 'Fixed', title: 'Fixes', detail: null }, { kind: 'Fixed', title: 'Fixes', detail: null }] } })} onClose={() => {}} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })
})
