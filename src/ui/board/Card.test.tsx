/// <reference types="node" />
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import type { Card as CardModel, WorkItem } from '../../domain/types'
import { Card } from './Card'
import { themeSource } from '../themeSource'

const css = themeSource()

function item(over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: 'I_1', kind: 'issue', number: 101, repo: 'acme/app', title: 'Retry button on the export dialog',
    url: 'https://github.com/acme/app/issues/101', state: 'open', closedReason: null, closedAt: null,
    updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
    parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [], ...over,
  }
}

function card(over: Partial<CardModel> = {}): CardModel {
  return {
    key: 'I_1', item: item(), row: 'work', lane: 'next', isBug: false,
    project: { id: 'P1', title: 'Acme App', colorIndex: 0 }, alsoIn: 0, signal: null, parent: null, ...over,
  }
}

// Arrows, dingbats, misc symbols and emoji.
const SYMBOLS = /[\u2190-\u2BFF]|[\u{1F300}-\u{1FAFF}]/u

describe('Card', () => {
  it('renders the signal text with an icon and no symbol characters', () => {
    const { container } = render(
      <Card card={card({ signal: { kind: 'overdue', text: 'Overdue 1 day', tone: 'bad' } })} onOpen={() => {}} />,
    )
    expect(screen.getByText('Overdue 1 day')).toBeInTheDocument()
    expect(container.querySelector('svg')).not.toBeNull()
    expect(container.textContent).not.toMatch(SYMBOLS)
  })

  it('shows the number and title', () => {
    render(<Card card={card()} onOpen={() => {}} />)
    expect(screen.getByText('#101')).toBeInTheDocument()
    expect(screen.getByText('Retry button on the export dialog')).toBeInTheDocument()
  })

  it.each(['small', 'medium', 'large'] as const)('%s: its number opens it on GitHub, and only that: the card stays as it is', (size) => {
    const onOpen = vi.fn()
    const onCard = vi.fn()
    render(<div onClick={onCard}><Card card={card()} onOpen={onOpen} size={size} expanded={false} /></div>)
    fireEvent.click(screen.getByText('#101'))
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/issues/101')
    expect(onCard).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /^#101 Retry button/ }))
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onCard).toHaveBeenCalledTimes(1)
  })

  it('marks a done card', () => {
    const { container: done } = render(<Card card={card({ lane: 'done' })} onOpen={() => {}} />)
    expect(done.firstElementChild).toHaveClass('done')
  })

  it('shows a bug with the bug icon first in its title, not an accent class', () => {
    for (const lane of ['next', 'done'] as const) {
      const { container, unmount } = render(<Card card={card({ isBug: true, row: 'bugs', lane })} onOpen={() => {}} />)
      // The clamp box inside the title button holds its text.
      const title = container.querySelector('[data-card] .tc')!
      expect(title.firstElementChild?.tagName.toLowerCase()).toBe('svg')
      expect(title.firstElementChild).toHaveClass('i-bad')
      expect(title).toHaveTextContent('Retry button on the export dialog')
      expect(container.firstElementChild).not.toHaveClass('bug')
      unmount()
    }
  })

  it('shows no bug icon on other cards', () => {
    const { container } = render(<Card card={card()} onOpen={() => {}} />)
    expect(container.querySelector('[data-card] svg')).toBeNull()
  })

  it('stays in the app on a click: only its GitHub button opens the item', () => {
    const onOpen = vi.fn()
    const { container } = render(<Card card={card()} onOpen={onOpen} />)
    fireEvent.click(container.firstElementChild!)
    fireEvent.click(screen.getByRole('button', { name: '#101 Retry button on the export dialog' }))
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Open on GitHub' }))
    expect(onOpen).toHaveBeenCalledOnce()
    expect(onOpen).toHaveBeenLastCalledWith('https://github.com/acme/app/issues/101')
  })

  it('marks itself for the detail popover with its item, at every size', () => {
    for (const size of ['small', 'medium', 'large'] as const) {
      const { container, unmount } = render(<Card card={card()} onOpen={() => {}} size={size} />)
      expect(container.firstElementChild).toHaveAttribute('data-peek', card().item.id)
      unmount()
    }
  })

  it('copies the link and says so for a moment', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<Card card={card()} onOpen={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(writeText).toHaveBeenCalledWith('https://github.com/acme/app/issues/101')
    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeInTheDocument()
  })

  it('names the title button from its content, with no label on the card', () => {
    const { container } = render(<Card card={card()} onOpen={() => {}} />)
    const button = screen.getByRole('button', { name: '#101 Retry button on the export dialog' })
    expect(button).toHaveAttribute('data-card')
    expect(button).not.toHaveAttribute('aria-label')
    expect(container.firstElementChild).not.toHaveAttribute('aria-label')
    expect(container.firstElementChild).not.toHaveAttribute('tabindex')
  })

  it('names the repository where there is no project, its tooltip saying so', () => {
    const { container } = render(<Card card={card({ project: null, item: item({ repo: 'acme/web' }) })} onOpen={() => {}} />)
    expect(container.querySelector('.cd-top .pj')).toHaveTextContent(/^web$/)
    expect(container.querySelector('.cd-top .pj')).toHaveAttribute('title', 'acme/web, in no project')
    // The code icon, not a square: a grey square reads as one more project.
    expect(container.querySelector('.cd-top .pm')).toBeNull()
    expect(container.querySelector('.cd-top .pj')!.firstElementChild).toHaveClass('ic', 'i-repo')
  })

  it('marks a small card in no project with the code icon too, before the number', () => {
    const { container } = render(<Card card={card({ project: null })} size="small" onOpen={() => {}} />)
    expect(container.querySelector('.tl .pm')).toBeNull()
    expect(container.querySelector('.tl .tc')!.firstElementChild).toHaveClass('ic', 'i-repo')
  })

  it('notes the other projects the item is in as a short badge, saying it in full in its tooltip', () => {
    const { container, rerender } = render(<Card card={card({ alsoIn: 1 })} onOpen={() => {}} />)
    expect(container.querySelector('.also')).toHaveTextContent('+1 project')
    expect(container.querySelector('.also')).toHaveAttribute('title', 'Also in 1 more project')
    rerender(<Card card={card({ alsoIn: 2 })} onOpen={() => {}} />)
    expect(container.querySelector('.also')).toHaveTextContent('+2 projects')
    expect(container.querySelector('.also')).toHaveAttribute('title', 'Also in 2 more projects')
  })

  it('puts the project colour mark before the project name', () => {
    const { container } = render(<Card card={card({ project: { id: 'P1', title: 'Acme App', colorIndex: 8 } })} onOpen={() => {}} />)
    const tag = container.querySelector('.pj')!
    expect(tag.firstElementChild).toHaveClass('pm', 'c2')
    // Its tooltip names the project, for when a narrow medium card shows the mark alone.
    expect(tag).toHaveAttribute('title', 'Acme App')
  })

  it('shows a status pill only when the project status says more than the column', () => {
    const status = (option: string) => item({
      projectValues: [{
        projectId: 'P1', updatedAt: '2026-12-15T10:00:00Z', status: { fieldName: 'Status', option },
        iterationId: null, size: null, estimate: null, targetDate: null, priority: null,
      }],
    })
    const { container, rerender } = render(<Card card={card({ lane: 'progress', item: status('In review') })} onOpen={() => {}} />)
    expect(container.querySelector('.spill')).toHaveTextContent('In review')
    // A review status is purple, as in the table.
    expect(container.querySelector('.spill')).toHaveClass('review')
    rerender(<Card card={card({ lane: 'next', item: status('Ready') })} onOpen={() => {}} />)
    expect(container.querySelector('.spill')).toHaveTextContent('Ready')
    expect(container.querySelector('.spill')).toHaveClass('next')
    // Never the column's own name again, and never a made-up one.
    rerender(<Card card={card({ lane: 'progress', item: status('In progress') })} onOpen={() => {}} />)
    expect(container.querySelector('.spill')).toBeNull()
    rerender(<Card card={card({ lane: 'done', item: status('Done') })} onOpen={() => {}} />)
    expect(container.querySelector('.spill')).toBeNull()
    // In progress by its PR but still Backlog in the project: the pill keeps Backlog's colour.
    rerender(<Card card={{ ...card({ lane: 'progress', item: status('Backlog') }), statusLane: 'next' }} onOpen={() => {}} />)
    expect(container.querySelector('.spill')).toHaveClass('next')
    expect(container.querySelector('.spill')).not.toHaveClass('doing')
    rerender(<Card card={card({ lane: 'next' })} onOpen={() => {}} />)
    expect(container.querySelector('.spill')).toBeNull()
  })

  it('says where it stands on the left, and who is on it at the right', () => {
    const people = [{ login: 'ana-r', avatarUrl: 'data:image/svg+xml,a' }]
    const { container } = render(
      <Card card={card({ item: item({ people }), signal: { kind: 'due_soon', text: 'Due Friday', tone: 'warn' } })} onOpen={() => {}} />,
    )
    expect([...container.querySelector('.ft .ft-l')!.children].map((c) => c.className)).toEqual(['st due'])
    expect([...container.querySelector('.ft .ft-r')!.children].map((c) => c.className)).toEqual(['avs'])
    expect(container.querySelector('.cf')).toBeNull()
  })

  it('puts its two actions in the Tab order after the card, as named buttons', () => {
    render(<Card card={card()} onOpen={() => {}} />)
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)
    expect(names.slice(-2)).toEqual(['Open on GitHub', 'Copy link'])
    for (const b of screen.getAllByRole('button')) expect(b).not.toHaveAttribute('tabindex', '-1')
  })

  it('shows up to three avatars, each named by its login, then how many more', () => {
    const people = ['ana-r', 'ben-t', 'cleo-v', 'dev-o', 'eli-s'].map((login) => ({
      login, avatarUrl: `data:image/svg+xml,${login}`,
    }))
    const { container, rerender } = render(<Card card={card({ item: item({ people }) })} onOpen={() => {}} />)
    const avatars = container.querySelectorAll('.avs img')
    expect([...avatars].map((a) => [a.getAttribute('alt'), a.getAttribute('title')])).toEqual([
      ['ana-r', 'ana-r'], ['ben-t', 'ben-t'], ['cleo-v', 'cleo-v'],
    ])
    expect(avatars[0]).toHaveAttribute('src', 'data:image/svg+xml,ana-r')
    expect(container.querySelector('.av-more')).toHaveTextContent('+2')
    expect(container.querySelector('.av-more')).toHaveAttribute('title', 'dev-o, eli-s')

    rerender(<Card card={card({ item: item({ people: people.slice(0, 3) }) })} onOpen={() => {}} />)
    expect(container.querySelectorAll('.avs img')).toHaveLength(3)
    expect(container.querySelector('.av-more')).toBeNull()
    rerender(<Card card={card()} onOpen={() => {}} />)
    expect(container.querySelector('.avs')).toBeNull()
  })

  it('shows readable initials, on a tint of one hue, in place of an avatar that fails to load', () => {
    const people = [{ login: 'ana-r', avatarUrl: 'https://avatars.githubusercontent.com/u/1?s=40' }]
    const { container, rerender } = render(<Card card={card({ item: item({ people }) })} onOpen={() => {}} />)
    fireEvent.error(container.querySelector('.avs img')!)
    expect(container.querySelector('.avs img')).toBeNull()
    const stand = screen.getByRole('img', { name: 'ana-r' })
    expect(stand).toHaveTextContent(/^AR$/)
    expect(stand).toHaveAttribute('title', 'ana-r')
    expect(stand.className).toMatch(/^av av-x h[0-4]$/)
    rerender(<Card card={card({ key: 'other', item: item({ people: [{ login: 'sam', avatarUrl: 'x' }] }) })} onOpen={() => {}} />)
    fireEvent.error(container.querySelector('.avs img')!)
    expect(screen.getByRole('img', { name: 'sam' })).toHaveTextContent(/^S$/)
  })

  it('shows who asked for a review', () => {
    render(
      <Card
        card={card({ row: 'reviews', signal: { kind: 'from', text: 'From sam-lee', tone: 'review' } })}
        onOpen={() => {}}
      />,
    )
    expect(screen.getByText('From sam-lee')).toBeInTheDocument()
  })
})

describe('theme.css', () => {
  it('draws no coloured left-edge stripe or border on any card or row', () => {
    expect(css).not.toMatch(/inset\s+[1-9]\d*px\s+0\s+0/)
    expect(css).not.toMatch(/border-left(-color|-width)?\s*:/)
    expect(css).not.toMatch(/inset 0 0 0 1px var\(--bad\)/)
  })

  it('draws the project mark as a square, not a bar', () => {
    const rule = /\.pm\s*\{([^}]*)\}/.exec(css)![1]
    const width = /width:\s*(\d+)px/.exec(rule)?.[1]
    const height = /height:\s*(\d+)px/.exec(rule)?.[1]
    expect(width).toBeDefined()
    expect(width).toBe(height)
    expect(rule).not.toMatch(/stretch/)
  })

  it('steps down for a browsed day with a dim class, never opacity, and says why to screen readers', () => {
    const { container, rerender } = render(<Card card={card({ dim: 'now' })} onOpen={() => {}} />)
    expect(container.querySelector('article')).toHaveClass('dim')
    expect(screen.getAllByRole('button')[0]).toHaveAccessibleName('#101 Retry button on the export dialog, as it is now')
    rerender(<Card card={card()} onOpen={() => {}} />)
    expect(container.querySelector('article')).not.toHaveClass('dim')
    const rule = css.slice(css.indexOf('.dim {'), css.indexOf('}', css.indexOf('.dim {')))
    expect(rule).not.toMatch(/opacity/)
    expect(rule).toMatch(/--tx: var\(--dim-tx\)/)
  })
})


describe('Card sizes', () => {
  const today = new Date('2026-12-16T10:00:00Z')
  const people = [{ login: 'ana-r', avatarUrl: 'data:image/svg+xml,a' }]
  const failingPull = {
    number: 9, url: 'https://github.com/acme/app/pull/9', state: 'open' as const, isDraft: false, checks: 'fail' as const,
    reviewDecision: 'changes_requested' as const,
  }
  const rich = () => card({
    isBug: true, row: 'bugs', signal: { kind: 'checks_failing', text: 'Checks failing', tone: 'bad' },
    item: item({
      people, labels: ['ui', 'export'], pulls: [failingPull], updatedAt: '2026-12-16T07:00:00Z',
      projectValues: [{
        projectId: 'P1', updatedAt: '2026-12-15T10:00:00Z', status: null, iterationId: null, size: null, estimate: null,
        targetDate: '2026-12-14', priority: null,
      }],
    }),
  })

  it('small: one line of mark, bug icon, number and title, and the most urgent signal; nothing else', () => {
    const { container } = render(<Card card={rich()} onOpen={() => {}} size="small" today={today} />)
    const cd = container.firstElementChild!
    expect(cd).toHaveClass('cd', 'sm')
    const title = cd.querySelector('[data-card]')!
    expect(title.querySelector('.pm.c0')).not.toBeNull()
    expect(title.querySelector('.tc.l1')).not.toBeNull()
    expect(title).toHaveAttribute('title', '#101 Retry button on the export dialog')
    // Overdue beats the failing checks the card's own signal names.
    expect(cd.querySelector('.st')).toHaveTextContent('Overdue 2 days')
    expect(cd.querySelectorAll('.st')).toHaveLength(1)
    for (const gone of ['.pj', '.spill', '.avs', '.ft', '.lbls', '.prl', '.cd-upd']) expect(cd.querySelector(gone)).toBeNull()
  })

  it('small: no signal line when nothing is urgent', () => {
    const { container } = render(<Card card={card()} onOpen={() => {}} size="small" today={today} />)
    expect(container.querySelector('.st')).toBeNull()
  })

  it('medium (the default): its project and number, two title lines, one line with signal and avatars, no extras', () => {
    const { container } = render(<Card card={rich()} onOpen={() => {}} today={today} />)
    const cd = container.firstElementChild!
    expect(cd).toHaveClass('cd', 'md')
    expect(cd.querySelector('.tc.l2')).not.toBeNull()
    expect(cd.querySelectorAll('.ft')).toHaveLength(1)
    expect(cd.querySelector('.cd-top')).toHaveTextContent('Acme App#101')
    expect(cd.querySelector('.ft .st')).toHaveTextContent('Checks failing')
    expect(cd.querySelector('.ft .avs')).not.toBeNull()
    for (const gone of ['.lbls', '.prl', '.cd-upd']) expect(cd.querySelector(gone)).toBeNull()
  })

  it('large: four title lines, the meta row, labels, each pull request with checks and review, and when it changed', () => {
    const onOpen = vi.fn()
    const { container } = render(<Card card={rich()} onOpen={onOpen} size="large" today={today} />)
    const cd = container.firstElementChild!
    expect(cd).toHaveClass('cd', 'lg')
    expect(cd.querySelector('.tc.l4')).not.toBeNull()
    expect(cd.querySelector('.cd-top .pj')).not.toBeNull()
    expect([...cd.querySelectorAll('.lbl')].map((l) => l.textContent)).toEqual(['ui', 'export'])
    const pr = screen.getByRole('button', { name: /#9/ })
    expect(pr).toHaveTextContent('Checks failing')
    expect(pr).toHaveTextContent('Changes requested')
    fireEvent.click(pr)
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/pull/9')
    expect(cd.querySelector('.cd-upd')).toHaveTextContent('Updated 3h ago')
  })

  it('large: leaves out the label row and pull lines when the item has none', () => {
    const { container } = render(<Card card={card()} onOpen={() => {}} size="large" today={today} />)
    expect(container.querySelector('.lbls')).toBeNull()
    expect(container.querySelector('.prl')).toBeNull()
  })

  it('sets the medium card tighter in the stylesheet: 8px 12px padding, 13px title, 18px avatars', () => {
    expect(css).toMatch(/\.cd\.md \{[^}]*padding: 8px 12px/)
    expect(css).toMatch(/\.cd\.md \.tt \{[^}]*font-size: 13px/)
    expect(css).toMatch(/\.cd\.md \.av \{[^}]*width: 18px; height: 18px/)
    expect(css).toMatch(/\.cd\.sm \{[^}]*min-height: 34px/)
    // A folded card's details never share the title's line, which would cut it short.
    expect(css).toMatch(/\.cd\.sm \{[^}]*flex-wrap: wrap/)
    expect(css).toMatch(/\.cd\.sm \.tt \{[^}]*flex: 1 1 0/)
  })
})

describe('A large card that is done', () => {
  it('keeps its labels and does not say when it was updated', () => {
    const { container, rerender } = render(<Card card={card({ lane: 'done', item: item({ labels: ['docs'] }) })} onOpen={() => {}} size="large" />)
    expect(container.querySelector('.lg-ft')).toHaveTextContent(/^docs$/)
    rerender(<Card card={card({ lane: 'done', item: item({ labels: [] }) })} onOpen={() => {}} size="large" />)
    expect(container.querySelector('.lg-ft')).toBeNull()
  })
})

describe('What was raised, and an open card', () => {
  const pull = { number: 101, url: 'u', state: 'open' as const, isDraft: false, checks: 'pass' as const, reviewDecision: 'approved' as const }
  const approved = (over: object = {}) => card({
    signal: { kind: 'approved', text: 'Approved', tone: 'ok' }, item: item({ kind: 'pr', pulls: [{ ...pull, ...over }] }),
  })

  it('counts failing optional checks and open comments apart, each in words for a screen reader, and nothing when there is none', () => {
    const { container, rerender } = render(<Card card={approved({ optional: ['lint'], comments: 2 })} onOpen={() => {}} />)
    expect(container.querySelector('.ft-l')).toHaveTextContent('Approved11 optional check failing: lint22 open comments')
    expect([...container.querySelectorAll('.raised')].map((el) => el.getAttribute('title'))).toEqual(['1 optional check failing: lint', '2 open comments'])
    // A failing check is no comment: open, this card says it has none.
    rerender(<Card card={approved({ optional: ['lint'], comments: 0 })} onOpen={() => {}} />)
    expect(container.querySelector('.ft-l')).toHaveTextContent('Approved11 optional check failing: lint')
    expect(container.querySelectorAll('.raised')).toHaveLength(1)
    rerender(<Card card={approved()} onOpen={() => {}} />)
    expect(container.querySelector('.raised')).toBeNull()
  })

  it('says a review is needed in the review colour, and what does not block in amber', () => {
    const waiting = card({ signal: { kind: 'awaiting_approval', text: 'Needs review', tone: 'muted' }, item: item({ kind: 'pr', pulls: [{ ...pull, optional: ['lint'], comments: 2 }] }) })
    const { container } = render(<Card card={waiting} onOpen={() => {}} />)
    expect([...container.querySelectorAll('.ft-l .st')].map((el) => el.className)).toEqual(['st rv', 'st due raised', 'st due raised'])
  })

  it.each(['medium', 'large'] as const)('%s, open: the description under the title, then where it stands, then the facts', async (size) => {
    const { container } = render(<Card card={approved({ optional: ['lint'], comments: 2 })} onOpen={() => {}} size={size} expanded loadDescription={async () => 'Its words.'} />)
    expect(await screen.findByText('Its words.')).toBeInTheDocument()
    const order = ['.cd-top', '.tt', '.cd-desc', '.ft', '.cd-facts'].map((s) => container.querySelector(s)!)
    order.slice(1).forEach((el, i) => expect(order[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy())
    expect(container.querySelector('.ft .st')).toHaveClass('ok')
    expect(container.querySelector('.cd-facts')).toHaveTextContent('Optional checkslint')
    expect(container.querySelector('.cd-facts')).toHaveTextContent('Comments2 open')
  })

  it('names the check that blocks it, and how the review stands', () => {
    const failing = card({ signal: { kind: 'checks_failing', text: 'Checks failing', tone: 'bad' }, item: item({ kind: 'pr', pulls: [{ ...pull, checks: 'fail', blocking: ['unit'] }] }) })
    const { container } = render(<Card card={failing} onOpen={() => {}} expanded />)
    expect(container.querySelector('.cd-facts')).toHaveTextContent(/^Checksunit failedReviewApproved/)
  })

  it('leaves its status on the left when it has no signal', () => {
    const values = { projectId: 'P1', updatedAt: '', status: { fieldName: 'Status', option: 'Ready' }, iterationId: null, size: null, estimate: null, targetDate: null, priority: null }
    const { container } = render(<Card card={card({ item: item({ projectValues: [values] }) })} onOpen={() => {}} />)
    expect(container.querySelector('.ft-l .spill')).toHaveTextContent('Ready')
    expect(container.querySelector('.ft-r .spill')).toBeNull()
  })
})
