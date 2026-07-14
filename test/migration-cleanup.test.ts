import { existsSync, mkdirSync, realpathSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { cleanupOldManagerPaths, validateCleanupPath } from '../src/lib/migration/cleanup'

function fixture(): string {
  const home = join(tmpdir(), `nlab-cleanup-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  mkdirSync(home)
  return home
}

describe('old manager cleanup safety', () => {
  it('only accepts real .nvm/.fnm directories directly below HOME', () => {
    const home = fixture()
    mkdirSync(join(home, '.nvm'))
    expect(validateCleanupPath(join(home, '.nvm'), home)).toBe(realpathSync(join(home, '.nvm')))
    expect(() => validateCleanupPath(home, home)).toThrow('allowlist')
    expect(() => validateCleanupPath(join(home, 'anything'), home)).toThrow()
    expect(() => validateCleanupPath('/tmp/.nvm', home)).toThrow('allowlist')
  })

  it('rejects symlink traversal and validates every target before deleting any', () => {
    const home = fixture()
    const outside = join(home, 'outside')
    mkdirSync(outside)
    symlinkSync(outside, join(home, '.nvm'))
    mkdirSync(join(home, '.fnm'))
    expect(cleanupOldManagerPaths([join(home, '.fnm'), join(home, '.nvm')], home)).toEqual({
      deleted: [],
      failed: [{ path: join(home, '.nvm'), error: expect.stringContaining('symlink') }]
    })
    expect(existsSync(join(home, '.fnm'))).toBe(true)
  })

  it('reports deleted paths after full pre-validation', () => {
    const home = fixture()
    mkdirSync(join(home, '.nvm'))
    expect(cleanupOldManagerPaths([join(home, '.nvm')], home)).toEqual({ deleted: [`${realpathSync(home)}/.nvm`], failed: [] })
  })
})
