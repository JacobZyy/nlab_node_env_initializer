import type { AssetRequirement, NetworkState, PackageStageResult, PrefetchResult } from '../../types'

export interface AssetGateResult {
  state: NetworkState
  verifiedAssetIds: string[]
  failedAssetIds: string[]
}

function verifiedIds(
  curl: PrefetchResult,
  packages: readonly PackageStageResult[],
  consumerVerifiedAssetIds: readonly string[]
): Set<string> {
  return new Set([
    ...curl.entries.map(entry => entry.assetId),
    ...packages.filter(result => result.ok).map(result => result.assetId),
    ...consumerVerifiedAssetIds
  ])
}

export function evaluateAssetGate(
  assets: readonly AssetRequirement[],
  curl: PrefetchResult,
  packages: readonly PackageStageResult[],
  consumerVerifiedAssetIds: readonly string[] = []
): AssetGateResult {
  const verified = verifiedIds(curl, packages, consumerVerifiedAssetIds)
  const failed = assets.filter(asset => !verified.has(asset.id))
  const failedRequired = failed.some(asset => asset.required)
  const state: NetworkState = failedRequired ? 'blocked' : failed.length > 0 ? 'degraded' : curl.state === 'cached' ? 'cached' : 'ready'
  return {
    state,
    verifiedAssetIds: assets.filter(asset => verified.has(asset.id)).map(asset => asset.id),
    failedAssetIds: failed.map(asset => asset.id)
  }
}
