import type { OldManagerCleanupTarget } from '../src/types'

import { existsSync, mkdirSync, realpathSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { cleanupOldManagerPaths, validateCleanupTarget } from '../src/lib/migration/cleanup'

function fixture(): string {
  const home = join(tmpdir(), `nlab-cleanup-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  mkdirSync(home)
  return home
}

function target(path: string, manager: 'nvm' | 'fnm' = 'fnm', kinds: OldManagerCleanupTarget['kinds'] = ['launcher']): OldManagerCleanupTarget {
  return { manager, kinds, path }
}

describe('old manager cleanup safety', () => {
  it('accepts only real HOME launcher roots', () => {
    const home = fixture()
    mkdirSync(join(home, '.nvm'))
    expect(validateCleanupTarget(target(join(home, '.nvm'), 'nvm'), home)).toBe(realpathSync(join(home, '.nvm')))
    expect(() => validateCleanupTarget(target(home), home)).toThrow('allowlist')
    expect(() => validateCleanupTarget(target(join(home, 'anything')), home)).toThrow()
    expect(() => validateCleanupTarget(target('/tmp/.nvm', 'nvm'), home)).toThrow('allowlist')
  })

  it('accepts the captured FNM data root with known structure', () => {
    const home = fixture()
    const fnmDir = join(home, '.local', 'share', 'fnm')
    mkdirSync(join(fnmDir, 'node-versions', 'v24.15.0'), { recursive: true })
    mkdirSync(join(fnmDir, 'aliases'))
    expect(validateCleanupTarget(target(fnmDir, 'fnm', ['data']), home, fnmDir)).toBe(realpathSync(fnmDir))
    expect(validateCleanupTarget(target(fnmDir, 'fnm', ['data']), home, '.local/share/fnm')).toBe(realpathSync(fnmDir))
  })

  it('rejects mismatched, fake, outside, and symlinked FNM data roots', () => {
    const home = fixture()
    const fnmDir = join(home, '.local', 'share', 'fnm')
    mkdirSync(fnmDir, { recursive: true })
    expect(() => validateCleanupTarget(target(fnmDir, 'fnm', ['data']), home, join(home, 'other', 'fnm'))).toThrow('differs from snapshot')
    expect(() => validateCleanupTarget(target(fnmDir, 'fnm', ['data']), home, fnmDir)).toThrow('node-versions')

    const outside = join(tmpdir(), `outside-fnm-${String(process.pid)}-${String(Date.now())}`)
    mkdirSync(join(outside, 'node-versions'), { recursive: true })
    expect(() => validateCleanupTarget(target(outside, 'fnm', ['data']), home, outside)).toThrow('outside HOME')

    const linkedHome = fixture()
    const real = join(linkedHome, 'real-fnm')
    mkdirSync(join(real, 'node-versions'), { recursive: true })
    symlinkSync(real, join(linkedHome, 'fnm'))
    expect(() => validateCleanupTarget(target(join(linkedHome, 'fnm'), 'fnm', ['data']), linkedHome, join(linkedHome, 'fnm'))).toThrow('symlink')
  })

  it('continues after one authorized target fails', () => {
    const home = fixture()
    const outside = join(home, 'outside')
    mkdirSync(outside)
    symlinkSync(outside, join(home, '.nvm'))
    mkdirSync(join(home, '.fnm'))
    const valid = target(join(home, '.fnm'))
    const invalid = target(join(home, '.nvm'), 'nvm')
    expect(cleanupOldManagerPaths([valid, invalid], home)).toEqual({
      deleted: [{ ...valid, path: `${realpathSync(home)}/.fnm` }],
      failed: [{ target: invalid, error: expect.stringContaining('symlink') }]
    })
    expect(existsSync(join(home, '.fnm'))).toBe(false)
  })
})
