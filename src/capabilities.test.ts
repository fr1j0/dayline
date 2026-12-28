/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dropdown = JSON.parse(readFileSync(join(__dirname, '..', 'src-tauri', 'capabilities', 'dropdown.json'), 'utf8')) as {
  permissions: string[]
}

describe('the dropdown capability', () => {
  it('grants exactly these permissions: a new one is a reviewed change to this list', () => {
    expect([...dropdown.permissions].sort()).toEqual([
      'allow-app-quit',
      'allow-app-restart',
      'allow-dropdown-resized',
      'allow-dropdown-set-pinned',
      'allow-dropdown-set-size',
      'allow-dropdown-show',
      'allow-token-delete',
      'allow-token-exists',
      'allow-token-from-gh-cli',
      'allow-token-get',
      'allow-token-save',
      'allow-tray-set-attention',
      'autostart:allow-disable',
      'autostart:allow-enable',
      'autostart:allow-is-enabled',
      'core:event:allow-listen',
      'core:event:allow-unlisten',
      'core:window:allow-hide',
      'notification:allow-is-permission-granted',
      'notification:allow-notify',
      'notification:allow-register-listener',
      'notification:allow-request-permission',
      'opener:allow-default-urls',
      'opener:allow-open-url',
      'store:allow-delete',
      'store:allow-get',
      'store:allow-load',
      'store:allow-save',
      'store:allow-set',
      'updater:allow-check',
      'updater:allow-download',
      'updater:allow-install',
    ])
  })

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

describe('the updater', () => {
  const conf = JSON.parse(readFileSync(join(__dirname, '..', 'src-tauri', 'tauri.conf.json'), 'utf8')) as {
    plugins?: { updater?: { endpoints?: string[]; pubkey?: string } }
    bundle: { createUpdaterArtifacts?: unknown }
  }

  it('reads the update manifest from the fixed release URL only, checked against a public key', () => {
    expect(conf.plugins?.updater?.endpoints).toEqual(['https://github.com/fr1j0/dayline/releases/download/updates/latest.json'])
    expect(conf.plugins?.updater?.pubkey).toMatch(/\S/)
  })

  it('leaves the signed archive to the release workflow, which turns it on only with the key', () => {
    expect(conf.bundle.createUpdaterArtifacts).not.toBe(true)
  })
})

describe('the updater calls the page makes', () => {
  it('each has its permission: the hook downloads and installs as two steps, so Cancel can stop before installing', () => {
    const hook = readFileSync(join(__dirname, 'state', 'useUpdates.ts'), 'utf8')
    expect(hook).toMatch(/\.download\(/)
    expect(hook).toMatch(/\.install\(/)
    expect(dropdown.permissions).toEqual(expect.arrayContaining(['updater:allow-check', 'updater:allow-download', 'updater:allow-install']))
  })
})
