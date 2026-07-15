import type { GlobalPackageRecord } from '../src/types'

import { describe, expect, it } from 'vitest'

import { buildMigrationManifest } from '../src/lib/migration/dedupe'

function pkg(name: string, version: string, overrides: Partial<GlobalPackageRecord> = {}): GlobalPackageRecord {
  return {
    name,
    version,
    source: 'registry',
    manager: 'fnm',
    owner: 'fnm',
    nodeVersion: '20.11.0',
    bins: [name],
    ...overrides
  }
}

function ordinaryCandidates(records: GlobalPackageRecord[]) {
  return buildMigrationManifest(records).candidates.filter(candidate => candidate.name !== 'nrm')
}

describe('migration candidate builder', () => {
  it('selects active npm when one package has conflicting observed versions', () => {
    const manifest = buildMigrationManifest([
      pkg('typescript', '5.6.0', { manager: 'bun', owner: undefined }),
      pkg('typescript', '5.9.3', { manager: 'npm', owner: 'fnm' })
    ])
    expect(manifest.candidates).toContainEqual(expect.objectContaining({ name: 'typescript', spec: 'typescript@5.9.3' }))
    expect(manifest.notAttempted).toContainEqual(expect.objectContaining({
      name: 'typescript',
      spec: 'typescript@5.6.0',
      status: 'not-attempted',
      reason: 'version-not-selected'
    }))
  })

  it('merges equal versions, origins, and bins', () => {
    const manifest = buildMigrationManifest([
      pkg('tool', '2.0.0', { manager: 'bun', owner: undefined, bins: ['tool-bun'] }),
      pkg('tool', '2.0.0', { manager: 'npm', owner: 'fnm', bins: ['tool'] })
    ])
    expect(manifest.candidates).toContainEqual(expect.objectContaining({
      name: 'tool',
      spec: 'tool@2.0.0',
      bins: ['tool', 'tool-bun'],
      origins: [
        expect.objectContaining({ provider: 'bun' }),
        expect.objectContaining({ provider: 'npm', owner: 'fnm' })
      ]
    }))
  })

  it('routes npm/Corepack/pnpm to base tooling while keeping nrm as required global', () => {
    const manifest = buildMigrationManifest([
      pkg('npm', '10.0.0'),
      pkg('corepack', '0.34.0'),
      pkg('pnpm', '10.12.4'),
      pkg('nrm', '1.3.1', { manager: 'bun', owner: undefined })
    ])
    expect(manifest.candidates.map(candidate => candidate.spec)).toEqual(['nrm@1.3.1'])
    expect(manifest.candidates[0]).toMatchObject({ required: true, requestedVersion: '1.3.1' })
  })

  it('creates default nrm only when no old nrm was observed', () => {
    expect(buildMigrationManifest([pkg('cowsay', '1.6.0')]).candidates[0]).toEqual({
      name: 'nrm',
      spec: 'nrm',
      required: true,
      origins: [],
      bins: ['nrm']
    })
  })

  it('attempts packages regardless of source, bins, or bin conflicts', () => {
    const candidates = ordinaryCandidates([
      pkg('cowsay', '1.6.0', { source: 'git', bins: [] }),
      pkg('one', '1.0.0', { bins: ['shared'] }),
      pkg('two', '2.0.0', { bins: ['shared'] })
    ])
    expect(candidates.map(candidate => candidate.spec)).toEqual(['cowsay@1.6.0', 'one@1.0.0', 'two@2.0.0'])
  })

  it('records only physically unreconstructable specs as not attempted', () => {
    const manifest = buildMigrationManifest([
      pkg('tool', 'latest'),
      pkg('../bad', '1.0.0')
    ])
    expect(manifest.notAttempted).toEqual([
      expect.objectContaining({ name: '../bad', reason: 'unreconstructable-spec' }),
      expect.objectContaining({ name: 'tool', reason: 'unreconstructable-spec' })
    ])
  })
})
