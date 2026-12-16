/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import type { Card as CardModel, WorkItem } from '../../domain/types'
import { Card } from './Card'

const css = readFileSync(join(__dirname, '../theme.css'), 'utf8')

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

  it('marks a done card', () => {
    const { container: done } = render(<Card card={card({ lane: 'done' })} onOpen={() => {}} />)
    expect(done.firstElementChild).toHaveClass('done')
  })

  it('shows a bug with the bug icon right before its number, not an accent class', () => {
    for (const lane of ['next', 'done'] as const) {
      const { container, unmount } = render(<Card card={card({ isBug: true, row: 'bugs', lane })} onOpen={() => {}} />)
      // The clamp box inside the title button holds its text.
      const title = container.querySelector('[data-card] .tc')!
      expect(title.firstElementChild?.tagName.toLowerCase()).toBe('svg')
      expect(title.firstElementChild).toHaveClass('i-bad')
      expect(title.firstElementChild?.nextElementSibling).toHaveTextContent('#101')
      expect(container.firstElementChild).not.toHaveClass('bug')
      unmount()
    }
  })

  it('shows no bug icon on other cards', () => {
    const { container } = render(<Card card={card()} onOpen={() => {}} />)
    expect(container.querySelector('[data-card] svg')).toBeNull()
  })

  it('opens the item url from the card or its title button', () => {
    const onOpen = vi.fn()
    const { container } = render(<Card card={card()} onOpen={onOpen} />)
    fireEvent.click(container.firstElementChild!)
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenLastCalledWith('https://github.com/acme/app/issues/101')
    fireEvent.click(screen.getByRole('button', { name: '#101 Retry button on the export dialog' }))
    expect(onOpen).toHaveBeenCalledTimes(2)
  })

  it('names the title button from its content, with no label on the card', () => {
    const { container } = render(<Card card={card()} onOpen={() => {}} />)
    const button = screen.getByRole('button', { name: '#101 Retry button on the export dialog' })
    expect(button).toHaveAttribute('data-card')
    expect(button).not.toHaveAttribute('aria-label')
    expect(container.firstElementChild).not.toHaveAttribute('aria-label')
    expect(container.firstElementChild).not.toHaveAttribute('tabindex')
  })

  it('says "No project" without a project', () => {
    render(<Card card={card({ project: null })} onOpen={() => {}} />)
    expect(screen.getByText('No project')).toBeInTheDocument()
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
    expect(container.querySelector('.spill')).toHaveClass('doing')
    rerender(<Card card={card({ lane: 'next', item: status('Ready') })} onOpen={() => {}} />)
    expect(container.querySelector('.spill')).toHaveTextContent('Ready')
    expect(container.querySelector('.spill')).toHaveClass('next')
    // Never the column's own name again, and never a made-up one.
    rerender(<Card card={card({ lane: 'progress', item: status('In progress') })} onOpen={() => {}} />)
    expect(container.querySelector('.spill')).toBeNull()
    rerender(<Card card={card({ lane: 'done', item: status('Done') })} onOpen={() => {}} />)
    expect(container.querySelector('.spill')).toBeNull()
    rerender(<Card card={card({ lane: 'next' })} onOpen={() => {}} />)
    expect(container.querySelector('.spill')).toBeNull()
  })

  it('puts the people on the meta row, after the signal, right-aligned', () => {
    const people = [{ login: 'ana-r', avatarUrl: 'data:image/svg+xml,a' }]
    const { container } = render(
      <Card card={card({ item: item({ people }), signal: { kind: 'due_soon', text: 'Due Friday', tone: 'warn' } })} onOpen={() => {}} />,
    )
    const end = container.querySelector('.ft .ft-r')!
    expect([...end.children].map((c) => c.className)).toEqual(['st due', 'avs'])
    expect(container.querySelector('.cf')).toBeNull()
  })

  it('shows an open-on-GitHub mark for hover, hidden from screen readers', () => {
    const { container } = render(<Card card={card()} onOpen={() => {}} />)
    const go = container.querySelector('.cd-go')!
    expect(go.tagName.toLowerCase()).toBe('svg')
    expect(go).toHaveAttribute('aria-hidden', 'true')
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

describe('Card, compact', () => {
  it('is the same card, smaller: mark, bug icon and number in the title, and one note line', () => {
    const bug = card({
      isBug: true, row: 'bugs', signal: { kind: 'due_soon', text: 'Due tomorrow', tone: 'warn' },
      item: item({ people: [{ login: 'ana-r', avatarUrl: 'x' }] }),
    })
    const { container } = render(<Card card={bug} size="compact" onOpen={() => {}} />)
    expect(container.querySelector('article')).toHaveClass('cd', 'compact')
    const title = screen.getByRole('button', { name: '#101 Retry button on the export dialog' })
    expect(title).toHaveAttribute('title', '#101 Retry button on the export dialog')
    const [mark, icon, number] = [...title.querySelector('.tc')!.children]
    expect(mark).toHaveClass('pm', 'c0')
    expect(icon).toHaveClass('i-bad')
    expect(number).toHaveTextContent('#101')
    expect(container.querySelector('.cd-note')).toHaveTextContent(/^Due tomorrow$/)
    // No meta row, pill or people at this size.
    expect(container.querySelector('.ft')).toBeNull()
    expect(container.querySelector('.avs')).toBeNull()
  })

  it('clamps the title on the element that holds its text: three lines without a note, two with one', () => {
    const textHolder = (c: HTMLElement) => {
      const text = [...c.querySelectorAll('[data-card] *, [data-card]')].flatMap((el) => [...el.childNodes])
        .find((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.includes('Retry button'))!
      return text.parentElement!
    }
    const { container, rerender } = render(<Card card={card()} size="compact" onOpen={() => {}} />)
    const holder = textHolder(container)
    // The clamp box holds the text itself: no button (an atomic inline box) between them.
    expect(holder.tagName.toLowerCase()).toBe('span')
    expect(holder).toHaveClass('tc', 'l3')
    expect(holder.parentElement).toHaveAttribute('data-card')
    expect(container.querySelector('.tt')).not.toHaveClass('l3')
    rerender(<Card card={card({ signal: { kind: 'overdue', text: 'Overdue 1 day', tone: 'bad' } })} size="compact" onOpen={() => {}} />)
    expect(textHolder(container)).toHaveClass('tc', 'l2')
  })

  it('declares the clamp on the text box and lays the title button out as a block', () => {
    const rule = (sel: string) => {
      const at = css.indexOf(`${sel} {`)
      expect(at).toBeGreaterThan(-1)
      return css.slice(at, css.indexOf('}', at))
    }
    expect(rule('.cd.compact .tc')).toMatch(/display:\s*-webkit-box/)
    expect(rule('.cd.compact .tc')).toMatch(/-webkit-box-orient:\s*vertical/)
    expect(rule('.cd.compact .tc')).toMatch(/overflow:\s*hidden/)
    expect(rule('.tc.l2')).toMatch(/-webkit-line-clamp:\s*2/)
    expect(rule('.tc.l3')).toMatch(/-webkit-line-clamp:\s*3/)
    expect(rule('.cd.compact .tl')).toMatch(/display:\s*block/)
  })

  it('rings only the card on keyboard focus, never the title button inside it too', () => {
    expect(css).toMatch(/\.yd \.cd \.tl:focus-visible\s*\{[^}]*box-shadow:\s*none/)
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
    const { container, rerender } = render(<Card card={card({ dim: 'not_due' })} onOpen={() => {}} />)
    expect(container.querySelector('article')).toHaveClass('dim')
    expect(screen.getByRole('button')).toHaveAccessibleName('#101 Retry button on the export dialog, not due this day')
    rerender(<Card card={card({ dim: 'now' })} onOpen={() => {}} />)
    expect(screen.getByRole('button')).toHaveAccessibleName('#101 Retry button on the export dialog, as it is now')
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

  it('medium (the default): two title lines, one meta line with project, signal and avatars, no extras', () => {
    const { container } = render(<Card card={rich()} onOpen={() => {}} today={today} />)
    const cd = container.firstElementChild!
    expect(cd).toHaveClass('cd', 'md')
    expect(cd.querySelector('.tc.l2')).not.toBeNull()
    expect(cd.querySelectorAll('.ft')).toHaveLength(1)
    expect(cd.querySelector('.ft .pj')).toHaveTextContent('Acme App')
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
    expect(cd.querySelector('.ft .pj')).not.toBeNull()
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

  it('sets the medium card tighter in the stylesheet: 8px 10px padding, 13px title, 18px avatars, one meta line', () => {
    expect(css).toMatch(/\.cd\.md \{[^}]*padding: 8px 10px/)
    expect(css).toMatch(/\.cd\.md \.tt \{[^}]*font-size: 13px/)
    expect(css).toMatch(/\.cd\.md \.av \{[^}]*width: 18px; height: 18px/)
    expect(css).toMatch(/\.cd\.md \.ft \{[^}]*flex-wrap: nowrap/)
    expect(css).toMatch(/\.cd\.sm \{[^}]*min-height: 34px/)
  })
})
