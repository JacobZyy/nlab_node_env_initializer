import type {
  AssetCacheEntry,
  AssetRequirement,
  IntegrityExpectation,
  PrefetchResult,
  RunOptions,
  RunResult
} from '../../types'

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'

import { run } from '../run'
import { hasCompleteAssetCache, verifyCacheEntry } from './cache'

export type PrefetchCommandRunner = (cmd: string, args: string[], opts: RunOptions) => RunResult

function hashFile(path: string, algorithm: 'sha256' | 'sha512'): string {
  return createHash(algorithm).update(readFileSync(path)).digest('hex')
}

function verifyExpectedIntegrity(path: string, integrity: IntegrityExpectation | undefined): boolean {
  if (!integrity)
    return true
  if (integrity.algorithm !== 'sha256' && integrity.algorithm !== 'sha512')
    return false
  return hashFile(path, integrity.algorithm) === integrity.value
}

function downloadAsset(
  asset: AssetRequirement,
  cacheDir: string,
  env: Record<string, string | undefined>,
  runner: PrefetchCommandRunner
): AssetCacheEntry | undefined {
  mkdirSync(cacheDir, { recursive: true, mode: 0o700 })
  const finalPath = join(cacheDir, `${asset.id}-${basename(new URL(asset.url).pathname) || 'asset'}`)
  const tempPath = `${finalPath}.partial`
  rmSync(tempPath, { force: true })
  const result = runner('curl', [
    '--fail',
    '--silent',
    '--show-error',
    '--location',
    '--retry',
    '3',
    '--continue-at',
    '-',
    '--output',
    tempPath,
    asset.url
  ], { allowFail: true, env, timeout: 300_000 })
  if (result.exitCode !== 0 || !existsSync(tempPath) || statSync(tempPath).size <= 0) {
    rmSync(tempPath, { force: true })
    return undefined
  }
  if (!verifyExpectedIntegrity(tempPath, asset.integrity)) {
    rmSync(tempPath, { force: true })
    return undefined
  }
  renameSync(tempPath, finalPath)
  return {
    assetId: asset.id,
    url: asset.url,
    path: finalPath,
    size: statSync(finalPath).size,
    integrity: asset.integrity
  }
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

// Downloads must be sequential to keep logs deterministic and avoid saturating user proxies.

export function prefetchCurlAssets(
  assets: readonly AssetRequirement[],
  cacheDir: string,
  env: Record<string, string | undefined>,
  existingEntries: readonly AssetCacheEntry[] = [],
  runner: PrefetchCommandRunner = run
): PrefetchResult {
  const curlAssets = assets.filter(asset => asset.consumer === 'curl')
  if (hasCompleteAssetCache(curlAssets, existingEntries)) {
    const nodePairs = verifyNodePairs(curlAssets, [...existingEntries])
    if (nodePairs.failedAssetIds.length === 0)
      return { state: 'cached', entries: nodePairs.entries, failedAssetIds: [] }
  }

  const entries: AssetCacheEntry[] = []
  const failedAssetIds: string[] = []
  const existingById = new Map(existingEntries.map(entry => [entry.assetId, entry]))
  // eslint-disable-next-line no-restricted-syntax
  for (const asset of curlAssets) {
    const cached = existingById.get(asset.id)
    const entry = verifyCacheEntry(asset, cached) ? cached : downloadAsset(asset, cacheDir, env, runner)
    if (entry)
      entries.push(entry)
    else
      failedAssetIds.push(asset.id)
  }
  const nodePairs = verifyNodePairs(curlAssets, entries)
  const allFailures = [...new Set([...failedAssetIds, ...nodePairs.failedAssetIds])]
  return {
    state: downloadedState(curlAssets, nodePairs.entries, allFailures),
    entries: nodePairs.entries,
    failedAssetIds: allFailures
  }
}
