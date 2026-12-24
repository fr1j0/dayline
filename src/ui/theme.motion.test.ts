/// <reference types="node" />
import { describe, expect, it } from 'vitest'
import { EASE, MOTION } from './motion'
import { themeSource } from './themeSource'

// Vitest leaves CSS imports empty, so the file is read from disk.
const css = themeSource().replace(/\/\*[\s\S]*?\*\//g, '')
const root = /:root\s*\{([^}]*)\}/.exec(css)![1]
/** Every declaration in the file, as [property, value]. */
const declarations = [...css.matchAll(/([\w-]+)\s*:\s*([^;{}]+)/g)].map((m) => [m[1], m[2].trim()] as const)
const DURATION = /(^|[\s,(])\d*\.?\d+m?s\b/

describe('motion tokens', () => {
  it('defines the motion scale in :root, the same numbers as motion.ts', () => {
    const token = (name: string) => new RegExp(`--t-${name}:\\s*(\\d+)ms;`).exec(root)?.[1]
    for (const [name, ms] of Object.entries(MOTION)) expect(Number(token(name)), name).toBe(ms)
    expect(MOTION.fast).toBe(120)
    expect(MOTION.med).toBe(200)
    expect(MOTION.slow).toBe(280)
  })

  it('has one ease-out curve, with no overshoot', () => {
    const norm = (s: string) => s.replace(/\s+/g, '')
    expect(norm(/--ease:\s*([^;]+);/.exec(root)![1])).toBe(norm(EASE))
    // No overshoot: both control points' y stay within 0..1.
    const [, y1, , y2] = /\(([^)]+)\)/.exec(EASE)![1].split(',').map(Number)
    expect(y1).toBeLessThanOrEqual(1)
    expect(y2).toBeLessThanOrEqual(1)
  })

  it('writes no literal duration or curve outside the tokens', () => {
    const literal = declarations.filter(([prop, value]) => !prop.startsWith('--t-') && !prop.startsWith('--ease')
      && (DURATION.test(value) || /cubic-bezier|\bease(-in|-out|-in-out)?\b(?!-)/.test(value.replace(/var\([^)]*\)/g, ''))))
    expect(literal).toEqual([])
  })

  it('sweeps the skeleton shimmer at a constant speed, as a loop should', () => {
    expect(declarations).toContainEqual(['animation', 'sk-sweep var(--t-shimmer) linear infinite'])
  })

  it('pulses what a refresh changed once, in place: a tint, a stroke or a ring, never a size', () => {
    const pulses = declarations.filter(([prop, value]) => prop === 'animation' && value.startsWith('flash'))
    expect(new Set(pulses.map(([, value]) => value.split(' ')[0]))).toEqual(new Set(['flash', 'flash-hi', 'flash-ring', 'flash-tag', 'flash-plate', 'flash-word', 'flash-cell']))
    for (const [, value] of pulses) expect(value).toMatch(/^[\w-]+ var\(--t-pulse\) linear$/)
    for (const [, body] of css.matchAll(/@keyframes flash[\w-]*\s*\{([^}]*\})/g)) expect(body).not.toMatch(/transform|width:(?! 7)|height|padding|margin/)
  })

  it('makes every transition and animation instant under reduced motion, with one global guard', () => {
    const media = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?\})\s*\}/g)].map((m) => m[1])
    const guard = media.find((m) => /\*,\s*\*::before,\s*\*::after\s*\{/.test(m))
    expect(guard).toBeDefined()
    expect(guard).toMatch(/animation:\s*none\s*!important/)
    expect(guard).toMatch(/transition:\s*none\s*!important/)
  })
})
