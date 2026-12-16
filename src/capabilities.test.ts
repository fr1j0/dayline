/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dropdown = JSON.parse(readFileSync(join(__dirname, '..', 'src-tauri', 'capabilities', 'dropdown.json'), 'utf8')) as {
  permissions: string[]
}

describe('the dropdown capability', () => {
  it('may listen to events, and stop listening, and nothing broader in core:event', () => {
    const events = dropdown.permissions.filter((p) => p.startsWith('core:event:'))
    expect(events.sort()).toEqual(['core:event:allow-listen', 'core:event:allow-unlisten'])
  })

  it('may report a settled resize, and nothing in core:window beyond hide', () => {
    expect(dropdown.permissions).toContain('allow-dropdown-resized')
    // macOS resizes the window by its edges itself: the page never drags it or reads its size through core.
    const windowPerms = dropdown.permissions.filter((p) => p.startsWith('core:window:'))
    expect(windowPerms).toEqual(['core:window:allow-hide'])
  })
})
