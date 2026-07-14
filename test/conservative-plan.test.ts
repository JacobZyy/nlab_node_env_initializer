import type { EnvironmentSnapshot, ManagerSnapshot } from '../src/types'

import { describe, expect, it } from 'vitest'

import { buildConservativePreview } from '../src/lib/plans/conservative'

function snapshot(managers: ManagerSnapshot[] = []): EnvironmentSnapshot {
  return {
    platform: { os: 'linux', arch: 'x64' },
    shells: [],
    pathEntries: [],
    managers,
    baselineNodes: [],
    tools: [],
    projectDeclarations: {},
    network: { state: 'ready', proxyUsed: false }
  }
}

describe('conservative plan', () => {
  it('installs fnm when no manager exists', () => {
    expect(buildConservativePreview(snapshot(), { mode: 'conservative', cleanupOldEnv: false })).toMatchObject({ manager: 'fnm', installManager: true, defaultNode: '24.15.0', nrmProvider: 'node' })
  })

  it.each(['nvm', 'fnm'] as const)('reuses a single %s manager', (name) => {
    expect(buildConservativePreview(snapshot([{ name, exists: true }]), { mode: 'conservative', cleanupOldEnv: false })).toMatchObject({ manager: name, installManager: false })
  })

  it('requires explicit choice for nvm/fnm conflict', () => {
    const input = snapshot([{ name: 'nvm', exists: true }, { name: 'fnm', exists: true }])
    expect(() => buildConservativePreview(input, { mode: 'conservative', cleanupOldEnv: false })).toThrow('explicit manager')
    expect(buildConservativePreview(input, { mode: 'conservative', manager: 'nvm', cleanupOldEnv: false }).manager).toBe('nvm')
  })

  it.each(['proto', 'vite-plus'] as const)('routes existing %s out of conservative mode', (name) => {
    expect(() => buildConservativePreview(snapshot([{ name, exists: true }]), { mode: 'conservative', cleanupOldEnv: false })).toThrow('aggressive-mode')
  })

  it('preserves a valid manager default', () => {
    const input = snapshot([{ name: 'fnm', exists: true, defaultVersion: '20.11.0' }])
    input.baselineNodes = [{ version: '20.11.0', path: '/node', manager: 'fnm', corepack: 'active' }]
    expect(buildConservativePreview(input, { mode: 'conservative', cleanupOldEnv: false })).toMatchObject({ defaultNode: '20.11.0', preserveDefault: true })
  })

  it('plans Corepack only where its shim actually owns pnpm', () => {
    const input = snapshot([{ name: 'fnm', exists: true }])
    input.baselineNodes = [
      { version: '20.11.0', path: '/node20', manager: 'fnm', corepack: 'active' },
      { version: '22.21.0', path: '/node22', manager: 'fnm', corepack: 'installed-disabled' }
    ]
    const pairs = buildConservativePreview(input, { mode: 'conservative', cleanupOldEnv: false }).pairs
    expect(pairs.find(pair => pair.node === '20.11.0')?.pnpmProvider).toBe('corepack')
    expect(pairs.find(pair => pair.node === '22.21.0')?.pnpmProvider).toBe('npm-global')
  })

  it('does not reuse a baseline that only exists under the unselected manager', () => {
    const input = snapshot([{ name: 'nvm', exists: true }, { name: 'fnm', exists: true }])
    input.baselineNodes = [{ version: '20.11.0', path: '/fnm/node', manager: 'fnm', corepack: 'active' }]
    const pair = buildConservativePreview(input, { mode: 'conservative', manager: 'nvm', cleanupOldEnv: false }).pairs.find(item => item.node === '20.11.0')
    expect(pair).toMatchObject({ installed: false, pnpmProvider: 'npm-global' })
  })

  it('requires explicit nrm provider only when Bun exists', () => {
    const input = snapshot([{ name: 'fnm', exists: true }])
    input.tools = [{ name: 'bun', exists: true }]
    expect(() => buildConservativePreview(input, { mode: 'conservative', cleanupOldEnv: false })).toThrow('nrm provider')
    expect(buildConservativePreview(input, { mode: 'conservative', nrmProvider: 'bun', cleanupOldEnv: false }).nrmProvider).toBe('bun')
  })
})
