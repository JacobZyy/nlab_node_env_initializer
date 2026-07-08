import { platform } from 'node:os'
import { describe, expect, it } from 'vitest'
import { GHPROXY, NPM_MIRROR } from '../src/constants'
import {
  buildBunUrl,
  buildFnmGhproxyUrl,
  detectPlatform,
  withGhproxy,
} from '../src/lib/network'

describe('withGhproxy', () => {
  it('prefixes GitHub URLs with ghproxy', () => {
    expect(withGhproxy('https://github.com/x')).toBe(`${GHPROXY}/https://github.com/x`)
  })

  it('returns non-GitHub URLs unchanged', () => {
    expect(withGhproxy('https://other.com/x')).toBe('https://other.com/x')
  })
})

describe('buildBunUrl', () => {
  it('constructs URL with default registry', () => {
    const url = buildBunUrl('darwin', 'arm64')
    expect(url.startsWith(NPM_MIRROR)).toBe(true)
    expect(url).toContain('bun-darwin-arm64.zip')
  })

  it('uses custom registry when provided', () => {
    const url = buildBunUrl('darwin', 'arm64', 'https://custom.com')
    expect(url.startsWith('https://custom.com')).toBe(true)
    expect(url).toContain('bun-darwin-arm64.zip')
  })
})

describe('buildFnmGhproxyUrl', () => {
  it('constructs URL through ghproxy', () => {
    const url = buildFnmGhproxyUrl('darwin')
    expect(url).toContain('ghproxy.com')
    expect(url).toContain('fnm-darwin.zip')
  })
})

describe('detectPlatform', () => {
  it('returns valid os and arch', () => {
    const info = detectPlatform()
    expect(['darwin', 'linux']).toContain(info.os)
    expect(['arm64', 'x64']).toContain(info.arch)
  })

  it('os matches process.platform for current machine', () => {
    const info = detectPlatform()
    const expected
      = platform() === 'darwin'
        ? 'darwin'
        : platform() === 'linux'
          ? 'linux'
          : null
    if (expected !== null)
      expect(info.os).toBe(expected)
  })
})
