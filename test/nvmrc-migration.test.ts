import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { migrateNvmrcToNodeVersion, normalizeNvmrcDeclaration } from '../src/lib/migration/nvmrc'

function root(): string {
  const path = join(tmpdir(), `nlab-nvmrc-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  mkdirSync(path)
  return path
}

describe('.nvmrc narrow migration', () => {
  it('copies a safe declaration without invoking broad migration behavior', () => {
    const cwd = root()
    writeFileSync(join(cwd, '.nvmrc'), 'v14.21.3\n')
    expect(migrateNvmrcToNodeVersion(cwd)).toBe(true)
    expect(readFileSync(join(cwd, '.node-version'), 'utf8')).toBe('14.21.3\n')
  })

  it('never overwrites an existing .node-version', () => {
    const cwd = root()
    writeFileSync(join(cwd, '.nvmrc'), '14.21.3\n')
    writeFileSync(join(cwd, '.node-version'), '24.15.0\n')
    expect(migrateNvmrcToNodeVersion(cwd)).toBe(false)
    expect(readFileSync(join(cwd, '.node-version'), 'utf8')).toBe('24.15.0\n')
  })

  it('rejects commands, multiline values, and unknown aliases', () => {
    expect(normalizeNvmrcDeclaration('$(touch /tmp/bad)')).toBeUndefined()
    expect(normalizeNvmrcDeclaration('14\n16')).toBeUndefined()
    expect(normalizeNvmrcDeclaration('custom-alias')).toBeUndefined()
    const cwd = root()
    writeFileSync(join(cwd, '.nvmrc'), 'custom-alias\n')
    expect(() => migrateNvmrcToNodeVersion(cwd)).toThrow('refusing automatic migration')
    expect(existsSync(join(cwd, '.node-version'))).toBe(false)
  })
})
