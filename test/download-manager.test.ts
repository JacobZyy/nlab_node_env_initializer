import type { DownloadRunner } from '../src/lib/network/download-manager'
import type { AssetRequirement } from '../src/types'

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { downloadAssets, sanitizeDownloadError } from '../src/lib/network/download-manager'

function root(): string {
  const path = join(tmpdir(), `nlab-download-manager-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  mkdirSync(path)
  return path
}

function asset(id: string, content?: string): AssetRequirement {
  return {
    id,
    required: true,
    consumer: 'curl',
    source: 'official-artifact',
    url: `https://example.com/${id}.tgz`,
    integrity: content ? { algorithm: 'sha256', value: createHash('sha256').update(content).digest('hex') } : undefined
  }
}

function deferred<T>(): { promise: Promise<T>, resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('download manager', () => {
  it('keeps active curl jobs under the configured concurrency and preserves input order', async () => {
    const cacheDir = root()
    const blockers = [deferred<void>(), deferred<void>(), deferred<void>()]
    const starts: string[] = []
    let active = 0
    let maxActive = 0
    const runner: DownloadRunner = vi.fn(async (_cmd, args) => {
      const output = args[args.indexOf('--output') + 1]!
      const url = args.at(-1)!
      const index = Number(url.match(/asset-(\d+)/)?.[1] ?? 0)
      starts.push(url)
      active += 1
      maxActive = Math.max(maxActive, active)
      await blockers[index]!.promise
      writeFileSync(output, `content-${index}`)
      active -= 1
      return { stdout: '', stderr: '', exitCode: 0 }
    })

    const pending = downloadAssets([asset('asset-0'), asset('asset-1'), asset('asset-2')], { cacheDir, env: {}, concurrency: 2, runner })
    await vi.waitUntil(() => starts.length === 2)
    blockers[1]!.resolve()
    await vi.waitUntil(() => starts.length === 3)
    blockers[0]!.resolve()
    blockers[2]!.resolve()

    const result = await pending

    expect(maxActive).toBe(2)
    expect(result.failedAssetIds).toEqual([])
    expect(result.entries.map(entry => entry.assetId)).toEqual(['asset-0', 'asset-1', 'asset-2'])
  })

  it('fails checksum mismatches without leaving partial or header files', async () => {
    const cacheDir = root()
    const runner: DownloadRunner = vi.fn(async (_cmd, args) => {
      writeFileSync(args[args.indexOf('--output') + 1]!, 'wrong')
      writeFileSync(args[args.indexOf('--dump-header') + 1]!, 'HTTP/1.1 200 OK\ncontent-length: 5\n\n')
      return { stdout: '', stderr: '', exitCode: 0 }
    })

    const result = await downloadAssets([asset('bad', 'expected')], { cacheDir, env: {}, runner })

    expect(result).toEqual({ entries: [], failedAssetIds: ['bad'] })
    expect(readdirSync(cacheDir).some(name => name.includes('.partial') || name.includes('.headers'))).toBe(false)
  })

  it('sanitizes URL query secrets and proxy credentials in failures', async () => {
    expect(sanitizeDownloadError('curl failed https://user:pass@example.com/file?token=secret&ok=1')).toBe('curl failed https://user:***@example.com/file?***')
  })

  it('writes verified final cache entries atomically', async () => {
    const cacheDir = root()
    const runner: DownloadRunner = vi.fn(async (_cmd, args) => {
      writeFileSync(args[args.indexOf('--output') + 1]!, 'ok')
      return { stdout: '', stderr: '', exitCode: 0 }
    })

    const result = await downloadAssets([asset('ok')], { cacheDir, env: {}, runner })

    expect(result.entries).toHaveLength(1)
    expect(existsSync(result.entries[0]!.path)).toBe(true)
  })
})
