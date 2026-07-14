import type { AssetCacheEntry, AssetRequirement } from '../../types'
import type { DownloadRunner } from './download-runner'

import { mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import process from 'node:process'

import { runDownloadJob } from './download-job'
import { createDownloadRunner, DEFAULT_DOWNLOAD_TIMEOUT_MS, sanitizeDownloadError, verifyExpectedIntegrity } from './download-runner'

export const DEFAULT_DOWNLOAD_CONCURRENCY = 2
export { createDownloadRunner, DEFAULT_DOWNLOAD_TIMEOUT_MS, sanitizeDownloadError, verifyExpectedIntegrity }

export type DownloadProgressEvent
  = | { type: 'batch-started', total: number, concurrency: number }
    | { type: 'asset-cached', assetId: string, completed: number, total: number, bytes: number }
    | { type: 'asset-started', assetId: string, index: number, total: number }
    | { type: 'asset-progress', assetId: string, downloadedBytes: number, totalBytes?: number, bytesPerSecond: number, elapsedMs: number }
    | { type: 'asset-completed', assetId: string, completed: number, total: number, bytes: number, elapsedMs: number }
    | { type: 'asset-failed', assetId: string, completed: number, total: number, error: string }
    | { type: 'batch-completed', completed: number, failed: number, cached: number }

export type { DownloadRunner, DownloadRunOptions } from './download-runner'

export interface DownloadManagerOptions {
  cacheDir: string
  env: Record<string, string | undefined>
  concurrency?: number
  timeoutMs?: number
  totalAssets?: number
  completedOffset?: number
  emitBatchEvents?: boolean
  signal?: AbortSignal
  onEvent?: (event: DownloadProgressEvent) => void
  runner?: DownloadRunner
}

export interface DownloadManagerResult {
  entries: AssetCacheEntry[]
  failedAssetIds: string[]
}

export interface DownloadJob {
  asset: AssetRequirement
  index: number
  finalPath: string
  partialPath: string
  headerPath: string
}

interface DownloadQueueState {
  next: number
  completed: number
}

interface DownloadBatchConfig {
  concurrency: number
  totalAssets: number
  completedOffset: number
  emitBatchEvents: boolean
  runner: DownloadRunner
}

interface WorkerOptions {
  jobs: readonly DownloadJob[]
  entries: Array<AssetCacheEntry | undefined>
  failedAssetIds: string[]
  state: DownloadQueueState
  config: DownloadBatchConfig
  options: DownloadManagerOptions
}

function cacheFilename(asset: AssetRequirement): string {
  return `${asset.id}-${basename(new URL(asset.url).pathname) || 'asset'}`
}

function makeJobs(assets: readonly AssetRequirement[], cacheDir: string): DownloadJob[] {
  const runId = `${String(process.pid)}-${String(Date.now())}-${Math.random().toString(16).slice(2)}`
  return assets.map((asset, index) => {
    const finalPath = join(cacheDir, cacheFilename(asset))
    const suffix = `${runId}-${index}`
    return {
      asset,
      index,
      finalPath,
      partialPath: `${finalPath}.${suffix}.partial`,
      headerPath: `${finalPath}.${suffix}.headers`
    }
  })
}

function resolveBatchConfig(options: DownloadManagerOptions, jobsLength: number): DownloadBatchConfig {
  return {
    concurrency: Math.max(1, options.concurrency ?? DEFAULT_DOWNLOAD_CONCURRENCY),
    totalAssets: options.totalAssets ?? jobsLength,
    completedOffset: options.completedOffset ?? 0,
    emitBatchEvents: options.emitBatchEvents ?? true,
    runner: options.runner ?? createDownloadRunner()
  }
}

function emitBatchStarted(options: DownloadManagerOptions, config: DownloadBatchConfig): void {
  if (config.emitBatchEvents)
    options.onEvent?.({ type: 'batch-started', total: config.totalAssets, concurrency: config.concurrency })
}

function emitBatchCompleted(options: DownloadManagerOptions, config: DownloadBatchConfig, completed: number, failed: number): void {
  if (config.emitBatchEvents)
    options.onEvent?.({ type: 'batch-completed', completed, failed, cached: 0 })
}

function compactEntries(entries: Array<AssetCacheEntry | undefined>): AssetCacheEntry[] {
  return entries.filter((entry): entry is AssetCacheEntry => Boolean(entry))
}

async function runDownloadWorker(workerOptions: WorkerOptions): Promise<void> {
  const { jobs, entries, failedAssetIds, state, config, options } = workerOptions
  while (state.next < jobs.length) {
    const current = state.next
    state.next += 1
    const entry = await runDownloadJob(
      jobs[current]!,
      {
        env: options.env,
        timeoutMs: options.timeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS,
        runner: config.runner,
        signal: options.signal,
        onEvent: options.onEvent,
        total: config.totalAssets,
        completedOffset: config.completedOffset,
        completed: () => state.completed
      }
    )
    if (entry) {
      entries[current] = entry
      state.completed += 1
    }
    else {
      failedAssetIds.push(jobs[current]!.asset.id)
    }
  }
}

export async function downloadAssets(assets: readonly AssetRequirement[], options: DownloadManagerOptions): Promise<DownloadManagerResult> {
  mkdirSync(options.cacheDir, { recursive: true, mode: 0o700 })
  const jobs = makeJobs(assets, options.cacheDir)
  const config = resolveBatchConfig(options, jobs.length)
  const entries: Array<AssetCacheEntry | undefined> = Array.from({ length: jobs.length })
  const failedAssetIds: string[] = []
  const state: DownloadQueueState = { next: 0, completed: 0 }
  emitBatchStarted(options, config)

  const workerCount = Math.min(config.concurrency, jobs.length)
  const workerPromises: Array<Promise<void>> = []
  for (let index = 0; index < workerCount; index += 1)
    workerPromises.push(runDownloadWorker({ jobs, entries, failedAssetIds, state, config, options }))
  await Promise.all(workerPromises)
  emitBatchCompleted(options, config, state.completed, failedAssetIds.length)
  return { entries: compactEntries(entries), failedAssetIds }
}
