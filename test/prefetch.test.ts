import type { PrefetchCommandRunner } from '../src/lib/network/prefetch'
import type { AssetRequirement } from '../src/types'

import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { prefetchCurlAssets, verifyNodeArchivePair } from '../src/lib/network/prefetch'

function root(): string {
  const path = join(tmpdir(), `nlab-prefetch-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  mkdirSync(path)
  return path
}

function asset(overrides: Partial<AssetRequirement> = {}): AssetRequirement {
  return { id: 'asset', required: true, consumer: 'curl', source: 'official-artifact', url: 'https://example.com/asset', ...overrides }
}

function downloader(content: string, exitCode = 0): PrefetchCommandRunner {
  return vi.fn((_cmd, args) => {
    const outputIndex = args.indexOf('--output')
    const path = args[outputIndex + 1]
    if (path && exitCode === 0)
      writeFileSync(path, content)
    return { stdout: '', stderr: '', exitCode }
  })
}

describe('prefetch curl assets', () => {
  it('downloads and verifies an expected SHA-256', () => {
    const digest = createHash('sha256').update('binary').digest('hex')
    const mock = downloader('binary')
    const result = prefetchCurlAssets([asset({ integrity: { algorithm: 'sha256', value: digest } })], root(), {}, [], mock)
    expect(result).toMatchObject({ state: 'ready', failedAssetIds: [] })
    expect(result.entries[0]).toMatchObject({ size: 6, integrity: { value: digest } })
    expect(mock).toHaveBeenCalledWith('curl', expect.not.arrayContaining(['--silent']), expect.objectContaining({ stream: true }))
  })

  it('blocks and removes a checksum mismatch', () => {
    const result = prefetchCurlAssets([asset({ integrity: { algorithm: 'sha256', value: '0'.repeat(64) } })], root(), {}, [], downloader('bad'))
    expect(result).toMatchObject({ state: 'blocked', entries: [], failedAssetIds: ['asset'] })
  })

  it('returns cached only when every required entry is complete', () => {
    const cacheRoot = root()
    const path = join(cacheRoot, 'asset')
    writeFileSync(path, 'cached')
    const input = asset()
    expect(prefetchCurlAssets([input], cacheRoot, {}, [{ assetId: 'asset', url: input.url, path, size: 6 }], downloader('unused')).state).toBe('cached')
  })

  it('blocks a downloaded Node pair when SHASUMS does not match', () => {
    const assets = [
      asset({ id: 'node-24.15.0-checksums', url: 'https://example.com/SHASUMS256.txt' }),
      asset({ id: 'node-24.15.0-archive', url: 'https://example.com/node-v24.15.0-darwin-arm64.tar.xz' })
    ]
    const runner: PrefetchCommandRunner = vi.fn((_cmd, args) => {
      const outputIndex = args.indexOf('--output')
      const path = args[outputIndex + 1]!
      writeFileSync(path, path.includes('SHASUMS') ? `${'0'.repeat(64)}  node-v24.15.0-darwin-arm64.tar.xz\n` : 'archive')
      return { stdout: '', stderr: '', exitCode: 0 }
    })
    expect(prefetchCurlAssets(assets, root(), {}, [], runner)).toMatchObject({
      state: 'blocked',
      entries: [],
      failedAssetIds: expect.arrayContaining(['node-24.15.0-archive', 'node-24.15.0-checksums'])
    })
  })
})

describe('node archive checksum', () => {
  it('verifies archive filename against SHASUMS256.txt', () => {
    const cacheRoot = root()
    const archiveFilename = 'node-v24.15.0-darwin-arm64.tar.xz'
    const archivePath = join(cacheRoot, `node-24.15.0-archive-${archiveFilename}`)
    writeFileSync(archivePath, 'node archive')
    const digest = createHash('sha256').update('node archive').digest('hex')
    const checksumPath = join(cacheRoot, 'checksums')
    writeFileSync(checksumPath, `${digest}  ${archiveFilename}\n`)
    expect(verifyNodeArchivePair(
      { assetId: 'checksums', url: 'https://example.com/SHASUMS256.txt', path: checksumPath, size: 1 },
      { assetId: 'archive', url: `https://example.com/${archiveFilename}`, path: archivePath, size: 12 }
    )?.integrity).toEqual({ algorithm: 'sha256', value: digest })
  })
})
