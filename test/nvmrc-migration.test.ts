import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { ensureNodeVersionSymlink, inspectNodeVersionSymlink } from '../src/lib/migration/nvmrc'

function root(): string {
  const path = join(tmpdir(), `nlab-nvmrc-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  mkdirSync(path)
  return path
}

describe('.nvmrc authoritative symlink', () => {
  it('creates one relative .node-version symlink without rewriting .nvmrc', () => {
    const cwd = root()
    writeFileSync(join(cwd, '.nvmrc'), 'custom-alias\n')
    expect(inspectNodeVersionSymlink(cwd)).toBe('create-symlink')
    expect(ensureNodeVersionSymlink(cwd)).toBe('create-symlink')
    expect(lstatSync(join(cwd, '.node-version')).isSymbolicLink()).toBe(true)
    expect(readlinkSync(join(cwd, '.node-version'))).toBe('.nvmrc')
    expect(readFileSync(join(cwd, '.nvmrc'), 'utf8')).toBe('custom-alias\n')
  })

  it('replaces an existing regular file', () => {
    const cwd = root()
    writeFileSync(join(cwd, '.nvmrc'), '14.21.3\n')
    writeFileSync(join(cwd, '.node-version'), '24.15.0\n')
    expect(ensureNodeVersionSymlink(cwd)).toBe('replace-file')
    expect(readlinkSync(join(cwd, '.node-version'))).toBe('.nvmrc')
    expect(readFileSync(join(cwd, '.node-version'), 'utf8')).toBe('14.21.3\n')
  })

  it('keeps the exact relative link and replaces wrong or broken links', () => {
    const cwd = root()
    writeFileSync(join(cwd, '.nvmrc'), '24.15.0\n')
    symlinkSync('.nvmrc', join(cwd, '.node-version'))
    expect(ensureNodeVersionSymlink(cwd)).toBe('keep-symlink')

    const wrong = root()
    writeFileSync(join(wrong, '.nvmrc'), '24.15.0\n')
    symlinkSync('missing', join(wrong, '.node-version'))
    expect(inspectNodeVersionSymlink(wrong)).toBe('replace-symlink')
    expect(ensureNodeVersionSymlink(wrong)).toBe('replace-symlink')
    expect(readlinkSync(join(wrong, '.node-version'))).toBe('.nvmrc')
  })

  it('does not reverse-migrate when .nvmrc is absent', () => {
    const cwd = root()
    writeFileSync(join(cwd, '.node-version'), '24.15.0\n')
    expect(ensureNodeVersionSymlink(cwd)).toBe('no-nvmrc')
    expect(existsSync(join(cwd, '.node-version'))).toBe(true)
    expect(lstatSync(join(cwd, '.node-version')).isFile()).toBe(true)
  })
})
