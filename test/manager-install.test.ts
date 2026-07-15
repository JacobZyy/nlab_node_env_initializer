import type { ManagerCommandRunner } from '../src/lib/managers/adapter'

import { describe, expect, it, vi } from 'vitest'

import {
  installManagedNode,
  installPairPnpm,
  setManagerDefault
} from '../src/lib/managers/install'

function runner(): ManagerCommandRunner {
  return vi.fn(() => ({ stdout: '', stderr: '', exitCode: 0 }))
}

describe('manager mutations', () => {
  it('installs fnm Node through the reviewed mirror', () => {
    const mock = runner()
    installManagedNode('fnm', '/home/u/.fnm/bin/fnm', '20.11.0', { HTTPS_PROXY: 'http://127.0.0.1:7890' }, mock)
    expect(mock).toHaveBeenCalledWith('/home/u/.fnm/bin/fnm', ['install', '20.11.0'], expect.objectContaining({ env: expect.objectContaining({ FNM_NODE_DIST_MIRROR: 'https://npmmirror.com/mirrors/node/' }) }))
  })

  it('passes nvm version and mirror through env, not shell interpolation', () => {
    const mock = runner()
    installManagedNode('nvm', '/home/u/.nvm', '14.21.3', {}, mock)
    expect(mock).toHaveBeenCalledWith('bash', ['-lc', 'source "$NVM_DIR/nvm.sh" --no-use; nvm install "$NLAB_NODE_VERSION"'], expect.objectContaining({ env: expect.objectContaining({ NLAB_NODE_VERSION: '14.21.3', NVM_NODEJS_ORG_MIRROR: 'https://npmmirror.com/mirrors/node' }) }))
  })

  it('does not silently change provider after a Corepack choice', () => {
    const adapter = { name: 'fnm' as const, exec: vi.fn((_version: string, _command: string, args: string[] = []) => args.includes('--help') ? { stdout: 'help', stderr: '', exitCode: 0 } : { stdout: '', stderr: 'corepack failed', exitCode: 1 }) }
    expect(() => installPairPnpm(adapter, { node: '20.11.0', pnpm: '9.7.0', legacy: false, installed: true, pnpmProvider: 'corepack' })).toThrow('Corepack pnpm')
    expect(adapter.exec).toHaveBeenCalledTimes(2)
    expect(adapter.exec).not.toHaveBeenCalledWith('20.11.0', 'npm', expect.anything())
  })

  it('uses prepare when the target Corepack lacks install -g', () => {
    const adapter = { name: 'fnm' as const, exec: vi.fn((_version: string, _command: string, args: string[] = []) => ({ stdout: '', stderr: '', exitCode: args[0] === 'install' ? 1 : 0 })) }
    installPairPnpm(adapter, { node: '16.19.0', pnpm: '7.4.1', legacy: true, installed: true, pnpmProvider: 'corepack' })
    expect(adapter.exec).toHaveBeenLastCalledWith('16.19.0', 'corepack', ['prepare', 'pnpm@7.4.1', '--activate'], expect.objectContaining({
      COREPACK_NPM_REGISTRY: 'https://registry.npmmirror.com',
      NPM_CONFIG_REGISTRY: 'https://registry.npmmirror.com/'
    }))
  })

  it('uses target Node npm and explicit taobao for npm-global provider', () => {
    const adapter = { name: 'fnm' as const, exec: vi.fn(() => ({ stdout: '', stderr: '', exitCode: 0 })) }
    installPairPnpm(adapter, { node: '16.19.0', pnpm: '7.4.1', legacy: true, installed: true, pnpmProvider: 'npm-global' })
    expect(adapter.exec).toHaveBeenCalledWith('16.19.0', 'npm', ['install', '-g', 'pnpm@7.4.1', '--registry=https://registry.npmmirror.com/'])
  })

  it('sets default only when called by a plan that decided not to preserve it', () => {
    const mock = runner()
    setManagerDefault('fnm', '/fnm', '24.15.0', {}, mock)
    expect(mock).toHaveBeenCalledWith('/fnm', ['default', '24.15.0'], expect.any(Object))
  })
})
