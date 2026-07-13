import { describe, expect, it } from 'vitest'

import { REPORT_SCHEMA_VERSION, STATE_SCHEMA_VERSION, TOOLCHAIN_MATRIX } from '../src/constants'
import { decodeToolchainManifest, decodeVersionedPayload, ManifestError } from '../src/lib/manifest'

describe('toolchain manifest', () => {
  it('contains the five reviewed Node/pnpm pairs', () => {
    expect(decodeToolchainManifest(TOOLCHAIN_MATRIX)).toEqual([
      { node: '14.21.3', pnpm: '7.4.1', legacy: true },
      { node: '16.19.0', pnpm: '7.4.1', legacy: true },
      { node: '20.11.0', pnpm: '9.7.0', legacy: false },
      { node: '22.21.0', pnpm: '10.12.4', legacy: false },
      { node: '24.15.0', pnpm: '10.12.4', legacy: false }
    ])
  })

  it.each([
    [[{ node: '24', pnpm: '10.12.4', legacy: false }], 'exact SemVer'],
    [[{ node: '24.15.0', pnpm: 'latest', legacy: false }], 'exact SemVer'],
    [[{ node: '16.19.0', pnpm: '7.4.1', legacy: false }], 'legacy flag'],
    [[
      { node: '24.15.0', pnpm: '10.12.4', legacy: false },
      { node: '24.15.0', pnpm: '10.12.4', legacy: false }
    ], 'duplicate Node version']
  ])('rejects invalid manifest %#', (input, message) => {
    expect(() => decodeToolchainManifest(input)).toThrow(message)
  })

  it('does not contain a dynamic Current alias', () => {
    expect(TOOLCHAIN_MATRIX.map(pair => String(pair.node))).not.toContain('latest')
  })
})

describe('versioned payload', () => {
  it('accepts current state and report schema versions', () => {
    expect(decodeVersionedPayload({ schemaVersion: STATE_SCHEMA_VERSION }, STATE_SCHEMA_VERSION)).toEqual({ schemaVersion: 1 })
    expect(decodeVersionedPayload({ schemaVersion: REPORT_SCHEMA_VERSION }, REPORT_SCHEMA_VERSION)).toEqual({ schemaVersion: 1 })
  })

  it('rejects missing, fractional, and unsupported versions', () => {
    expect(() => decodeVersionedPayload({}, 1)).toThrow(ManifestError)
    expect(() => decodeVersionedPayload({ schemaVersion: 1.5 }, 1)).toThrow(ManifestError)
    expect(() => decodeVersionedPayload({ schemaVersion: 2 }, 1)).toThrow('unsupported schemaVersion')
  })
})
