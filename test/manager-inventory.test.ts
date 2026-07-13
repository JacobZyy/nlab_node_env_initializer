import { describe, expect, it } from 'vitest'

import {
  classifyCorepackState,
  createBaselineNodeSnapshot,
  parseManagerVersions,
  selectBaselineVersions
} from '../src/lib/managers/inventory'

describe('manager inventory', () => {
  it('parses fnm/nvm-style inventory and removes duplicates', () => {
    expect(parseManagerVersions('* v14.21.3\n  v20.11.0\ndefault -> v20.11.0\n')).toEqual(['14.21.3', '20.11.0'])
  })

  it('limits common snapshot to reviewed baseline versions', () => {
    expect(selectBaselineVersions(['14.21.3', '18.20.4', '24.15.0'])).toEqual(['14.21.3', '24.15.0'])
  })

  it.each([
    [undefined, undefined, undefined, 'missing'],
    ['/node/bin/corepack', undefined, undefined, 'installed-disabled'],
    ['/node/bin/corepack', '/other/bin/pnpm', '/node/bin/pnpx', 'installed-disabled'],
    ['/node/bin/corepack', '/node/bin/pnpm', undefined, 'installed-disabled'],
    ['/node/bin/corepack', '/node/bin/pnpm', '/node/bin/pnpx', 'active']
  ] as const)('classifies Corepack %s / pnpm %s / pnpx %s as %s', (corepackPath, pnpmPath, pnpxPath, expected) => {
    expect(classifyCorepackState('/node/bin/node', corepackPath, pnpmPath, pnpxPath)).toBe(expected)
  })

  it('creates a baseline snapshot from absolute command evidence', () => {
    expect(createBaselineNodeSnapshot({
      version: '20.11.0',
      nodePath: '/fnm/node-versions/v20.11.0/installation/bin/node',
      corepackPath: '/fnm/node-versions/v20.11.0/installation/bin/corepack',
      pnpmPath: '/fnm/node-versions/v20.11.0/installation/bin/pnpm',
      pnpxPath: '/fnm/node-versions/v20.11.0/installation/bin/pnpx',
      pnpmVersion: '9.7.0',
      manager: 'fnm'
    })).toMatchObject({ version: '20.11.0', corepack: 'active', pnpm: { exists: true, version: '9.7.0' } })
  })
})
