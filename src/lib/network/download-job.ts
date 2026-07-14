import type { AssetCacheEntry } from '../../types'
import type { DownloadJob, DownloadProgressEvent } from './download-manager'
import type { DownloadRunner } from './download-runner'

import { existsSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'

import { DEFAULT_DOWNLOAD_TIMEOUT_MS, sanitizeDownloadError, verifyExpectedIntegrity } from './download-runner'

interface DownloadJobOptions {
  env: Record<string, string | undefined>
  timeoutMs?: number
  runner: DownloadRunner
  signal?: AbortSignal
  onEvent?: (event: DownloadProgressEvent) => void
  total: number
  completedOffset: number
  completed: () => number
}

function readSize(path: string): number {
  return existsSync(path) ? statSync(path).size : 0
}

function readTotalBytes(headerPath: string): number | undefined {
  if (!existsSync(headerPath))
    return undefined
  const headers = readFileSync(headerPath, 'utf8').split(/\r?\n\r?\n/).at(-1) ?? ''
  const match = headers.match(/^content-length:\s*(\d+)\s*$/im)
  return match ? Number(match[1]) : undefined
}

function verifyDownloadedPartial(job: DownloadJob): void {
  if (!existsSync(job.partialPath) || statSync(job.partialPath).size <= 0)
    throw new Error('empty download')
  if (!verifyExpectedIntegrity(job.partialPath, job.asset.integrity))
    throw new Error('integrity mismatch')
}

// Download lifecycle deliberately converges retries, integrity, progress, and cleanup.

export async function runDownloadJob(job: DownloadJob, options: DownloadJobOptions): Promise<AssetCacheEntry | undefined> {
  const startedAt = Date.now()
  options.onEvent?.({ type: 'asset-started', assetId: job.asset.id, index: options.completedOffset + job.index, total: options.total })
  rmSync(job.partialPath, { force: true })
  rmSync(job.headerPath, { force: true })

  const samples: Array<{ time: number, bytes: number }> = []
  const sample = (): void => {
    const now = Date.now()
    const bytes = readSize(job.partialPath)
    samples.push({ time: now, bytes })
    while (samples.length > 0 && now - samples[0]!.time > 5_000)
      samples.shift()
    const first = samples[0]
    const bytesPerSecond = first && now > first.time ? Math.max(0, Math.round((bytes - first.bytes) * 1000 / (now - first.time))) : 0
    options.onEvent?.({
      type: 'asset-progress',
      assetId: job.asset.id,
      downloadedBytes: bytes,
      totalBytes: readTotalBytes(job.headerPath),
      bytesPerSecond,
      elapsedMs: now - startedAt
    })
  }

  const timer = setInterval(sample, 250)
  try {
    if (options.signal?.aborted)
      throw new Error('download aborted')
    const result = await options.runner('curl', [
      '--fail',
      '--silent',
      '--show-error',
      '--location',
      '--retry',
      '3',
      '--continue-at',
      '-',
      '--dump-header',
      job.headerPath,
      '--output',
      job.partialPath,
      job.asset.url
    ], { allowFail: true, env: options.env, timeout: options.timeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS, signal: options.signal })
    sample()
    if (options.signal?.aborted)
      throw new Error('download aborted')
    if (result.exitCode !== 0)
      throw new Error(sanitizeDownloadError(result.stderr || `curl exit ${String(result.exitCode)}`))
    verifyDownloadedPartial(job)
    renameSync(job.partialPath, job.finalPath)
    const size = statSync(job.finalPath).size
    options.onEvent?.({ type: 'asset-completed', assetId: job.asset.id, completed: options.completedOffset + options.completed() + 1, total: options.total, bytes: size, elapsedMs: Date.now() - startedAt })
    return { assetId: job.asset.id, url: job.asset.url, path: job.finalPath, size, integrity: job.asset.integrity }
  }
  catch (error) {
    rmSync(job.partialPath, { force: true })
    options.onEvent?.({
      type: 'asset-failed',
      assetId: job.asset.id,
      completed: options.completedOffset + options.completed(),
      total: options.total,
      error: sanitizeDownloadError(error instanceof Error ? error.message : String(error))
    })
    return undefined
  }
  finally {
    clearInterval(timer)
    rmSync(job.headerPath, { force: true })
  }
}
