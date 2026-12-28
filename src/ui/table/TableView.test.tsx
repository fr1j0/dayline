import { describe, it, expect, vi } from 'vitest'
import { Viewer } from '../viewer'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import octicons from '@primer/octicons'
import type { Board, Card, Lane, ParentSummary, ProjectValues, PullSignal, RowKind, WorkItem } from '../../domain/types'
import type { CardChange } from '../../rules/changed'
import { COLUMNS, TableView } from './TableView'

const today = new Date(2026, 11, 16, 9, 30)

function values(over: Partial<ProjectValues> = {}): ProjectValues {
  return {
    projectId: 'P1', updatedAt: '2026-12-15T10:00:00Z', status: null, iterationId: null, size: null, estimate: null,
    targetDate: null, priority: null, ...over,
  }
}

function item(number: number, title: string, over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: `I_${number}`, kind: 'issue', number, repo: 'acme/app', title,
    url: `https://github.com/acme/app/issues/${number}`, state: 'open', closedReason: null, closedAt: null,
    updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [], reasons: ['assigned'], projectValues: [values()],
    parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [], ...over,
  }
}

function card(it: WorkItem, row: RowKind, lane: Lane, over: Partial<Card> = {}): Card {
  return {
    key: it.id, item: it, row, lane, isBug: row === 'bugs', project: { id: 'P1', title: 'Acme App', colorIndex: 0 },
    alsoIn: 0, signal: null, parent: null, ...over,
  }
}

function board(cells: Partial<Record<RowKind, Partial<Record<Lane, Card[]>>>>): Board {
  const lanes = (r: RowKind) => ({ next: [], progress: [], done: [], ...cells[r] })
  return {
    mode: { kind: 'week', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], todayIndex: 2, doneSince: '2026-12-09' },
    cells: { bugs: lanes('bugs'), work: lanes('work'), reviews: lanes('reviews') },
    needsYou: 0, generatedAt: today.toISOString(),
  }
}

const noop = () => {}
const titles = () => screen.queryAllByRole('button', { name: /^#\d+ / }).map((b) => b.textContent)
const pull = (over: Partial<PullSignal>): PullSignal => ({
  number: 525, url: 'https://github.com/acme/app/pull/525', state: 'open', isDraft: false, checks: 'none',
  reviewDecision: null, ...over,
})

describe('TableView: what a refresh changed', () => {
  it('tints a row that is new or changed group and says so, and outlines just the cell that changed', () => {
    const mark = (over: Partial<CardChange>): CardChange => ({ was: null, isNew: false, from: null, parts: new Set(), ...over })
    const b = board({ work: { next: [card(item(1, 'Fresh'), 'work', 'next')], progress: [
      card(item(2, 'Started'), 'work', 'progress'),
      card(item(3, 'Broken', { pulls: [pull({ checks: 'fail' })], projectValues: [values({ status: { option: 'Ready', updatedAt: '' } as never })] }), 'work', 'progress'),
    ] } })
    const changes = new Map([['I_1', mark({ isNew: true })], ['I_2', mark({ from: 'next' })], ['I_3', mark({ parts: new Set(['status', 'checks:525']) })]])
    const { container } = render(<TableView board={b} hidden={[]} onHiddenChange={noop} changes={changes} fading />)
    const row = (key: string) => container.querySelector(`tr[data-row="${key}"]`)!
    expect(row('I_1')).toHaveClass('chg-row')
    expect(row('I_1').querySelector('.chg-tag')).toHaveTextContent(/^New$/)
    expect(row('I_2').querySelector('.chg-tag.next')).toHaveTextContent(/^From Next$/)
    expect(row('I_3')).not.toHaveClass('chg-row')
    expect([...row('I_3').querySelectorAll('.chg')].map((e) => e.textContent)).toEqual(['Ready', 'Failing'])
    expect(container.querySelector('table')).toHaveClass('chg-fading')
  })
})

describe('TableView', () => {
  it('groups In progress, Next, Done in that order, with Done folded to its header and count', () => {
    const b = board({
      work: {
        next: [card(item(1, 'Next work'), 'work', 'next')],
        progress: [card(item(2, 'Progress work'), 'work', 'progress')],
        done: [card(item(3, 'Done work'), 'work', 'done'), card(item(4, 'Done too'), 'work', 'done')],
      },
    })
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    const groups = screen.getAllByRole('button', { name: /^(In progress|Next|Done this week)/ })
    expect(groups.map((g) => g.textContent)).toEqual(['In progress1', 'Next1', 'Done this week2'])
    expect(groups[2]).toHaveAttribute('aria-expanded', 'false')
    expect(titles()).toEqual(['#2 Progress work', '#1 Next work'])
    // Each group is a section heading holding its fold control, not a row like the others.
    expect(screen.getByRole('heading', { name: /^In progress/ })).toContainElement(groups[0])
    expect(groups[0].closest('tr')).not.toHaveClass('row')

    fireEvent.click(groups[2])
    expect(titles()).toEqual(['#2 Progress work', '#1 Next work', '#3 Done work', '#4 Done too'])
  })

  it('puts bug rows first within a group', () => {
    const b = board({
      work: { next: [card(item(1, 'A task'), 'work', 'next')] },
      bugs: { next: [card(item(2, 'A bug', { issueType: 'Bug' }), 'bugs', 'next')] },
    })
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    expect(titles()).toEqual(['#2 A bug', '#1 A task'])
  })

  it('marks a bug row with the bug icon before its number, not an accent stripe', () => {
    const b = board({ bugs: { next: [card(item(2, 'A bug', { issueType: 'Bug' }), 'bugs', 'next')] } })
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    const title = screen.getByRole('button', { name: '#2 A bug' })
    const icon = title.previousElementSibling!
    expect(icon.tagName.toLowerCase()).toBe('svg')
    expect(icon).toHaveClass('i-bad')
    expect(title.closest('tr')!.className).not.toMatch(/bug/)
  })

  it('expands a parent row into its indented sub-issue rows', () => {
    const kids: ParentSummary['children'] = [
      { item: item(11, 'Child one', { pulls: [pull({ checks: 'fail' })] }), lane: 'progress', mine: true, checksFailing: true, targetDate: null },
      { item: item(12, 'Child two'), lane: 'next', mine: true, checksFailing: false, targetDate: null },
    ]
    const parent: ParentSummary = { done: 0, progress: 1, next: 1, total: 2, bugCount: 0, unfetched: 0, children: kids }
    const b = board({ work: { progress: [card(item(10, 'Parent'), 'work', 'progress', { parent })] } })
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    expect(titles()).toEqual(['#10 Parent'])

    const expand = screen.getByRole('button', { name: 'Show sub-issues of #10' })
    expect(expand).toHaveAttribute('aria-expanded', 'false')
    // The control is a chevron beside the "0 of 2" progress, not at the start of the row.
    expect(expand.previousElementSibling).toHaveClass('mbc')
    // One chevron that turns with the fold (CSS rotates it a quarter left while folded).
    const chevron = /d="([^"]+)"/.exec(octicons['chevron-down'].heights[16]!.path)![1]
    expect(expand.querySelector('svg')).toHaveClass('chev')
    expect(expand.querySelector('path')!.getAttribute('d')).toBe(chevron)
    const parentRow = expand.closest('tr')!
    expect(parentRow.querySelector('.ct')!.firstElementChild!.tagName.toLowerCase()).toBe('svg')
    fireEvent.click(expand)
    expect(expand).toHaveAttribute('aria-expanded', 'true')
    expect(titles()).toEqual(['#10 Parent', '#11 Child one', '#12 Child two'])
    const child = screen.getByRole('button', { name: '#11 Child one' }).closest('tr')!
    expect(child).toHaveClass('child')
    expect(within(child).getByText('Failing').closest('.ck')).toHaveClass('bad')
    expect(child.querySelector('.ck.bad svg')).not.toBeNull()
  })

  it('sorts by target date ascending with nulls last, then descending', () => {
    const at = (n: number, date: string | null) => card(item(n, `Item ${n}`, { projectValues: [values({ targetDate: date })] }), 'work', 'next')
    const b = board({ work: { next: [at(1, null), at(2, '2026-12-30'), at(3, '2026-12-18')] } })
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    const header = screen.getByRole('button', { name: /Target date/ })

    fireEvent.click(header)
    expect(header.closest('th')).toHaveAttribute('aria-sort', 'ascending')
    expect(titles()).toEqual(['#3 Item 3', '#2 Item 2', '#1 Item 1'])

    fireEvent.click(header)
    expect(header.closest('th')).toHaveAttribute('aria-sort', 'descending')
    expect(titles()).toEqual(['#2 Item 2', '#3 Item 3', '#1 Item 1'])
  })

  it('hides hidden columns and toggles them from the Columns menu', () => {
    const onHiddenChange = vi.fn()
    const b = board({ work: { next: [card(item(1, 'A task'), 'work', 'next')] } })
    render(<TableView board={b} hidden={['updated']} onHiddenChange={onHiddenChange} />)
    expect(screen.queryByRole('columnheader', { name: /Updated/ })).toBeNull()
    expect(screen.getByRole('columnheader', { name: /Target date/ })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
    const menu = screen.getByRole('menu', { name: 'Columns' })
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Title' })).toHaveAttribute('aria-disabled', 'true')
    const updated = within(menu).getByRole('menuitemcheckbox', { name: 'Updated' })
    expect(updated).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(updated)
    expect(onHiddenChange).toHaveBeenCalledWith([])
  })

  it('lays the Columns menu out as a count, then icon, name and switch per column, Title locked', () => {
    const b = board({ work: { next: [card(item(1, 'A task'), 'work', 'next')] } })
    render(<TableView board={b} hidden={['updated', 'size']} onHiddenChange={noop} />)
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
    const menu = screen.getByRole('menu', { name: 'Columns' })
    expect(menu.querySelector('.cols-n')).toHaveTextContent('7 of 9 shown')
    const rows = within(menu).getAllByRole('menuitemcheckbox')
    expect(rows.map((r) => r.textContent)).toEqual(COLUMNS.map((c) => c.label))
    for (const r of rows) expect(r.querySelector('.col-ic')).not.toBeNull()
    // Title: a lock, no switch. The rest: a switch that is on exactly when the column shows.
    expect(rows[0].querySelector('.col-lock')).not.toBeNull()
    expect(rows[0].querySelector('.sw')).toBeNull()
    for (const r of rows.slice(1)) {
      expect(r.querySelector('.sw')!.classList.contains('on')).toBe(r.getAttribute('aria-checked') === 'true')
    }
  })

  it('resets the columns to the default from the menu, and offers nothing to reset at the default', () => {
    const onHiddenChange = vi.fn()
    const b = board({ work: { next: [card(item(1, 'A task'), 'work', 'next')] } })
    const { rerender } = render(<TableView board={b} hidden={['size']} onHiddenChange={onHiddenChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
    const reset = () => within(screen.getByRole('menu', { name: 'Columns' })).getByRole('menuitem', { name: 'Reset to default' })
    expect(reset()).not.toHaveAttribute('aria-disabled')
    fireEvent.click(reset())
    expect(onHiddenChange).toHaveBeenCalledWith(['updated'])
    rerender(<TableView board={b} hidden={['updated']} onHiddenChange={onHiddenChange} />)
    expect(reset()).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(reset())
    expect(onHiddenChange).toHaveBeenCalledTimes(1)
  })

  it('walks the Columns menu with the arrows, Reset last', () => {
    const b = board({ work: { next: [card(item(1, 'A task'), 'work', 'next')] } })
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
    const menu = screen.getByRole('menu', { name: 'Columns' })
    expect(document.activeElement).toHaveAccessibleName('Project')
    for (let i = 0; i < 12; i++) fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement).toHaveAccessibleName('Reset to default')
  })

  it("shows the project's own status option, or No status", () => {
    const b = board({
      work: {
        next: [
          card(item(1, 'Has status', { projectValues: [values({ status: { fieldName: 'Status', option: 'Ready' } })] }),
            'work', 'next'),
          card(item(2, 'Unsorted idea'), 'work', 'next'),
        ],
      },
    })
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    const row = (n: number) => screen.getByRole('button', { name: new RegExp(`^#${n} `) }).closest('tr')!
    expect(within(row(1)).getByText('Ready')).toHaveClass('pl')
    expect(within(row(1)).queryByText('Next')).toBeNull()
    expect(within(row(2)).getByText('No status')).toHaveClass('fa')
  })

  it('colours a status chip by its value, the same in every lane', () => {
    const withStatus = (n: number, option: string, lane: 'next' | 'progress', statusLane: 'next' | 'progress') => ({
      ...card(item(n, `Item ${n}`, { projectValues: [values({ status: { fieldName: 'Status', option } })] }), 'work', lane),
      statusLane,
    })
    const b = board({
      work: {
        next: [withStatus(1, 'Backlog', 'next', 'next')],
        progress: [
          withStatus(2, 'Backlog', 'progress', 'next'), withStatus(3, 'In progress', 'progress', 'progress'),
          withStatus(4, 'In review', 'progress', 'progress'),
        ],
      },
    })
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    const chip = (n: number, text: string) =>
      within(screen.getByRole('button', { name: new RegExp(`^#${n} `) }).closest('tr')!).getByText(text)
    // The board's colours: Backlog in Next's blue, In progress in its amber, a review in purple.
    expect(chip(1, 'Backlog').className).toBe('pl next')
    expect(chip(2, 'Backlog').className).toBe('pl next')
    expect(chip(3, 'In progress').className).toBe('pl doing')
    expect(chip(4, 'In review').className).toBe('pl review')
  })

  it('moves focus through the row titles with J and K', () => {
    const b = board({ work: { next: [card(item(1, 'One'), 'work', 'next'), card(item(2, 'Two'), 'work', 'next')] } })
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    fireEvent.keyDown(document.body, { key: 'j' })
    fireEvent.keyDown(document.body, { key: 'j' })
    expect(document.activeElement).toHaveTextContent('#2 Two')
    fireEvent.keyDown(document.body, { key: 'k' })
    expect(document.activeElement).toHaveTextContent('#1 One')
  })

  describe('sorting', () => {
    const at = (n: number, date: string | null, row: RowKind = 'work', over: Partial<Card> = {}) =>
      card(item(n, `Item ${n}`, { projectValues: [values({ targetDate: date })] }), row, 'next', over)

    it('returns to board order on the third click', () => {
      const b = board({ work: { next: [at(1, null), at(2, '2026-12-30'), at(3, '2026-12-18')] } })
      render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
      const header = screen.getByRole('button', { name: /Target date/ })
      fireEvent.click(header)
      fireEvent.click(header)
      fireEvent.click(header)
      expect(header.closest('th')).toHaveAttribute('aria-sort', 'none')
      expect(titles()).toEqual(['#1 Item 1', '#2 Item 2', '#3 Item 3'])
    })

    it('drops the sort when its column is hidden', () => {
      const b = board({ work: { next: [at(1, null), at(2, '2026-12-30'), at(3, '2026-12-18')] } })
      const { rerender } = render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
      fireEvent.click(screen.getByRole('button', { name: /Target date/ }))
      expect(titles()).toEqual(['#3 Item 3', '#2 Item 2', '#1 Item 1'])
      rerender(<TableView board={b} hidden={['target']} onHiddenChange={noop} />)
      expect(titles()).toEqual(['#1 Item 1', '#2 Item 2', '#3 Item 3'])
      expect(screen.getAllByRole('columnheader').every((th) => th.getAttribute('aria-sort') === 'none')).toBe(true)
    })

    it('keeps bugs first under an ascending sort, even with a later target date', () => {
      const b = board({
        work: { next: [at(1, '2026-12-18')] },
        bugs: { next: [at(2, '2026-12-30', 'bugs')] },
      })
      render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
      fireEvent.click(screen.getByRole('button', { name: /Target date/ }))
      expect(titles()).toEqual(['#2 Item 2', '#1 Item 1'])
    })

    it('keeps sub-issue rows directly under their parent while sorted', () => {
      const kids: ParentSummary['children'] = [
        { item: item(11, 'Child one', { projectValues: [values({ targetDate: '2027-02-01' })] }), lane: 'next', mine: true, checksFailing: false, targetDate: '2027-02-01' },
        { item: item(12, 'Child two', { projectValues: [values({ targetDate: '2026-12-17' })] }), lane: 'next', mine: true, checksFailing: false, targetDate: '2026-12-17' },
      ]
      const parent: ParentSummary = { done: 0, progress: 0, next: 2, total: 2, bugCount: 0, unfetched: 0, children: kids }
      const b = board({ work: { next: [at(1, '2026-12-20'), at(10, '2026-12-25', 'work', { parent }), at(3, '2026-12-18')] } })
      render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
      fireEvent.click(screen.getByRole('button', { name: 'Show sub-issues of #10' }))
      fireEvent.click(screen.getByRole('button', { name: /Target date/ }))
      expect(titles()).toEqual(['#3 Item 3', '#1 Item 1', '#10 Item 10', '#11 Child one', '#12 Child two'])
      fireEvent.click(screen.getByRole('button', { name: /Target date/ }))
      expect(titles()).toEqual(['#10 Item 10', '#11 Child one', '#12 Child two', '#1 Item 1', '#3 Item 3'])
    })
  })

  it("opens a row's issue from its number, without opening the row", () => {
    const onOpen = vi.fn()
    const { container } = render(
      <TableView board={board({ work: { progress: [card(item(7, 'Seven'), 'work', 'progress')] } })} hidden={[]} onHiddenChange={noop} onOpen={onOpen} />)
    fireEvent.click(screen.getByText('#7'))
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/issues/7')
    expect(container.querySelector('tr.rd')).toBeNull()
  })

  it('opens a pull request from its number, without opening the row', () => {
    const onOpen = vi.fn()
    const it1 = item(7, 'Has a pull', { pulls: [pull({ number: 525 })] })
    const { container } = render(
      <TableView board={board({ work: { progress: [card(it1, 'work', 'progress')] } })} hidden={[]} onHiddenChange={noop} onOpen={onOpen} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open #525 on GitHub' }))
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/pull/525')
    expect(container.querySelector('tr.rd')).toBeNull()
  })

  it('splits pull requests into two columns, Pull request and Checks, each with its own heading', () => {
    render(<TableView board={board({})} hidden={[]} onHiddenChange={noop} />)
    const heads = screen.getAllByRole('columnheader').map((th) => th.textContent)
    expect(heads).toContain('Pull request')
    expect(heads).toContain('Checks')
    expect(heads.indexOf('Checks')).toBe(heads.indexOf('Pull request') + 1)
    expect(screen.queryByRole('columnheader', { name: /^PR$/ })).toBeNull()
  })

  it('lines each pull request up with its checks pill, two at most, then +N', () => {
    const pulls = [
      pull({ number: 117, checks: 'fail' }), pull({ number: 1143, checks: 'pending' }), pull({ number: 9, checks: 'pass' }),
    ]
    const b = board({ work: { next: [card(item(1, 'Many pulls', { pulls }), 'work', 'next')] } })
    const { container } = render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    const row = screen.getByRole('button', { name: '#1 Many pulls' }).closest('tr')!
    const prLines = [...row.querySelectorAll('.c-prs .pr-line')].map((l) => l.textContent)
    expect(prLines).toEqual(['#117', '#1143', '+1'])
    // The numbers sit in tabular figures, so they line up down the column.
    expect(container.querySelector('.c-prs .pr-n')).toBeTruthy()
    const checks = [...row.querySelectorAll('.c-checks .pr-line')]
    expect(checks.map((l) => l.textContent)).toEqual(['Failing', 'Running'])
    expect(checks[0].querySelector('.ck')).toHaveClass('bad')
    expect(checks[1].querySelector('.ck')).toHaveClass('due')
  })

  it('says Passing quietly, leaves a pull with no checks empty, and puts a review request on its own line', () => {
    const passing = card(item(1, 'Passing', { pulls: [pull({ number: 3, checks: 'pass' })] }), 'work', 'next')
    const quiet = card(item(2, 'Quiet', { pulls: [pull({ number: 4, checks: 'none' })] }), 'work', 'next')
    const review = {
      ...card(item(5, 'Review me', { kind: 'pr', pulls: [pull({ number: 5, checks: 'fail' })], people: [{ login: 'sam-q', avatarUrl: 'data:image/svg+xml,a' }] }), 'reviews', 'next'),
      signal: { kind: 'from' as const, text: 'From sam-q', tone: 'review' as const },
    }
    const b = board({ work: { next: [passing, quiet] }, reviews: { next: [review] } })
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    const cellOf = (title: string) => screen.getByRole('button', { name: new RegExp(title) }).closest('tr')!.querySelector('.c-checks')!
    expect(cellOf('Passing').querySelector('.ck')).toHaveClass('ok')
    expect(cellOf('Quiet').textContent).toBe('')
    const lines = [...cellOf('Review me').querySelectorAll('.pr-line')].map((l) => l.textContent)
    expect(lines).toEqual(['Failing', 'From sam-q'])
    expect(cellOf('Review me').querySelector('img.av')).toHaveAttribute('width', '16')
  })

  it('shows and hides each of the two columns from the Columns menu', () => {
    const onHiddenChange = vi.fn()
    render(<TableView board={board({})} hidden={['checks']} onHiddenChange={onHiddenChange} />)
    expect(screen.queryByRole('columnheader', { name: 'Checks' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Columns/ }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'Pull request' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Checks' }))
    expect(onHiddenChange).toHaveBeenCalledWith([])
  })

  it('fades the table sideways when it scrolls, instead of a scroll bar', () => {
    const { container } = render(<TableView board={board({})} hidden={[]} onHiddenChange={noop} />)
    const wrap = container.querySelector('.tw-wrap') as HTMLElement
    for (const [k, v] of Object.entries({ scrollWidth: 1400, clientWidth: 1000, scrollLeft: 0 })) {
      Object.defineProperty(wrap, k, { configurable: true, value: v, writable: true })
    }
    fireEvent.scroll(wrap)
    expect(wrap).toHaveClass('more-right')
    expect(wrap).toHaveClass('fade-xy')
    // The ring sits on an outer box the fade does not mask.
    expect(wrap.parentElement).toHaveClass('tw')
  })

  it('starts the top fade under the sticky head, at its measured height', () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'THEAD' ? 41 : 0
    })
    const { container } = render(<TableView board={board({})} hidden={[]} onHiddenChange={noop} />)
    expect((container.querySelector('.tw-wrap') as HTMLElement).style.getPropertyValue('--hh')).toBe('41px')
    spy.mockRestore()
  })

  it('watches the head itself, so its height follows it whenever it mounts or resizes', () => {
    let height = 37
    const spy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'THEAD' ? height : 0
    })
    const watched: { el: Element; fire(): void }[] = []
    class Watch {
      constructor(private cb: () => void) {}
      observe(el: Element) { watched.push({ el, fire: () => this.cb() }) }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', Watch)
    const { container } = render(<TableView board={board({})} hidden={[]} onHiddenChange={noop} />)
    const wrap = container.querySelector('.tw-wrap') as HTMLElement
    const head = watched.find((w) => w.el.tagName === 'THEAD')
    expect(head).toBeDefined()
    expect(wrap.style.getPropertyValue('--hh')).toBe('37px')
    height = 44
    head!.fire()
    expect(wrap.style.getPropertyValue('--hh')).toBe('44px')
    spy.mockRestore()
    vi.unstubAllGlobals()
  })

  it('puts scope="col" on the column headers', () => {
    render(<TableView board={board({})} hidden={[]} onHiddenChange={noop} />)
    for (const th of screen.getAllByRole('columnheader')) expect(th).toHaveAttribute('scope', 'col')
  })

  it('closes the Columns menu on Tab without holding focus back', () => {
    render(<TableView board={board({})} hidden={[]} onHiddenChange={noop} />)
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
    const tab = fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab' })
    expect(tab).toBe(true) // not prevented, so focus moves on as usual
    expect(screen.queryByRole('menu')).toBeNull()
  })


})

describe("TableView's expanded row", () => {
  const details = (n: number) => screen.queryByRole('region', { name: new RegExp(`^Details of #${n} `) })
  const rowOf = (n: number) => screen.getByRole('button', { name: new RegExp(`^#${n} `) }).closest('tr')!
  const two = () => board({ work: { next: [card(item(1, 'One'), 'work', 'next'), card(item(2, 'Two'), 'work', 'next')] } })

  it('opens a row\'s details under it on a click anywhere in the row, and shuts them on a second click', () => {
    const onOpen = vi.fn()
    render(<TableView board={two()} hidden={[]} onHiddenChange={noop} onOpen={onOpen} />)
    expect(details(2)).toBeNull()
    fireEvent.click(rowOf(2).querySelector('td:last-child')!)
    const region = details(2)!
    // Its own row, right under the clicked one; the click stays in the app.
    expect(region.closest('tr')).toBe(rowOf(2).nextElementSibling)
    expect(rowOf(2)).toHaveClass('open')
    expect(screen.getByRole('button', { name: '#2 Two' })).toHaveAttribute('aria-expanded', 'true')
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.click(rowOf(2).querySelector('td:last-child')!)
    expect(details(2)).toBeNull()
    expect(rowOf(2)).not.toHaveClass('open')
  })

  it('keeps one row open: a click on another moves the details there', () => {
    render(<TableView board={two()} hidden={[]} onHiddenChange={noop} />)
    fireEvent.click(screen.getByRole('button', { name: '#1 One' }))
    expect(details(1)).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '#2 Two' }))
    expect(details(1)).toBeNull()
    expect(details(2)).not.toBeNull()
  })

  it('closes on Esc, focus back on the title, and the Esc goes no further (the window stays)', () => {
    const outer = vi.fn()
    window.addEventListener('keydown', outer)
    render(<TableView board={two()} hidden={[]} onHiddenChange={noop} />)
    fireEvent.click(screen.getByRole('button', { name: '#2 Two' }))
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(details(2)).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '#2 Two' }))
    expect(outer).not.toHaveBeenCalled()
    window.removeEventListener('keydown', outer)
  })

  it('leaves Esc to a text field, or to an open menu, while a row is open', () => {
    render(<><input aria-label="Filter" /><TableView board={two()} hidden={[]} onHiddenChange={noop} /></>)
    fireEvent.click(screen.getByRole('button', { name: '#2 Two' }))
    const input = screen.getByRole('textbox', { name: 'Filter' })
    input.focus()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(details(2)).not.toBeNull()
    // The Columns menu, open, takes its own Esc.
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('menu', { name: 'Columns' })).toBeNull()
    expect(details(2)).not.toBeNull()
  })

  it('forgets an open row once it is gone: folded away, the next Esc is the window\'s, and it does not come back', () => {
    const outer = vi.fn()
    window.addEventListener('keydown', outer)
    render(<TableView board={two()} hidden={[]} onHiddenChange={noop} />)
    fireEvent.click(screen.getByRole('button', { name: '#2 Two' }))
    const group = screen.getByRole('button', { name: /^Next/ })
    fireEvent.click(group)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(outer).toHaveBeenCalledTimes(1)
    fireEvent.click(group)
    expect(details(2)).toBeNull()
    window.removeEventListener('keydown', outer)
  })

  it('opens nothing for a click on a control in the row, or while text is selected', () => {
    const kids: ParentSummary['children'] = [{ item: item(11, 'Kid'), lane: 'next', mine: true, checksFailing: false, targetDate: null }]
    const parent: ParentSummary = { done: 0, progress: 0, next: 1, total: 1, bugCount: 0, unfetched: 0, children: kids }
    const b = board({ work: { next: [card(item(10, 'Parent'), 'work', 'next', { parent })] } })
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show sub-issues of #10' }))
    expect(details(10)).toBeNull()
    const sel = vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => 'Parent' } as Selection)
    fireEvent.click(rowOf(10).querySelector('td:last-child')!)
    expect(details(10)).toBeNull()
    sel.mockRestore()
  })

  it('shows the description, asked for once it opens, in a box that scrolls past its height', async () => {
    const loadDescription = vi.fn(async () => 'Inputs and selects for the library.')
    render(<TableView board={two()} hidden={[]} onHiddenChange={noop} loadDescription={loadDescription} />)
    fireEvent.click(screen.getByRole('button', { name: '#2 Two' }))
    expect(loadDescription).toHaveBeenCalledWith('I_2')
    const text = await within(details(2)!).findByText('Inputs and selects for the library.')
    expect(text.closest('.rd-desc')).not.toBeNull()
  })

  it('says so while the description loads', () => {
    render(<TableView board={two()} hidden={[]} onHiddenChange={noop} loadDescription={() => new Promise(() => {})} />)
    fireEvent.click(screen.getByRole('button', { name: '#2 Two' }))
    expect(within(details(2)!).getByRole('status', { name: 'Loading the description' })).toBeInTheDocument()
  })

  it('says No description when there is none', async () => {
    render(<TableView board={two()} hidden={[]} onHiddenChange={noop} loadDescription={async () => '  '} />)
    fireEvent.click(screen.getByRole('button', { name: '#2 Two' }))
    expect(await within(details(2)!).findByText('No description')).toBeInTheDocument()
  })

  it('says the description could not load, not that there is none', async () => {
    render(<TableView board={two()} hidden={[]} onHiddenChange={noop} loadDescription={() => Promise.reject(new Error('offline'))} />)
    fireEvent.click(screen.getByRole('button', { name: '#2 Two' }))
    expect(await within(details(2)!).findByText("Couldn't load the description")).toBeInTheDocument()
  })

  it('lists its pull requests, each opening on GitHub from its number, failing first', () => {
    const onOpen = vi.fn()
    const pulls = [pull({ number: 7, url: 'u7', checks: 'pass' }), pull({ number: 8, url: 'u8', checks: 'fail' })]
    const b = board({ work: { next: [card(item(2, 'Two', { pulls }), 'work', 'next')] } })
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} onOpen={onOpen} />)
    fireEvent.click(screen.getByRole('button', { name: '#2 Two' }))
    const chips = within(details(2)!).getAllByRole('button', { name: /^Open #\d+ on GitHub$/ })
    expect(chips.map((c) => c.textContent)).toEqual(['#8', '#7'])
    expect(within(details(2)!).getByText('Checks failing')).toBeInTheDocument()
    fireEvent.click(chips[0])
    expect(onOpen).toHaveBeenCalledWith('u8')
    expect(details(2)).not.toBeNull()
  })

  it('says who, when and where on one quiet line under the sections, without repeating the row\'s columns', () => {
    const people = [{ login: 'riya', avatarUrl: '' }, { login: 'tomas', avatarUrl: '' }]
    const b = board({ work: { next: [card(item(2, 'Two', { people, labels: ['ui', 'forms'] }), 'work', 'next', { alsoIn: 1 })] } })
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    fireEvent.click(screen.getByRole('button', { name: '#2 Two' }))
    const meta = details(2)!.querySelector('.rd-meta')!
    expect(meta.querySelectorAll('.av')).toHaveLength(2)
    expect([...meta.querySelectorAll('.rd-fact')].map((f) => f.textContent)).toEqual([
      expect.stringMatching(/^Updated /), 'acme/app', 'ui', 'forms', 'Also in 1 other project',
    ])
    // Nothing the row's own columns already say.
    expect(details(2)).not.toHaveTextContent('Acme App')
  })

  it('ends that line with Copy link and Open on GitHub, labelled', () => {
    const onOpen = vi.fn()
    const writeText = vi.fn(async () => {})
    Object.assign(navigator, { clipboard: { writeText } })
    render(<TableView board={two()} hidden={[]} onHiddenChange={noop} onOpen={onOpen} />)
    fireEvent.click(screen.getByRole('button', { name: '#2 Two' }))
    const meta = details(2)!.querySelector('.rd-meta') as HTMLElement
    fireEvent.click(within(meta).getByRole('button', { name: 'Copy link' }))
    expect(writeText).toHaveBeenCalledWith('https://github.com/acme/app/issues/2')
    fireEvent.click(within(meta).getByRole('button', { name: 'Open on GitHub' }))
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/issues/2')
    expect(within(meta).getByRole('button', { name: 'Open on GitHub' })).toHaveTextContent('Open on GitHub')
  })

  it('offers to ask for a review beside each open pull request of mine', () => {
    const own = { author: 'jo-park', title: 'Fix it' }
    const it1 = item(12, 'Mine', { pulls: [pull({ ...own, number: 9 }), pull({ ...own, number: 8, author: 'sam-lee' })] })
    render(<Viewer value="jo-park"><TableView board={board({ work: { next: [card(it1, 'work', 'next')] } })} hidden={[]} onHiddenChange={noop} /></Viewer>)
    fireEvent.click(screen.getByRole('button', { name: '#12 Mine' }))
    const asks = within(details(12) as HTMLElement).getAllByRole('button', { name: /^Ask for review/ })
    expect(asks.map((b) => b.closest('li')!.textContent)).toEqual([expect.stringContaining('#9')])
  })

  it("offers it on a pull request's own row", () => {
    const own = item(13, 'My pull', { kind: 'pr', pulls: [pull({ number: 13, author: 'jo-park' })] })
    render(<Viewer value="jo-park"><TableView board={board({ work: { progress: [card(own, 'work', 'progress')] } })} hidden={[]} onHiddenChange={noop} /></Viewer>)
    fireEvent.click(screen.getByRole('button', { name: '#13 My pull' }))
    expect(within(details(13) as HTMLElement).getByRole('button', { name: 'Ask for review of #13' })).toBeInTheDocument()
  })

  it('puts pull requests and sub-issues in one Work section, beside the description', () => {
    const kids: ParentSummary['children'] = [{ item: item(11, 'Kid'), lane: 'next', mine: true, checksFailing: false, targetDate: null }]
    const parent: ParentSummary = { done: 0, progress: 0, next: 1, total: 1, bugCount: 0, unfetched: 0, children: kids }
    const b = board({ work: { next: [card(item(10, 'Parent', { pulls: [pull({ number: 9 })] }), 'work', 'next', { parent })] } })
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} loadDescription={async () => 'Text'} />)
    fireEvent.click(screen.getByRole('button', { name: '#10 Parent' }))
    const sections = [...details(10)!.querySelectorAll('.rd-sec')]
    expect(sections.map((x) => x.className)).toEqual(['rd-sec rd-desc', 'rd-sec rd-work'])
    expect([...sections[1].querySelectorAll('.rd-bh > span:first-child')].map((h) => h.textContent)).toEqual(['Pull request', 'Sub-issues'])
  })

  describe('on a parent', () => {
    const kid = (n: number, lane: Lane, failing = false) =>
      ({ item: item(n, `Kid ${n}`), lane, mine: true, checksFailing: failing, targetDate: null })
    const kids = [kid(11, 'done'), kid(12, 'next'), kid(13, 'progress'), kid(14, 'next', true), kid(15, 'next'), kid(16, 'next'), kid(17, 'next')]
    const parent: ParentSummary = { done: 1, progress: 1, next: 5, total: 7, bugCount: 0, unfetched: 0, children: kids }
    const b = () => board({ work: { progress: [card(item(10, 'Parent'), 'work', 'progress', { parent })] } })

    it('previews up to 4 open sub-issues, failing first, with how many are done', () => {
      render(<TableView board={b()} hidden={[]} onHiddenChange={noop} />)
      fireEvent.click(screen.getByRole('button', { name: '#10 Parent' }))
      const d = details(10)!
      expect(within(d).getByText('1 of 7 done')).toBeInTheDocument()
      const subs = within(d).getAllByRole('button', { name: /^Open #\d+ Kid/ })
      expect(subs.map((s) => s.getAttribute('aria-label'))).toEqual(['Open #14 Kid 14', 'Open #13 Kid 13', 'Open #12 Kid 12', 'Open #15 Kid 15'])
      expect(within(subs[0]).getByText('Checks failing')).toHaveClass('bad')
    })

    it('opens a sub-issue in the table: the sub-issue rows open, and its details open under its row', () => {
      render(<TableView board={b()} hidden={[]} onHiddenChange={noop} />)
      fireEvent.click(screen.getByRole('button', { name: '#10 Parent' }))
      fireEvent.click(within(details(10)!).getByRole('button', { name: 'Open #15 Kid 15' }))
      expect(details(10)).toBeNull()
      expect(screen.getByRole('button', { name: 'Hide sub-issues of #10' })).toHaveAttribute('aria-expanded', 'true')
      // #15 is past the first three, so the rest of the sub-issues show too.
      expect(details(15)!.closest('tr')).toBe(rowOf(15).nextElementSibling)
    })

    it('opens all the sub-issue rows from "Show all", and hides them again', () => {
      render(<TableView board={b()} hidden={[]} onHiddenChange={noop} />)
      fireEvent.click(screen.getByRole('button', { name: '#10 Parent' }))
      fireEvent.click(within(details(10)!).getByRole('button', { name: 'Show all 7 sub-issues' }))
      expect(titles()).toEqual(['#10 Parent', '#11 Kid 11', '#12 Kid 12', '#13 Kid 13', '#14 Kid 14', '#15 Kid 15', '#16 Kid 16', '#17 Kid 17'])
      // The details stay open, between the parent and its sub-issues.
      expect(details(10)!.closest('tr')).toBe(rowOf(10).nextElementSibling)
      fireEvent.click(within(details(10)!).getByRole('button', { name: 'Hide sub-issues' }))
      expect(screen.getByRole('button', { name: 'Show sub-issues of #10' })).toHaveAttribute('aria-expanded', 'false')
    })
  })
})

describe('TableView on a browsed day', () => {
  it('tags Next and In progress as now on a past day, and Done not', () => {
    const b = {
      ...board({ work: { next: [card(item(5, 'Next work'), 'work', 'next')], progress: [card(item(4, 'Open work'), 'work', 'progress')], done: [card(item(3, 'Done work'), 'work', 'done')] } }),
      day: { date: '2026-12-15' },
    }
    const { container } = render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    expect(container.querySelectorAll('.gh .now-tag')).toHaveLength(2)
    expect(screen.getByRole('button', { name: /^In progress/ })).toHaveTextContent('Now')
    expect(screen.getByRole('button', { name: /^Next/ })).toHaveTextContent('Now')
    expect(container.querySelector('.as-of')).toBeNull()
  })

  it("shows a past day's Done open, named for that day", () => {
    const b = { ...board({ work: { done: [card(item(3, 'Done work'), 'work', 'done')] } }), day: { date: '2026-12-15' } }
    render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    expect(screen.getByRole('button', { name: /^Done on Tue 15 Dec/ })).toHaveAttribute('aria-expanded', 'true')
    expect(titles()).toEqual(['#3 Done work'])
  })

  it("dims a past day's open rows as they are now, sub-issues with their parent, in the same order", () => {
    const kid = item(31, 'Kid')
    const parent: ParentSummary = {
      done: 0, progress: 0, next: 1, total: 1, bugCount: 0, unfetched: 0,
      children: [{ item: kid, lane: 'next', mine: true, checksFailing: false, targetDate: null }],
    }
    const b = {
      ...board({
        work: {
          next: [
            card(item(2, 'Open'), 'work', 'next', { dim: 'now' }),
            card(item(3, 'Parent', { subIssuesTotal: 1 }), 'work', 'next', { dim: 'now', parent }),
          ],
          done: [card(item(1, 'Finished'), 'work', 'done')],
        },
      }),
      day: { date: '2026-12-15' },
    }
    const { container } = render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show sub-issues of #3' }))
    expect(screen.getByRole('button', { name: '#2 Open, as it is now' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '#1 Finished' })).toBeInTheDocument()
    const rows = [...container.querySelectorAll('tr.row')]
    expect(rows.map((r) => [r.textContent?.match(/#\d+/)?.[0], r.classList.contains('dim')])).toEqual([
      ['#2', true], ['#3', true], ['#31', true], ['#1', false],
    ])
  })

  it('scrolls its rows up and down in the same scroller, fading the bottom, the head staying put', () => {
    const { container } = render(<TableView board={board({})} hidden={[]} onHiddenChange={noop} />)
    const wrap = container.querySelector('.tw-wrap') as HTMLElement
    for (const [k, v] of Object.entries({ scrollHeight: 1200, clientHeight: 400, scrollTop: 0 })) {
      Object.defineProperty(wrap, k, { configurable: true, value: v, writable: true })
    }
    fireEvent.scroll(wrap)
    expect(wrap).toHaveClass('more-below')
    expect(wrap.querySelector('thead')).not.toBeNull()
  })

  it('follows the card size with its row height class', () => {
    const { container } = render(<TableView board={board({})} hidden={[]} onHiddenChange={noop} cardSize="small" />)
    expect(container.querySelector('table')).toHaveClass('tbl', 'size-small')
  })

  it('folds a group\'s rows with motion: their cells go inert at once, J passes over them, then they go', async () => {
    const b = board({
      work: { next: [card(item(1, 'Next work'), 'work', 'next')], progress: [card(item(2, 'Progress work'), 'work', 'progress')] },
    })
    const { container } = render(<TableView board={b} hidden={[]} onHiddenChange={noop} />)
    const group = screen.getByRole('button', { name: /^In progress/ })
    expect(group.querySelector('svg')).toHaveClass('chev')
    fireEvent.click(group)
    expect(group).toHaveAttribute('aria-expanded', 'false')
    const row = screen.getByRole('button', { name: '#2 Progress work' }).closest('tr')!
    expect(row).toHaveClass('shut')
    for (const fold of row.querySelectorAll('.collapse')) expect(fold).toHaveAttribute('inert')
    fireEvent.keyDown(document.body, { key: 'j' })
    expect(document.activeElement).toHaveTextContent('#1 Next work')
    await waitFor(() => expect(container.querySelector('tr.shut')).toBeNull())
    expect(titles()).toEqual(['#1 Next work'])
  })
})
