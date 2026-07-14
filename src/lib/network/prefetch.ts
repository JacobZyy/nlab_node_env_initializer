import type {
  AssetCacheEntry,
  AssetRequirement,
  PrefetchResult
} from '../../types'
import type { DownloadProgressEvent, DownloadRunner } from './download-manager'
import type { DownloadProgressRenderer } from './download-progress'

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import process from 'node:process'

import { hasCompleteAssetCache, verifyCacheEntry } from './cache'
import { DEFAULT_DOWNLOAD_CONCURRENCY, downloadAssets } from './download-manager'
import { createDownloadProgressRenderer } from './download-progress'

export interface PrefetchCurlAssetsOptions {
  runner?: DownloadRunner
  concurrency?: number
  timeoutMs?: number
  renderer?: DownloadProgressRenderer
  onEvent?: (event: DownloadProgressEvent) => void
}

function hashFile(path: string, algorithm: 'sha256' | 'sha512'): string {
  return createHash(algorithm).update(readFileSync(path)).digest('hex')
}

function parseChecksums(content: string): Map<string, string> {
  return new Map(content.split('\n').flatMap((line) => {
    const [digest, filename] = line.trim().split(/\s+/, 2)
    if (!digest || !filename || !/^[a-f0-9]{64}$/.test(digest))
      return []
    return [[filename.replace(/^\*/, ''), digest]]
  }))
}

export function verifyNodeArchivePair(checksumEntry: AssetCacheEntry, archiveEntry: AssetCacheEntry): AssetCacheEntry | undefined {
  const archiveFilename = basename(new URL(archiveEntry.url).pathname)
  const checksum = parseChecksums(readFileSync(checksumEntry.path, 'utf8')).get(archiveFilename)
  if (!checksum || hashFile(archiveEntry.path, 'sha256') !== checksum)
    return undefined
  return { ...archiveEntry, integrity: { algorithm: 'sha256', value: checksum } }
}

function downloadedState(assets: readonly AssetRequirement[], entries: AssetCacheEntry[], failedAssetIds: string[]): PrefetchResult['state'] {
  if (failedAssetIds.some(id => assets.find(asset => asset.id === id)?.required))
    return 'blocked'
  if (failedAssetIds.length > 0)
    return 'degraded'
  return entries.length > 0 ? 'ready' : 'blocked'
}

function verifyNodePairs(assets: readonly AssetRequirement[], entries: AssetCacheEntry[]): { entries: AssetCacheEntry[], failedAssetIds: string[] } {
  const byId = new Map(entries.map(entry => [entry.assetId, entry]))
  const failedAssetIds: string[] = []
  assets.filter(asset => /^node-.+-archive$/.test(asset.id)).forEach((asset) => {
    const prefix = asset.id.replace(/-archive$/, '')
    const archive = byId.get(asset.id)
    const checksums = byId.get(`${prefix}-checksums`)
    if (!archive || !checksums)
      return
    const verified = verifyNodeArchivePair(checksums, archive)
    if (verified) {
      byId.set(asset.id, verified)
    }
    else {
      byId.delete(asset.id)
      byId.delete(`${prefix}-checksums`)
      failedAssetIds.push(asset.id, `${prefix}-checksums`)
    }
  })
  return { entries: [...byId.values()], failedAssetIds }
}

export async function prefetchCurlAssets(
  assets: readonly AssetRequirement[],
  cacheDir: string,
  env: Record<string, string | undefined>,
  existingEntries: readonly AssetCacheEntry[] = [],
  options: PrefetchCurlAssetsOptions = {}
): Promise<PrefetchResult> {
  const curlAssets = assets.filter(asset => asset.consumer === 'curl')
  const renderer = options.renderer ?? createDownloadProgressRenderer({ stream: process.stderr, tty: process.stderr.isTTY === true })
  const emit = (event: DownloadProgressEvent): void => {
    options.onEvent?.(event)
    renderer.handle(event)
  }
  if (hasCompleteAssetCache(curlAssets, existingEntries)) {
    const nodePairs = verifyNodePairs(curlAssets, [...existingEntries])
    if (nodePairs.failedAssetIds.length === 0) {
      emit({ type: 'batch-started', total: curlAssets.length, concurrency: options.concurrency ?? DEFAULT_DOWNLOAD_CONCURRENCY })
      nodePairs.entries.forEach((entry, index) => {
        emit({ type: 'asset-cached', assetId: entry.assetId, completed: index + 1, total: curlAssets.length, bytes: entry.size })
      })
      emit({ type: 'batch-completed', completed: 0, failed: 0, cached: nodePairs.entries.length })
      renderer.stop()
      return { state: 'cached', entries: nodePairs.entries, failedAssetIds: [] }
    }
  }

  const entries: AssetCacheEntry[] = []
  const failedAssetIds: string[] = []
  const existingById = new Map(existingEntries.map(entry => [entry.assetId, entry]))
  const misses: AssetRequirement[] = []
  curlAssets.forEach((asset) => {
    const cached = existingById.get(asset.id)
    if (cached && verifyCacheEntry(asset, cached)) {
      entries.push(cached)
      return
    }
    misses.push(asset)
  })
  try {
    emit({ type: 'batch-started', total: curlAssets.length, concurrency: options.concurrency ?? DEFAULT_DOWNLOAD_CONCURRENCY })
    entries.forEach((entry, index) => {
      emit({ type: 'asset-cached', assetId: entry.assetId, completed: index + 1, total: curlAssets.length, bytes: entry.size })
    })
    const downloaded = await downloadAssets(misses, {
      cacheDir,
      env,
      concurrency: options.concurrency,
      timeoutMs: options.timeoutMs,
      totalAssets: curlAssets.length,
      completedOffset: entries.length,
      emitBatchEvents: false,
      runner: options.runner,
      onEvent: emit
    })
    entries.push(...downloaded.entries)
    failedAssetIds.push(...downloaded.failedAssetIds)
    const nodePairs = verifyNodePairs(curlAssets, entries)
    const allFailures = [...new Set([...failedAssetIds, ...nodePairs.failedAssetIds])]
    emit({ type: 'batch-completed', completed: downloaded.entries.length, failed: allFailures.length, cached: entries.length - downloaded.entries.length })
    return {
      state: downloadedState(curlAssets, nodePairs.entries, allFailures),
      entries: nodePairs.entries,
      failedAssetIds: allFailures
    }
  }
  finally {
    renderer.stop()
  }
}
