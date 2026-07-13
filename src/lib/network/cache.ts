import type { AssetCacheEntry, AssetRequirement } from '../../types'

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { atomicWriteFile } from '../transaction/files'

function verifyIntegrity(entry: AssetCacheEntry): boolean {
  if (!entry.integrity)
    return true
  if (entry.integrity.algorithm !== 'sha256' && entry.integrity.algorithm !== 'sha512')
    return false
  const digest = createHash(entry.integrity.algorithm).update(readFileSync(entry.path)).digest('hex')
  return digest === entry.integrity.value
}

export function verifyCacheEntry(asset: AssetRequirement, entry: AssetCacheEntry | undefined): boolean {
  if (!entry || entry.assetId !== asset.id || entry.url !== asset.url || !existsSync(entry.path))
    return false
  if (statSync(entry.path).size !== entry.size || entry.size <= 0)
    return false
  if (asset.integrity && JSON.stringify(entry.integrity) !== JSON.stringify(asset.integrity))
    return false
  return verifyIntegrity(entry)
}

export function hasCompleteAssetCache(
  assets: readonly AssetRequirement[],
  entries: readonly AssetCacheEntry[]
): boolean {
  const byId = new Map(entries.map(entry => [entry.assetId, entry]))
  return assets.filter(asset => asset.required).every(asset => verifyCacheEntry(asset, byId.get(asset.id)))
}

export function readAssetCacheManifest(cacheDir: string): AssetCacheEntry[] {
  const path = join(cacheDir, 'manifest.json')
  if (!existsSync(path))
    return []
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as unknown
    if (!Array.isArray(value))
      return []
    return value.filter((entry): entry is AssetCacheEntry => typeof entry === 'object'
      && entry !== null
      && typeof (entry as AssetCacheEntry).assetId === 'string'
      && typeof (entry as AssetCacheEntry).url === 'string'
      && typeof (entry as AssetCacheEntry).path === 'string'
      && typeof (entry as AssetCacheEntry).size === 'number')
  }
  catch {
    return []
  }
}

export function writeAssetCacheManifest(cacheDir: string, entries: readonly AssetCacheEntry[]): void {
  atomicWriteFile(join(cacheDir, 'manifest.json'), `${JSON.stringify(entries, null, 2)}\n`)
}
