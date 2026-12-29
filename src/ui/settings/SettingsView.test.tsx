import { describe, it, expect, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ProjectMeta } from '../../domain/types'
import { DEFAULT_SETTINGS, type Settings } from '../../state/settings'
import type { UpdatesControl } from '../../state/useUpdates'
import type { LoginItemControl } from '../../state/useLoginItem'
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
  const onQuit = vi.fn()
  render(<SettingsView settings={settings} projects={projects} onChange={onChange} onSignOut={onSignOut} onClose={onClose} onQuit={onQuit} />)
  return { onChange, onSignOut, onClose, onQuit, last: (): Settings => onChange.mock.calls[onChange.mock.calls.length - 1][0] }
}

/** The lane checked in a status option's segmented control. */
const laneIn = (scope: HTMLElement, name: string) =>
  within(within(scope).getByRole('radiogroup', { name })).getAllByRole('radio').find((r) => (r as HTMLInputElement).checked)!.closest('label')!.textContent

describe('SettingsView', () => {
  it('shows what counts as mine, including review requests to my teams', () => {
    const { last } = setup()
    const group = screen.getByRole('group', { name: 'What counts as mine' })
    const box = (name: string) => within(group).getByRole('switch', { name })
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

  it('turns off review requests to my teams while reviews are off', () => {
    setup({ ...DEFAULT_SETTINGS, mine: { ...DEFAULT_SETTINGS.mine, reviews: false } })
    expect(screen.getByRole('switch', { name: 'Include review requests to my teams' })).toBeDisabled()
  })

  it('lists every status option with a lane, guessed when nothing is saved', () => {
    setup()
    const app = screen.getByRole('group', { name: 'Acme App' })
    expect(laneIn(app, 'Status: Backlog')).toBe('Next')
    expect(laneIn(app, 'Status: In review')).toBe('In progress')
    expect(laneIn(app, 'Status: Shipped')).toBe('Done')
    expect(laneIn(app, 'Bug Status: Triage')).toBe('Next')
    expect(laneIn(app, 'Bug Status: Fixed')).toBe('Done')
    const ds = screen.getByRole('group', { name: 'Design system' })
    expect(laneIn(ds, 'Status: Doing')).toBe('In progress')
    expect(within(within(app).getByRole('radiogroup', { name: 'Status: Backlog' })).getAllByRole('radio').map((r) => r.closest('label')!.textContent))
      .toEqual(['Next', 'In progress', 'Done'])
  })

  it('saves a lane change, keeping the other saved mappings', () => {
    const saved: Settings = { ...DEFAULT_SETTINGS, statusMappings: { P_app: { Status: { Backlog: 'progress' } } } }
    const { last } = setup(saved)
    const app = screen.getByRole('group', { name: 'Acme App' })
    expect(laneIn(app, 'Status: Backlog')).toBe('In progress')
    fireEvent.click(within(within(app).getByRole('radiogroup', { name: 'Bug Status: Triage' })).getByRole('radio', { name: 'Done' }))
    expect(last().statusMappings).toEqual({ P_app: { Status: { Backlog: 'progress' }, 'Bug Status': { Triage: 'done' } } })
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

  it('steps the days with − and +, stopping at 1 and 30', () => {
    const { last } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'More days' }))
    expect(last().doneWindowDays).toBe(8)
    fireEvent.click(screen.getByRole('button', { name: 'Fewer days' }))
    expect(last().doneWindowDays).toBe(6)
    cleanup()
    setup({ ...DEFAULT_SETTINGS, doneWindowDays: 30 })
    expect(screen.getByRole('button', { name: 'More days' })).toBeDisabled()
    cleanup()
    setup({ ...DEFAULT_SETTINGS, doneWindowDays: 1 })
    expect(screen.getByRole('button', { name: 'Fewer days' })).toBeDisabled()
  })

  it('has a switch for notifications, one for each kind, how often they come, and whether Dayline in use holds them', () => {
    const { last } = setup()
    const group = screen.getByRole('group', { name: 'Notifications' })
    const boxes = within(group).getAllByRole('switch')
    expect(boxes.map((b) => [b.closest('label')!.textContent, (b as HTMLInputElement).checked])).toEqual([
      ['Send notifications', true],
      ['Someone requests my review', true], ['My pull request is approved or needs changes', true],
      ['Checks fail on my work', false], ['My work becomes overdue', false],
      ['Also while I’m using Dayline', false],
    ])
    fireEvent.click(boxes[1])
    expect(last().notifications).toEqual({ checksFailed: false, reviewed: true, reviewRequested: false, overdue: false })
    const often = within(group).getByRole('radiogroup', { name: 'How often, at most' })
    expect(within(often).getAllByRole('radio').map((r) => [r.closest('label')!.textContent, (r as HTMLInputElement).checked]))
      .toEqual([['Every refresh', false], ['Hourly', true], ['Every 4 hours', false]])
    fireEvent.click(within(often).getByRole('radio', { name: 'Every 4 hours' }))
    expect(last().notify).toEqual({ on: true, every: 'fourHours', whileOpen: false })
    fireEvent.click(boxes[5])
    expect(last().notify).toEqual({ on: true, every: 'hour', whileOpen: true })
    fireEvent.click(boxes[0])
    expect(last().notify).toEqual({ on: false, every: 'hour', whileOpen: false })
  })

  it('switched off, notifications leave only their own switch', () => {
    setup({ ...DEFAULT_SETTINGS, notify: { ...DEFAULT_SETTINGS.notify, on: false } })
    const group = screen.getByRole('group', { name: 'Notifications' })
    expect(within(group).getAllByRole('switch')).toHaveLength(1)
    expect(within(group).queryByRole('radiogroup')).toBeNull()
  })

  it('chooses the theme: System, Daylight or Night shift', () => {
    const { last } = setup()
    const theme = screen.getByRole('radiogroup', { name: 'Theme' })
    expect(within(theme).getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual(['System', 'Daylight', 'Night shift'])
    expect(within(theme).getByRole('radio', { name: 'System' })).toBeChecked()
    fireEvent.click(within(theme).getByRole('radio', { name: 'Night shift' }))
    expect(last().theme).toBe('dark')
  })

  it('chooses the day the week starts on, Monday by default', () => {
    const { last } = setup()
    const start = screen.getByRole('radiogroup', { name: 'Week starts on' })
    expect(within(start).getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual(['Monday', 'Sunday'])
    expect(within(start).getByRole('radio', { name: 'Monday' })).toBeChecked()
    fireEvent.click(within(start).getByRole('radio', { name: 'Sunday' }))
    expect(last().weekStart).toBe('sunday')
  })

  it('shows weekends in the week bar with a switch, off by default', () => {
    const { last } = setup()
    const weekends = screen.getByRole('switch', { name: 'Show weekends' })
    expect(weekends).not.toBeChecked()
    fireEvent.click(weekends)
    expect(last().showWeekends).toBe(true)
    fireEvent.click(screen.getByRole('switch', { name: 'Artwork under folded groups' }))
    expect(last().artworks).toBe(false)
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

  it('gives every lane group its own radio name, so one row\'s choice never clears another\'s', () => {
    setup()
    const names = screen.getAllByRole('radiogroup').filter((g) => g.getAttribute('aria-label') !== 'Theme')
      .map((g) => within(g).getAllByRole('radio')[0].getAttribute('name'))
    expect(new Set(names).size).toBe(names.length)
  })

  it('has no legends: every section heading is a heading inside its card', () => {
    const { container } = render(<SettingsView settings={DEFAULT_SETTINGS} projects={projects} onChange={() => {}} onSignOut={async () => {}} onClose={() => {}} onQuit={() => {}} />)
    expect(container.querySelector('fieldset, legend')).toBeNull()
    const secs = [...container.querySelectorAll('.st-sec')]
    expect(secs.map((s) => s.firstElementChild!.tagName)).toEqual(secs.map(() => 'H2'))
    expect(secs.map((s) => s.firstElementChild!.textContent))
      .toEqual(['What counts as mine', 'Lanes', 'Done', 'Notifications', 'Appearance', 'Account'])
  })

  it('leaves out status fields with no options, and a project with none left; a lone field goes unnamed', () => {
    const withEmpty = [
      meta('P_x', 'Acme Ops', [
        { id: 'F1', name: 'Status', options: ['Backlog', 'Done'] },
        { id: 'F2', name: 'AC status', options: [] },
        { id: 'F3', name: 'Bug Status', options: [] },
      ]),
      meta('P_y', 'Empty board', [{ id: 'F4', name: 'Status', options: [] }]),
    ]
    render(<SettingsView settings={DEFAULT_SETTINGS} projects={withEmpty} onChange={() => {}} onSignOut={async () => {}} onClose={() => {}} onQuit={() => {}} />)
    const ops = screen.getByRole('group', { name: 'Acme Ops' })
    expect(ops.querySelector('.st-field')).toBeNull()
    expect(ops).not.toHaveTextContent('AC status')
    expect(ops).not.toHaveTextContent('Bug Status')
    expect(screen.queryByRole('group', { name: 'Empty board' })).toBeNull()
  })

  it('names a project\'s status field once above its rows, only when it has more than one', () => {
    setup()
    const app = screen.getByRole('group', { name: 'Acme App' })
    expect([...app.querySelectorAll('.st-field')].map((f) => f.textContent)).toEqual(['Status', 'Bug Status'])
    expect(screen.getByRole('group', { name: 'Design system' }).querySelector('.st-field')).toBeNull()
  })

  it('goes back to the board with the button or Escape', () => {
    const { onClose } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Back to board' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('marks its Esc as handled, so the window does not also close on it (the app skips a handled Esc)', () => {
    const { onClose } = setup()
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    document.body.dispatchEvent(esc)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(esc.defaultPrevented).toBe(true)
  })

  it('leaves an Esc something else already handled alone', () => {
    const { onClose } = setup()
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    esc.preventDefault()
    document.body.dispatchEvent(esc)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('heads with the way back and its title only, no second Dayline brand', () => {
    const { container } = render(<SettingsView settings={DEFAULT_SETTINGS} projects={projects} onChange={() => {}} onSignOut={async () => {}} onClose={() => {}} onQuit={() => {}} />)
    expect(container.querySelector('.st-head .brand')).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back to board' })).toBeInTheDocument()
  })

  it('spells its Esc cap as every other one does', () => {
    const { container } = render(<SettingsView settings={DEFAULT_SETTINGS} projects={projects} onChange={() => {}} onSignOut={async () => {}} onClose={() => {}} onQuit={() => {}} />)
    expect(container.querySelector('.st-head kbd')).toHaveTextContent(/^Esc$/)
    expect(screen.getByRole('button', { name: 'Back to board' })).toHaveAttribute('aria-keyshortcuts', 'Escape')
  })

  it('ends with Quit Dayline, its key beside it', () => {
    const { onQuit } = setup()
    const quit = screen.getByRole('button', { name: 'Quit Dayline' })
    expect(quit).toHaveAttribute('aria-keyshortcuts', 'Meta+Q')
    expect(quit.querySelector('kbd')).toHaveTextContent('⌘Q')
    fireEvent.click(quit)
    expect(onQuit).toHaveBeenCalledTimes(1)
  })

  it('says when no project has a status field yet', () => {
    const onChange = vi.fn()
    render(<SettingsView settings={DEFAULT_SETTINGS} projects={[]} onChange={onChange} onSignOut={async () => {}} onClose={() => {}} onQuit={() => {}} />)
    expect(screen.getByText(/No projects yet/)).toBeInTheDocument()
  })
})

describe('Settings › App', () => {
  const control = (over: Partial<UpdatesControl> = {}): UpdatesControl => ({
    offer: null, phase: 'idle', progress: { done: 0, total: null }, last: 'never',
    checkNow: vi.fn(), install: vi.fn(), cancel: vi.fn(), later: vi.fn(), ...over,
  })
  const show = (updates: UpdatesControl, onChange = vi.fn(), login?: LoginItemControl) => {
    render(
      <SettingsView
        settings={DEFAULT_SETTINGS} projects={[]} onChange={onChange} onSignOut={async () => {}} onClose={() => {}}
        onQuit={() => {}} updates={updates} login={login}
      />,
    )
    return onChange
  }

  it('comes before Account, with the automatic switch on by default', () => {
    show(control())
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings.indexOf('App')).toBe(headings.indexOf('Account') - 1)
    expect(screen.getByRole('switch', { name: 'Check for updates automatically' })).toBeChecked()
  })

  it('Open Dayline at login shows what macOS says and turns it on', () => {
    const set = vi.fn()
    show(control(), vi.fn(), { on: false, failed: false, set })
    const login = screen.getByRole('switch', { name: 'Open Dayline at login' })
    expect(login).not.toBeChecked()
    fireEvent.click(login)
    expect(set).toHaveBeenCalledWith(true)
  })

  it('Open Dayline at login waits for macOS to say whether it is on', () => {
    show(control(), vi.fn(), { on: null, failed: false, set: vi.fn() })
    expect(screen.getByRole('switch', { name: 'Open Dayline at login' })).toBeDisabled()
  })

  it('says so when macOS refuses the change', () => {
    show(control(), vi.fn(), { on: false, failed: true, set: vi.fn() })
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't change this. Try again.")
  })

  it('the switch turns automatic checks off', () => {
    const onChange = show(control())
    fireEvent.click(screen.getByRole('switch', { name: 'Check for updates automatically' }))
    expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_SETTINGS, updates: { auto: false, skipped: null } })
  })

  it('Check now checks', () => {
    const c = control()
    show(c)
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }))
    expect(c.checkNow).toHaveBeenCalled()
  })

  it('Check now is unavailable while checking', () => {
    show(control({ last: 'checking' }))
    expect(screen.getByRole('button', { name: 'Check now' })).toBeDisabled()
  })

  it('says the result of the last check', () => {
    for (const [last, text] of [
      ['latest', "You're on the latest version"],
      ['failed', "Couldn't check for updates"],
    ] as const) {
      const { unmount: u } = render(
        <SettingsView settings={DEFAULT_SETTINGS} projects={[]} onChange={() => {}} onSignOut={async () => {}} onClose={() => {}} onQuit={() => {}} updates={control({ last })} />,
      )
      expect(screen.getByText(text)).toBeInTheDocument()
      u()
    }
    show(control({ last: 'available', offer: { version: '0.8.2', current: '0.8.1', notes: [] } }))
    expect(screen.getByText('0.8.2 is available')).toBeInTheDocument()
  })

  it('marks a status it does not know, until a lane is chosen or its guess is kept', () => {
    const parked = [meta('P_ops', 'Ops', [{ id: 'F1', name: 'Status', options: ['Backlog', 'Parked'] }])]
    const onChange = vi.fn()
    const view = (settings: Settings) => (
      <SettingsView settings={settings} projects={parked} onChange={onChange} onSignOut={async () => {}} onClose={() => {}} onQuit={() => {}} />
    )
    const { rerender } = render(view(DEFAULT_SETTINGS))
    // One mark: Backlog is a name it knows.
    const keep = screen.getByRole('button', { name: /^Keep / })
    expect(keep).toHaveAccessibleName('Keep Next for Parked')
    expect(keep.closest('.st-row')).toHaveTextContent('Not sure')
    keep.focus()
    fireEvent.click(keep)
    const saved: Settings = onChange.mock.calls[0][0]
    expect(saved.statusMappings).toEqual({ P_ops: { Status: { Parked: 'next' } } })
    rerender(view(saved))
    expect(screen.queryByRole('button', { name: /^Keep / })).toBeNull()
    expect(screen.queryByText('Not sure')).toBeNull()
    // The button is gone: the keyboard goes on from the lane it kept.
    expect(within(screen.getByRole('radiogroup', { name: 'Status: Parked' })).getByRole('radio', { name: 'Next' })).toHaveFocus()
  })
})
