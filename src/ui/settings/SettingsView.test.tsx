import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ProjectMeta } from '../../domain/types'
import { DEFAULT_SETTINGS, type Settings } from '../../state/settings'
import { SettingsView } from './SettingsView'

// Invented projects.
function meta(id: string, title: string, statusFields: ProjectMeta['statusFields']): ProjectMeta {
  return {
    id, number: 1, title, owner: 'acme', url: `https://github.com/orgs/acme/projects/1`, colorIndex: 0, statusFields,
    iteration: null, size: null, estimateFieldName: null, targetDateFieldName: null, priority: null,
  }
}
const projects = [
  meta('P_app', 'Acme App', [
    { id: 'F1', name: 'Status', options: ['Backlog', 'In review', 'Shipped'] },
    { id: 'F2', name: 'Bug Status', options: ['Triage', 'Fixed'] },
  ]),
  meta('P_ds', 'Design system', [{ id: 'F3', name: 'Status', options: ['Todo', 'Doing'] }]),
]

function setup(settings: Settings = DEFAULT_SETTINGS) {
  const onChange = vi.fn()
  const onSignOut = vi.fn(async () => {})
  const onClose = vi.fn()
  render(<SettingsView settings={settings} projects={projects} onChange={onChange} onSignOut={onSignOut} onClose={onClose} />)
  return { onChange, onSignOut, onClose, last: (): Settings => onChange.mock.calls[onChange.mock.calls.length - 1][0] }
}

describe('SettingsView', () => {
  it('shows what counts as mine, including review requests to my teams', () => {
    const { last } = setup()
    const group = screen.getByRole('group', { name: 'What counts as mine' })
    const box = (name: string) => within(group).getByRole('checkbox', { name })
    expect(box('Assigned to me')).toBeChecked()
    expect(box('Pull requests waiting for my review')).toBeChecked()
    expect(box('Include review requests to my teams')).not.toBeChecked()
    expect(box('Created by me')).not.toBeChecked()
    expect(box('Mentions me')).not.toBeChecked()
    fireEvent.click(box('Created by me'))
    expect(last().mine).toEqual({ ...DEFAULT_SETTINGS.mine, created: true })
    fireEvent.click(box('Include review requests to my teams'))
    expect(last().mine.teamReviews).toBe(true)
  })

  it('lists every status option with a lane, guessed when nothing is saved', () => {
    setup()
    const app = screen.getByRole('group', { name: 'Acme App' })
    const lane = (name: string) => within(app).getByRole('combobox', { name }) as HTMLSelectElement
    expect(lane('Status: Backlog').value).toBe('next')
    expect(lane('Status: In review').value).toBe('progress')
    expect(lane('Status: Shipped').value).toBe('done')
    expect(lane('Bug Status: Triage').value).toBe('next')
    expect(lane('Bug Status: Fixed').value).toBe('done')
    const ds = screen.getByRole('group', { name: 'Design system' })
    expect((within(ds).getByRole('combobox', { name: 'Status: Doing' }) as HTMLSelectElement).value).toBe('progress')
    expect(within(lane('Status: Backlog')).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['Next', 'In progress', 'Done'])
  })

  it('saves a lane change, keeping the other saved mappings', () => {
    const saved: Settings = { ...DEFAULT_SETTINGS, statusMappings: { P_app: { Status: { Backlog: 'progress' } } } }
    const { last } = setup(saved)
    const app = screen.getByRole('group', { name: 'Acme App' })
    expect((within(app).getByRole('combobox', { name: 'Status: Backlog' }) as HTMLSelectElement).value).toBe('progress')
    fireEvent.change(within(app).getByRole('combobox', { name: 'Bug Status: Fixed' }), { target: { value: 'done' } })
    expect(last().statusMappings).toEqual({ P_app: { Status: { Backlog: 'progress' }, 'Bug Status': { Fixed: 'done' } } })
  })

  it('sets how many days Done covers, from 1 to 30, on blur or Enter', () => {
    const { onChange, last } = setup()
    const days = screen.getByRole('spinbutton', { name: 'Done covers the last N days' })
    expect(days).toHaveAttribute('min', '1')
    expect(days).toHaveAttribute('max', '30')
    expect(days).toHaveValue(7)
    fireEvent.change(days, { target: { value: '1' } })
    fireEvent.change(days, { target: { value: '14' } })
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.blur(days)
    expect(last().doneWindowDays).toBe(14)
    fireEvent.change(days, { target: { value: '21' } })
    fireEvent.keyDown(days, { key: 'Enter' })
    expect(last().doneWindowDays).toBe(21)
    onChange.mockClear()
    fireEvent.change(days, { target: { value: '45' } })
    fireEvent.blur(days)
    expect(onChange).not.toHaveBeenCalled()
    expect(days).toHaveValue(7)
  })

  it('has the three notification toggles', () => {
    const { last } = setup()
    const group = screen.getByRole('group', { name: 'Notifications' })
    const boxes = within(group).getAllByRole('checkbox')
    expect(boxes.map((b) => b.closest('label')!.textContent)).toEqual([
      'Checks fail on my work', 'Someone requests my review', 'My work becomes overdue',
    ])
    boxes.forEach((b) => expect(b).toBeChecked())
    fireEvent.click(boxes[1])
    expect(last().notifications).toEqual({ checksFailed: true, reviewRequested: false, overdue: true })
  })

  it('chooses the theme: System, Daylight or Night shift', () => {
    const { last } = setup()
    const theme = screen.getByRole('combobox', { name: 'Theme' }) as HTMLSelectElement
    expect(within(theme).getAllByRole('option').map((o) => o.textContent)).toEqual(['System', 'Daylight', 'Night shift'])
    expect(theme.value).toBe('system')
    fireEvent.change(theme, { target: { value: 'dark' } })
    expect(last().theme).toBe('dark')
  })

  it('signs out', () => {
    const { onSignOut } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(onSignOut).toHaveBeenCalledTimes(1)
  })

  it('says so when signing out fails', async () => {
    const { onSignOut } = setup()
    onSignOut.mockRejectedValueOnce(new Error('keychain'))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not sign out. Try again.'))
  })

  it('gives every lane select a valid, unique id', () => {
    setup()
    const ids = screen.getAllByRole('combobox').map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    ids.forEach((id) => expect(id).toMatch(/^[\w:-]+$/))
  })

  it('goes back to the board with the button or Escape', () => {
    const { onClose } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Back to board' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('says when no project has a status field yet', () => {
    const onChange = vi.fn()
    render(<SettingsView settings={DEFAULT_SETTINGS} projects={[]} onChange={onChange} onSignOut={async () => {}} onClose={() => {}} />)
    expect(screen.getByText(/No projects yet/)).toBeInTheDocument()
  })
})
