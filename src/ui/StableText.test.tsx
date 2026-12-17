/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StableText } from './StableText'

const css = readFileSync(join(__dirname, 'theme.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const bodyOf = (selector: string) => [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)]
  .filter((m) => m[1].split(',').map((x) => x.trim()).includes(selector)).map((m) => m[2]).join(';')

describe('StableText', () => {
  it('stacks every value it can take, hidden, under the one shown, so its box is the widest of them', () => {
    const { container } = render(<button type="button"><StableText values={['Refresh', 'Refreshing…', 'Up to date']}>Refresh</StableText></button>)
    const box = container.querySelector('.stable')!
    const ghosts = [...box.querySelectorAll('.stable-v')]
    expect(ghosts.map((g) => g.textContent)).toEqual(['Refresh', 'Refreshing…', 'Up to date'])
    for (const g of ghosts) expect(g).toHaveAttribute('aria-hidden', 'true')
    expect(box.querySelector('.stable-shown')).toHaveTextContent('Refresh')
    // Only the shown value is read.
    expect(screen.getByRole('button')).toHaveAccessibleName('Refresh')
  })

  it('aligns the shown value to the start by default, or to the end', () => {
    const { container, rerender } = render(<StableText values={['a', 'bbb']}>a</StableText>)
    expect(container.querySelector('.stable')).not.toHaveClass('end')
    rerender(<StableText values={['a', 'bbb']} align="end" className="slot">a</StableText>)
    expect(container.querySelector('.stable')).toHaveClass('stable', 'end', 'slot')
  })

  it('sizes from CSS alone: one grid cell holds them all, the ghosts take room but never show', () => {
    expect(bodyOf('.stable')).toMatch(/display:\s*inline-grid/)
    expect(bodyOf('.stable > *')).toMatch(/grid-area:\s*1\s*\/\s*1/)
    expect(bodyOf('.stable-v')).toMatch(/visibility:\s*hidden/)
    expect(bodyOf('.stable-shown')).toMatch(/justify-self:\s*start/)
    expect(bodyOf('.stable.end > .stable-shown')).toMatch(/justify-self:\s*end/)
  })
})
