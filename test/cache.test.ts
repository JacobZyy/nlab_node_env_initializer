import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { hasCompleteAssetCache, readAssetCacheManifest, verifyCacheEntry, writeAssetCacheManifest } from '../src/lib/network/cache'

describe('asset cache', () => {
  it('requires matching URL, size, path, and integrity', () => {
    const path = join(tmpdir(), `nlab-cache-${String(process.pid)}-${String(Date.now())}`)
    writeFileSync(path, 'asset')
    const digest = createHash('sha256').update('asset').digest('hex')
    const asset = { id: 'asset', required: true, consumer: 'curl' as const, source: 'official-artifact' as const, url: 'https://example.com/a', integrity: { algorithm: 'sha256' as const, value: digest } }
    const entry = { assetId: 'asset', url: asset.url, path, size: 5, integrity: asset.integrity }
    expect(verifyCacheEntry(asset, entry)).toBe(true)
    expect(verifyCacheEntry(asset, { ...entry, size: 4 })).toBe(false)
    expect(verifyCacheEntry(asset, { ...entry, url: 'https://example.com/b' })).toBe(false)
  })

  it('requires every required asset but ignores missing optional assets', () => {
    const path = join(tmpdir(), `nlab-cache-required-${String(process.pid)}-${String(Date.now())}`)
    writeFileSync(path, 'x')
    const required = { id: 'required', required: true, consumer: 'curl' as const, source: 'official-artifact' as const, url: 'https://example.com/r' }
    const optional = { id: 'optional', required: false, consumer: 'curl' as const, source: 'official-artifact' as const, url: 'https://example.com/o' }
    expect(hasCompleteAssetCache([required, optional], [{ assetId: 'required', url: required.url, path, size: 1 }])).toBe(true)
    expect(hasCompleteAssetCache([required], [])).toBe(false)
  })

  it('round-trips a validated cache manifest and ignores malformed JSON', () => {
    const root = join(tmpdir(), `nlab-cache-manifest-${String(process.pid)}-${String(Date.now())}`)
    const entry = { assetId: 'a', url: 'https://example.com/a', path: '/cache/a', size: 1 }
    writeAssetCacheManifest(root, [entry])
    expect(readAssetCacheManifest(root)).toEqual([entry])
    writeFileSync(join(root, 'manifest.json'), '{bad')
    expect(readAssetCacheManifest(root)).toEqual([])
  })
})
