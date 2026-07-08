import type { NvmVersion } from '../src/types'
import { describe, expect, it } from 'vitest'
import { buildMigrationPlan, parseNpmLsJson } from '../src/lib/nvm'

const FIXTURE_JSON = JSON.stringify({
  dependencies: {
    'npm': { version: '10.8.0' },
    'corepack': { version: '0.28.0' },
    'pnpm': { version: '9.10.0' },
    'ts-node': { version: '10.9.2' },
    'nodemon': { version: '3.1.4' },
  },
})

function makeVersion(over: Partial<NvmVersion> = {}): NvmVersion {
  return {
    version: 'v20.15.0',
    path: '/fake/.nvm/versions/node/v20.15.0',
    globalPackages: [],
    isDefault: false,
    ...over,
  }
}

describe('parseNpmLsJson', () => {
  it('returns only non-excluded packages', () => {
    const result = parseNpmLsJson(FIXTURE_JSON)
    expect(result).toHaveLength(2)
    const names = result.map(p => p.name)
    expect(names).toContain('ts-node')
    expect(names).toContain('nodemon')
    expect(names).not.toContain('npm')
    expect(names).not.toContain('corepack')
    expect(names).not.toContain('pnpm')
  })

  it('preserves version field for kept packages', () => {
    const result = parseNpmLsJson(FIXTURE_JSON)
    const tsNode = result.find(p => p.name === 'ts-node')
    expect(tsNode?.version).toBe('10.9.2')
    const nodemon = result.find(p => p.name === 'nodemon')
    expect(nodemon?.version).toBe('3.1.4')
  })

  it('returns [] for empty dependencies object', () => {
    expect(parseNpmLsJson(JSON.stringify({ dependencies: {} }))).toEqual([])
  })

  it('returns [] for object missing dependencies', () => {
    expect(parseNpmLsJson(JSON.stringify({ other: {} }))).toEqual([])
  })

  it('returns [] for malformed JSON', () => {
    expect(parseNpmLsJson('not json {')).toEqual([])
    expect(parseNpmLsJson('{ broken')).toEqual([])
  })

  it('returns [] for null input', () => {
    expect(parseNpmLsJson(null)).toEqual([])
  })

  it('returns [] for undefined input', () => {
    expect(parseNpmLsJson(undefined)).toEqual([])
  })

  it('returns [] for empty string', () => {
    expect(parseNpmLsJson('')).toEqual([])
  })

  it('skips dependency entries with non-object info', () => {
    const json = JSON.stringify({
      dependencies: {
        good: { version: '1.0.0' },
        bad: 'not-object',
        bad2: null,
      },
    })
    const result = parseNpmLsJson(json)
    expect(result).toHaveLength(1)
    expect(result[0]?.name).toBe('good')
  })
})

describe('buildMigrationPlan', () => {
  it('aggregates totals and picks default version', () => {
    const versions: NvmVersion[] = [
      makeVersion({
        version: 'v18.20.0',
        globalPackages: [
          { name: 'a', version: '1.0.0' },
          { name: 'b', version: '2.0.0' },
          { name: 'c', version: '3.0.0' },
        ],
        isDefault: false,
      }),
      makeVersion({
        version: 'v20.15.0',
        globalPackages: [
          { name: 'd', version: '4.0.0' },
          { name: 'e', version: '5.0.0' },
          { name: 'f', version: '6.0.0' },
          { name: 'g', version: '7.0.0' },
          { name: 'h', version: '8.0.0' },
        ],
        isDefault: true,
      }),
    ]
    const plan = buildMigrationPlan(versions)
    expect(plan.totalPackages).toBe(8)
    expect(plan.estimatedSeconds).toBe(60)
    expect(plan.defaultVersion).toBe('v20.15.0')
    expect(plan.versions).toBe(versions)
  })

  it('returns zero totals and empty default for empty versions', () => {
    const plan = buildMigrationPlan([])
    expect(plan.totalPackages).toBe(0)
    expect(plan.estimatedSeconds).toBe(0)
    expect(plan.defaultVersion).toBe('')
    expect(plan.versions).toEqual([])
  })

  it('falls back to first version when none is default', () => {
    const versions: NvmVersion[] = [
      makeVersion({ version: 'v18.20.0', isDefault: false }),
      makeVersion({ version: 'v20.15.0', isDefault: false }),
    ]
    const plan = buildMigrationPlan(versions)
    expect(plan.defaultVersion).toBe('v18.20.0')
  })

  it('computes estimatedSeconds for single version with packages', () => {
    const versions: NvmVersion[] = [
      makeVersion({
        version: 'v22.5.0',
        globalPackages: [
          { name: 'x', version: '1.0.0' },
          { name: 'y', version: '2.0.0' },
        ],
        isDefault: true,
      }),
    ]
    const plan = buildMigrationPlan(versions)
    expect(plan.totalPackages).toBe(2)
    expect(plan.estimatedSeconds).toBe(1 * 10 + 2 * 5)
    expect(plan.defaultVersion).toBe('v22.5.0')
  })
})
