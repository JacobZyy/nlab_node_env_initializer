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
  it('selects the highest locally installed SemVer without registry latest', () => {
    const manifest = buildMigrationManifest([
      pkg('typescript', '5.6.0'),
      pkg('typescript', '5.10.0', { manager: 'nvm' }),
      pkg('typescript', '5.9.3')
    ])
    expect(manifest.packages).toEqual([expect.objectContaining({ name: 'typescript', version: '5.10.0', manager: 'nvm' })])
  })

  it('prefers stable over prerelease at the same core version', () => {
    expect(buildMigrationManifest([pkg('tool', '2.0.0-beta.2'), pkg('tool', '2.0.0')]).packages[0]?.version).toBe('2.0.0')
  })

  it.each([
    [pkg('npm', '10.0.0'), 'excluded'],
    [pkg('tool', 'latest'), 'invalid-version'],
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
