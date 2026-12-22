// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const conf = JSON.parse(readFileSync(join(__dirname, '../src-tauri/tauri.conf.json'), 'utf8')) as {
  app: { windows: { label: string; backgroundThrottling?: string }[] }
}

describe('the hidden dropdown', () => {
  it('keeps its timers: macOS would otherwise suspend them, and no sync or notification comes until it is opened', () => {
    expect(conf.app.windows.find((w) => w.label === 'dropdown')?.backgroundThrottling).toBe('disabled')
  })
})
