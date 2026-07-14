import type { AssetRequirement } from '../src/types'

import { describe, expect, it } from 'vitest'

import { evaluateAssetGate } from '../src/lib/network/gate'

const assets: AssetRequirement[] = [
  { id: 'binary', required: true, consumer: 'curl', source: 'official-artifact', url: 'https://example.com/binary' },
  { id: 'package', required: true, consumer: 'npm', source: 'package-registry', url: 'https://example.com/package', packageSpec: 'package@1.0.0' },
  { id: 'vite-plus-package', required: true, consumer: 'vite-plus', source: 'package-registry', url: 'https://example.com/vite-plus' }
]

describe('asset gate', () => {
  it('blocks when a required consumer has not been verified', () => {
    expect(evaluateAssetGate(assets, {
      state: 'ready',
      entries: [{ assetId: 'binary', url: assets[0]?.url ?? '', path: '/cache/binary', size: 1 }],
      failedAssetIds: []
    }, [{ assetId: 'package', ok: true, stageDir: '/stage', packageCount: 1 }])).toMatchObject({ state: 'blocked', failedAssetIds: ['vite-plus-package'] })
  })

  it('becomes ready only after every actual consumer succeeds', () => {
    expect(evaluateAssetGate(assets, {
      state: 'ready',
      entries: [{ assetId: 'binary', url: assets[0]?.url ?? '', path: '/cache/binary', size: 1 }],
      failedAssetIds: []
    }, [{ assetId: 'package', ok: true, stageDir: '/stage', packageCount: 1 }], ['vite-plus-package']).state).toBe('ready')
  })

  it('allows degraded only for optional failures', () => {
    const optional = { id: 'optional', required: false, consumer: 'bun' as const, source: 'package-registry' as const, url: 'https://example.com/optional' }
    expect(evaluateAssetGate([...assets.slice(0, 1), optional], {
      state: 'ready',
      entries: [{ assetId: 'binary', url: assets[0]?.url ?? '', path: '/cache/binary', size: 1 }],
      failedAssetIds: []
    }, []).state).toBe('degraded')
  })
})
