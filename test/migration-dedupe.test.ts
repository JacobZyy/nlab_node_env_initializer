import type { GlobalPackageRecord } from '../src/types'

import { describe, expect, it } from 'vitest'

import { buildMigrationManifest } from '../src/lib/migration/dedupe'

function pkg(name: string, version: string, overrides: Partial<GlobalPackageRecord> = {}): GlobalPackageRecord {
  return {
    name,
    version,
    source: 'registry',
    manager: 'fnm',
    nodeVersion: '20.11.0',
    bins: [name],
    native: false,
    engineCompatible: true,
    ...overrides
  }
}

describe('migration dedupe', () => {
  it('skips every package with conflicting installed versions', () => {
    const manifest = buildMigrationManifest([
      pkg('typescript', '5.6.0'),
      pkg('typescript', '5.10.0', { manager: 'nvm' }),
      pkg('typescript', '5.9.3')
    ])
    expect(manifest.packages).toEqual([])
    expect(manifest.exceptions.filter(item => item.reason === 'version-conflict')).toHaveLength(3)
  })

  it('merges equal versions and prefers active npm metadata', () => {
    const manifest = buildMigrationManifest([
      pkg('tool', '2.0.0', { manager: 'bun', bins: ['tool-bun'] }),
      pkg('tool', '2.0.0', { manager: 'npm', bins: ['tool'] })
    ])
    expect(manifest.packages).toEqual([expect.objectContaining({ name: 'tool', version: '2.0.0', manager: 'npm', bins: ['tool', 'tool-bun'] })])
  })

  it.each([
    [pkg('npm', '10.0.0'), 'excluded'],
    [pkg('pnpm', '10.12.4'), 'excluded'],
    [pkg('nrm', '1.3.1'), 'excluded'],
    [pkg('tool', 'latest'), 'invalid-version'],
    [pkg('tool', '1.0.0', { bins: [] }), 'no-bin'],
    [pkg('tool', '1.0.0', { bins: ['..'] }), 'invalid-bin'],
    [pkg('tool', '1.0.0', { source: 'git' }), 'unsupported-source'],
    [pkg('tool', '1.0.0', { native: true }), 'native-addon'],
    [pkg('tool', '1.0.0', { engineCompatible: false }), 'engine-incompatible']
  ] as const)('classifies exception %#', (record, reason) => {
    expect(buildMigrationManifest([record]).exceptions[0]?.reason).toBe(reason)
  })

  it('removes every package participating in a bin conflict', () => {
    const manifest = buildMigrationManifest([
      pkg('one', '1.0.0', { bins: ['shared'] }),
      pkg('two', '2.0.0', { bins: ['shared'] }),
      pkg('safe', '1.0.0')
    ])
    expect(manifest.binConflicts).toEqual({ shared: ['one', 'two'] })
    expect(manifest.packages.map(item => item.name)).toEqual(['safe'])
    expect(manifest.exceptions.filter(item => item.reason === 'bin-conflict')).toHaveLength(2)
  })
})
