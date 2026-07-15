import type { ManagerAdapter } from '../src/lib/managers/adapter'

import { describe, expect, it, vi } from 'vitest'

import { configureNrmSources, decodeNrmSources, missingManagedSources, parseNrmList } from '../src/lib/registry'

function adapter(): ManagerAdapter {
  return { name: 'fnm', exec: vi.fn(() => ({ stdout: '', stderr: '', exitCode: 0 })) }
}

describe('nrm registry management', () => {
  it('decodes and normalizes source URLs', () => {
    expect(decodeNrmSources({ current: 'custom', sources: { custom: 'https://example.com' } })).toEqual({
      current: 'custom',
      sources: { custom: 'https://example.com/' }
    })
  })

  it('parses nrm 1.x list output and preserves the selected source', () => {
    expect(parseNrmList('  npm -------- https://registry.npmjs.org/\n* custom ----- https://example.com\n')).toEqual({
      current: 'custom',
      sources: { npm: 'https://registry.npmjs.org/', custom: 'https://example.com/' }
    })
  })

  it('only reports missing or drifted zz/taobao sources', () => {
    expect(missingManagedSources({ sources: { zz: 'https://rcnpm.zhuanspirit.com/' }, current: 'custom' })).toEqual([
      { name: 'taobao', url: 'https://registry.npmmirror.com/' }
    ])
  })

  it('best-effort selects zz only on first install and preserves an existing current source', () => {
    const existing = adapter()
    configureNrmSources({ adapter: existing, nodeVersion: '24.15.0', state: { sources: {}, current: 'custom' }, firstInstall: false })
    expect(existing.exec).toHaveBeenLastCalledWith('24.15.0', 'nrm', ['use', 'custom'])

    const fresh = adapter()
    configureNrmSources({ adapter: fresh, nodeVersion: '24.15.0', state: { sources: {} }, firstInstall: true })
    expect(fresh.exec).toHaveBeenLastCalledWith('24.15.0', 'nrm', ['use', 'zz'])

    const softFailure: ManagerAdapter = {
      name: 'fnm',
      exec: vi.fn((_version, _command, args) => ({ stdout: '', stderr: '', exitCode: args?.[0] === 'use' ? 1 : 0 }))
    }
    expect(() => configureNrmSources({ adapter: softFailure, nodeVersion: '24.15.0', state: { sources: {} }, firstInstall: true })).not.toThrow()
  })

  it('repairs a drifted managed source before restoring current', () => {
    const managed = adapter()
    configureNrmSources({
      adapter: managed,
      nodeVersion: '',
      state: { sources: { zz: 'https://wrong.example/', custom: 'https://example.com/' }, current: 'custom' },
      firstInstall: false
    })
    expect(managed.exec).toHaveBeenCalledWith('', 'nrm', ['del', 'zz'])
    expect(managed.exec).toHaveBeenCalledWith('', 'nrm', ['add', 'zz', 'https://rcnpm.zhuanspirit.com/'])
    expect(managed.exec).toHaveBeenLastCalledWith('', 'nrm', ['use', 'custom'])
  })
})
