import type { EnvironmentSnapshot } from '../src/types'

import { describe, expect, it } from 'vitest'

import { buildAssetRequirements } from '../src/lib/network/assets'

function snapshot(): EnvironmentSnapshot {
  return {
    platform: { os: 'darwin', arch: 'arm64' },
    shells: [],
    pathEntries: [],
    managers: [],
    baselineNodes: [],
    tools: [],
    projectDeclarations: {},
    network: { state: 'ready', proxyUsed: true }
  }
}

describe('asset planner', () => {
  it('plans locked fnm, five Node archives, and unique pnpm versions for fresh conservative setup', () => {
    const assets = buildAssetRequirements(snapshot(), { mode: 'conservative', cleanupOldEnv: false })
    expect(assets.find(asset => asset.id === 'fnm-1.39.0')).toMatchObject({ integrity: { algorithm: 'sha256' } })
    expect(assets.filter(asset => asset.id.endsWith('-archive'))).toHaveLength(5)
    expect(assets.filter(asset => asset.id.startsWith('pnpm-'))).toHaveLength(3)
    expect(assets).toContainEqual(expect.objectContaining({ id: 'nrm-1.3.1-npm', consumer: 'npm', packageSpec: 'nrm@1.3.1' }))
  })

  it('gates Bun nrm through an isolated Bun consumer', () => {
    const input = snapshot()
    input.tools = [{ name: 'bun', exists: true, path: '/home/u/.bun/bin/bun' }]
    const assets = buildAssetRequirements(input, { mode: 'conservative', nrmProvider: 'bun', cleanupOldEnv: false })
    expect(assets).toContainEqual(expect.objectContaining({ id: 'nrm-1.3.1-bun', consumer: 'bun', packageSpec: 'nrm@1.3.1' }))
  })

  it('uses darwin-x64 for legacy Node 14 on Apple Silicon', () => {
    const asset = buildAssetRequirements(snapshot(), { mode: 'conservative', cleanupOldEnv: false }).find(item => item.id === 'node-14.21.3-archive')
    expect(asset?.url).toContain('node-v14.21.3-darwin-x64.tar.xz')
  })

  it('does not plan already installed baseline Node versions', () => {
    const input = snapshot()
    input.baselineNodes = [{ version: '14.21.3', path: '/node', manager: 'fnm', corepack: 'missing' }]
    expect(buildAssetRequirements(input, { mode: 'conservative', cleanupOldEnv: false }).some(asset => asset.id.startsWith('node-14.21.3-'))).toBe(false)
  })

  it('does not let an unselected manager satisfy conservative Node assets', () => {
    const input = snapshot()
    input.managers = [{ name: 'nvm', exists: true }, { name: 'fnm', exists: true }]
    input.baselineNodes = [{ version: '14.21.3', path: '/fnm/node', manager: 'fnm', corepack: 'active' }]
    const assets = buildAssetRequirements(input, { mode: 'conservative', manager: 'nvm', cleanupOldEnv: false })
    expect(assets.some(asset => asset.id === 'node-14.21.3-archive')).toBe(true)
  })

  it('gates installed pairs through their actual mixed pnpm consumers', () => {
    const input = snapshot()
    input.baselineNodes = [
      { version: '14.21.3', path: '/node14', manager: 'fnm', corepack: 'active' },
      { version: '16.19.0', path: '/node16', manager: 'fnm', corepack: 'missing' }
    ]
    const assets = buildAssetRequirements(input, { mode: 'conservative', cleanupOldEnv: false })
    expect(assets).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'pnpm-7.4.1-corepack', consumer: 'corepack' }),
      expect.objectContaining({ id: 'pnpm-7.4.1', consumer: 'npm' })
    ]))
  })

  it('requires exact Current and adds locked native/x64 Vite+ assets on Apple Silicon', () => {
    expect(() => buildAssetRequirements(snapshot(), { mode: 'aggressive', cleanupOldEnv: false })).toThrow('exact Current')
    const assets = buildAssetRequirements(snapshot(), { mode: 'aggressive', cleanupOldEnv: false }, { currentNode: '26.5.0' })
    expect(assets.map(asset => asset.id)).toEqual(expect.arrayContaining([
      'vite-plus-cli-darwin-arm64-0.2.4',
      'vite-plus-cli-darwin-x64-0.2.4',
      'vite-plus-package-0.2.4',
      'vite-plus-bootstrap-pnpm-10.33.0',
      'pnpm-latest-vite-plus',
      'node-26.5.0-archive'
    ]))
    expect(assets.find(asset => asset.id === 'vite-plus-cli-darwin-arm64-0.2.4')).toMatchObject({ consumer: 'curl', integrity: { algorithm: 'sha256', value: expect.stringMatching(/^[a-f0-9]{64}$/) } })
    expect(assets.filter(asset => asset.id.startsWith('pnpm-')).every(asset => asset.consumer === 'vite-plus')).toBe(true)
  })

  it('keeps every Vite+ Node asset even when legacy managers already have the baseline', () => {
    const input = snapshot()
    input.baselineNodes = [{ version: '14.21.3', path: '/old-nvm/node', manager: 'nvm', corepack: 'missing' }]
    const assets = buildAssetRequirements(input, { mode: 'aggressive', cleanupOldEnv: false }, { currentNode: '26.5.0' })
    expect(assets.some(asset => asset.id === 'node-14.21.3-archive')).toBe(true)
    expect(assets.filter(asset => asset.id.endsWith('-archive'))).toHaveLength(6)
    expect(assets.filter(asset => asset.id.startsWith('pnpm-'))).toHaveLength(4)
  })

  it('includes every deduped global package under the selected real consumer', () => {
    const pkg = { name: '@scope/cli', version: '2.3.4', source: 'registry' as const, manager: 'nvm' as const, bins: ['cli'], native: false, engineCompatible: true }
    const assets = buildAssetRequirements(snapshot(), { mode: 'aggressive', globalProvider: 'bun', cleanupOldEnv: false }, { currentNode: '26.5.0', migrationPackages: [pkg] })
    expect(assets).toContainEqual(expect.objectContaining({ id: 'global--scope-cli-2.3.4', consumer: 'bun', packageSpec: '@scope/cli@2.3.4' }))
  })
})
