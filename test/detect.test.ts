import { describe, expect, it } from 'vitest'
import { inferMethodFromPath } from '../src/lib/detect'

describe('inferMethodFromPath', () => {
  it('returns brew for /opt/homebrew/ path', () => {
    expect(inferMethodFromPath('/opt/homebrew/bin/bun', 'bun')).toBe('brew')
  })

  it('returns brew for paths containing /homebrew/', () => {
    expect(inferMethodFromPath('/usr/local/homebrew/bin/fnm', 'fnm')).toBe('brew')
  })

  it('returns cargo for /.cargo/bin/ paths', () => {
    expect(inferMethodFromPath('/Users/x/.cargo/bin/fnm', 'fnm')).toBe('cargo')
  })

  it('returns binary for bun itself at ~/.bun/bin/bun', () => {
    expect(inferMethodFromPath('/Users/x/.bun/bin/bun', 'bun')).toBe('binary')
  })

  it('returns bun-global for corepack installed via bun', () => {
    expect(inferMethodFromPath('/Users/x/.bun/bin/corepack', 'corepack')).toBe('bun-global')
  })

  it('returns bun-global for nrm installed via bun', () => {
    expect(inferMethodFromPath('/Users/x/.bun/bin/nrm', 'nrm')).toBe('bun-global')
  })

  it('returns binary for fnm itself at ~/.fnm/', () => {
    expect(inferMethodFromPath('/Users/x/.fnm/bin/fnm', 'fnm')).toBe('binary')
  })

  it('returns node-bundled for corepack next to fnm-managed node', () => {
    expect(
      inferMethodFromPath('/Users/x/.fnm/versions/node/v20.15.0/bin/corepack', 'corepack'),
    ).toBe('node-bundled')
  })

  it('returns node-bundled for corepack next to nvm-managed node', () => {
    expect(
      inferMethodFromPath('/Users/x/.nvm/versions/node/v18.20.0/bin/corepack', 'corepack'),
    ).toBe('node-bundled')
  })

  it('returns npm-global for paths under /lib/node_modules/', () => {
    expect(inferMethodFromPath('/usr/local/lib/node_modules/nrm/bin/nrm', 'nrm')).toBe('npm-global')
  })

  it('returns npm-global for paths under /npm-global/', () => {
    expect(
      inferMethodFromPath('/Users/x/.npm-global/bin/corepack', 'corepack'),
    ).toBe('npm-global')
  })

  it('falls back to npm-global for unknown paths', () => {
    expect(inferMethodFromPath('/usr/local/bin/something', 'nrm')).toBe('npm-global')
  })
})
