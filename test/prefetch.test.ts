import type { DownloadRunner } from '../src/lib/network/download-manager'
import type { AssetRequirement } from '../src/types'

import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { prefetchCurlAssets, verifyNodeArchivePair } from '../src/lib/network/prefetch'

const noopRenderer = { handle: () => {}, stop: () => {} }

function root(): string {
  const path = join(tmpdir(), `nlab-prefetch-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  mkdirSync(path)
  return path
}

function asset(overrides: Partial<AssetRequirement> = {}): AssetRequirement {
  return { id: 'asset', required: true, consumer: 'curl', source: 'official-artifact', url: 'https://example.com/asset', ...overrides }
}

function downloader(content: string, exitCode = 0): DownloadRunner {
  return vi.fn((_cmd, args) => {
    const outputIndex = args.indexOf('--output')
    const path = args[outputIndex + 1]
    if (path && exitCode === 0)
      writeFileSync(path, content)
    return Promise.resolve({ stdout: '', stderr: '', exitCode })
  })
}

describe('prefetch curl assets', () => {
  it('downloads and verifies an expected SHA-256', async () => {
    const digest = createHash('sha256').update('binary').digest('hex')
    const mock = downloader('binary')
    const result = await prefetchCurlAssets([asset({ integrity: { algorithm: 'sha256', value: digest } })], root(), {}, [], { runner: mock, renderer: noopRenderer })
    expect(result).toMatchObject({ state: 'ready', failedAssetIds: [] })
    expect(result.entries[0]).toMatchObject({ size: 6, integrity: { value: digest } })
    expect(mock).toHaveBeenCalledWith('curl', expect.arrayContaining(['--silent', '--show-error']), expect.not.objectContaining({ stream: true }))
  })

  it('blocks and removes a checksum mismatch', async () => {
    const result = await prefetchCurlAssets([asset({ integrity: { algorithm: 'sha256', value: '0'.repeat(64) } })], root(), {}, [], { runner: downloader('bad'), renderer: noopRenderer })
    expect(result).toMatchObject({ state: 'blocked', entries: [], failedAssetIds: ['asset'] })
  })

  it('returns cached only when every required entry is complete', async () => {
    const cacheRoot = root()
    const path = join(cacheRoot, 'asset')
    writeFileSync(path, 'cached')
    const input = asset()
    await expect(prefetchCurlAssets([input], cacheRoot, {}, [{ assetId: 'asset', url: input.url, path, size: 6 }], { runner: downloader('unused'), renderer: noopRenderer })).resolves.toMatchObject({ state: 'cached' })
  })

  it('blocks a downloaded Node pair when SHASUMS does not match', async () => {
    const assets = [
      asset({ id: 'node-24.15.0-checksums', url: 'https://example.com/SHASUMS256.txt' }),
      asset({ id: 'node-24.15.0-archive', url: 'https://example.com/node-v24.15.0-darwin-arm64.tar.xz' })
    ]
    const runner: DownloadRunner = vi.fn((_cmd, args) => {
      const outputIndex = args.indexOf('--output')
      const path = args[outputIndex + 1]!
      writeFileSync(path, path.includes('SHASUMS') ? `${'0'.repeat(64)}  node-v24.15.0-darwin-arm64.tar.xz\n` : 'archive')
      return Promise.resolve({ stdout: '', stderr: '', exitCode: 0 })
    })
    await expect(prefetchCurlAssets(assets, root(), {}, [], { runner, renderer: noopRenderer })).resolves.toMatchObject({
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
