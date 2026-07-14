import type { EnvironmentSnapshot, GlobalPackageRecord } from '../src/types'

import { describe, expect, it } from 'vitest'

import { buildAggressivePreview } from '../src/lib/plans/aggressive'

function snapshot(): EnvironmentSnapshot {
  return {
    platform: { os: 'darwin', arch: 'arm64' },
    shells: [],
    pathEntries: [],
    managers: [{ name: 'nvm', exists: true, path: '/home/u/.nvm' }],
    baselineNodes: [],
    tools: [],
    projectDeclarations: {},
    network: { state: 'ready', proxyUsed: true }
  }
}

function pkg(manager: GlobalPackageRecord['manager'] = 'nvm'): GlobalPackageRecord {
  return { name: 'typescript', version: '5.9.3', source: 'registry', manager, bins: ['tsc'], native: false, engineCompatible: true }
}

describe('aggressive plan', () => {
  it('locks proto and uses resolved Current as initial default', () => {
    expect(buildAggressivePreview({
      snapshot: snapshot(),
      choices: { mode: 'aggressive', cleanupOldEnv: false },
      home: '/home/u',
      currentNode: '26.5.0',
      packages: [pkg()],
      references: []
    })).toMatchObject({ protoVersion: '0.58.2', currentNode: '26.5.0', defaultNode: '26.5.0', globalProvider: 'proto', oldManagerPaths: ['/home/u/.nvm'] })
    expect(buildAggressivePreview({ snapshot: snapshot(), choices: { mode: 'aggressive', cleanupOldEnv: false }, home: '/home/u', currentNode: '26.5.0', packages: [], references: [] })).toMatchObject({
      nrmInitiallyPresent: false,
      manifest: { packages: [expect.objectContaining({ name: 'nrm', version: '1.3.1' })] }
    })
  })

  it('rejects unresolved Current aliases', () => {
    expect(() => buildAggressivePreview({ snapshot: snapshot(), choices: { mode: 'aggressive', cleanupOldEnv: false }, home: '/home/u', currentNode: 'latest', packages: [], references: [] })).toThrow('exact version')
  })

  it('preserves an existing valid proto default', () => {
    const input = snapshot()
    input.managers.push({ name: 'proto', exists: true, defaultVersion: '24.15.0' })
    expect(buildAggressivePreview({ snapshot: input, choices: { mode: 'aggressive', cleanupOldEnv: false }, home: '/home/u', currentNode: '26.5.0', packages: [], references: [] })).toMatchObject({ defaultNode: '24.15.0', preserveDefault: true })
  })

  it('normalizes old manager binaries to cleanup root directories', () => {
    const input = snapshot()
    input.managers = [
      { name: 'nvm', exists: true, path: '/home/u/.nvm' },
      { name: 'fnm', exists: true, path: '/home/u/.fnm/bin/fnm' }
    ]
    expect(buildAggressivePreview({ snapshot: input, choices: { mode: 'aggressive', cleanupOldEnv: false }, home: '/home/u', currentNode: '26.5.0', packages: [], references: [] }).oldManagerPaths).toEqual(['/home/u/.nvm', '/home/u/.fnm'])
  })

  it('excludes package-manager fnm paths from cleanup candidates', () => {
    const input = snapshot()
    input.managers = [{ name: 'fnm', exists: true, path: '/opt/homebrew/bin/fnm' }]
    expect(buildAggressivePreview({ snapshot: input, choices: { mode: 'aggressive', cleanupOldEnv: false }, home: '/home/u', currentNode: '26.5.0', packages: [], references: [] }).oldManagerPaths).toEqual([])
  })

  it('requires provider choice only for a valid existing Bun globals scheme', () => {
    const input = snapshot()
    input.tools.push({ name: 'bun', exists: true })
    expect(() => buildAggressivePreview({ snapshot: input, choices: { mode: 'aggressive', cleanupOldEnv: false }, home: '/home/u', currentNode: '26.5.0', packages: [pkg('bun')], references: [] })).toThrow('provider choice')
    expect(buildAggressivePreview({ snapshot: input, choices: { mode: 'aggressive', globalProvider: 'bun', cleanupOldEnv: false }, home: '/home/u', currentNode: '26.5.0', packages: [pkg('bun')], references: [] }).globalProvider).toBe('bun')
  })
})
