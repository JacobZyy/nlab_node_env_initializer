import type { Writable } from 'node:stream'
import type { DownloadProgressEvent } from './download-manager'
import type { DownloadProgressRenderer } from './download-progress'

import cliProgress from 'cli-progress'
import { terminalErrorTheme } from '../terminal-theme'

interface ActiveBar {
  bar: cliProgress.SingleBar
  totalKnown: boolean
}

interface RendererState {
  total: number
  completed: number
  cached: number
  failed: number
}

function formatBytes(bytes: number): string {
  if (bytes < 1024)
    return `${bytes} B`
  if (bytes < 1024 * 1024)
    return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`
}

function label(assetId: string, width: number): string {
  if (assetId.length <= width)
    return assetId
  return `${assetId.slice(0, Math.max(1, width - 3))}...`
}

export function createTtyRenderer(stream: Writable & { columns?: number }): DownloadProgressRenderer {
  const multibar = new cliProgress.MultiBar({
    clearOnComplete: false,
    hideCursor: true,
    stream,
    format: '{label} {bar} {percentage}% {value}/{total} {meta}'
  }, cliProgress.Presets.shades_classic)
  const state: RendererState = { total: 0, completed: 0, cached: 0, failed: 0 }
  const bars = new Map<string, ActiveBar>()
  let aggregate: cliProgress.SingleBar | undefined
  let stopped = false

  const updateAggregate = (): void => {
    if (!aggregate)
      return
    aggregate.update(state.completed + state.cached + state.failed, {
      label: 'assets',
      meta: `cached ${state.cached} failed ${state.failed}`
    })
  }
  const startAsset = (event: Extract<DownloadProgressEvent, { type: 'asset-started' }>): void => {
    const width = Math.max(16, Math.min(36, (stream.columns ?? 100) - 64))
    bars.set(event.assetId, { bar: multibar.create(1, 0, { label: label(event.assetId, width), meta: 'starting' }), totalKnown: false })
  }
  const updateAsset = (event: Extract<DownloadProgressEvent, { type: 'asset-progress' }>): void => {
    const active = bars.get(event.assetId)
    if (!active)
      return
    const speed = `${formatBytes(event.bytesPerSecond)}/s`
    if (event.totalBytes && event.totalBytes > 0) {
      if (!active.totalKnown) {
        active.bar.setTotal(event.totalBytes)
        active.totalKnown = true
      }
      active.bar.update(event.downloadedBytes, { meta: `${formatBytes(event.downloadedBytes)}/${formatBytes(event.totalBytes)} ${speed}` })
      return
    }
    active.bar.update(0, { meta: `${formatBytes(event.downloadedBytes)} ${speed} active` })
  }
  const completeAsset = (event: Extract<DownloadProgressEvent, { type: 'asset-completed' }>): void => {
    state.completed += 1
    const active = bars.get(event.assetId)
    if (active) {
      active.bar.update(1, { meta: `${formatBytes(event.bytes)} done` })
      multibar.remove(active.bar)
      bars.delete(event.assetId)
    }
    updateAggregate()
  }
  const failAsset = (event: Extract<DownloadProgressEvent, { type: 'asset-failed' }>): void => {
    state.failed += 1
    const active = bars.get(event.assetId)
    if (active) {
      multibar.remove(active.bar)
      bars.delete(event.assetId)
    }
    multibar.log(`${terminalErrorTheme.error('failed')} ${event.assetId}: ${event.error}\n`)
    updateAggregate()
  }

  return {
    handle(event) {
      if (stopped)
        return
      switch (event.type) {
        case 'batch-started':
          state.total = event.total
          aggregate = multibar.create(event.total, 0, { label: 'assets', meta: `concurrency ${event.concurrency}` })
          return
        case 'asset-cached':
          state.cached += 1
          updateAggregate()
          return
        case 'asset-started':
          startAsset(event)
          return
        case 'asset-progress':
          updateAsset(event)
          return
        case 'asset-completed':
          completeAsset(event)
          return
        case 'asset-failed':
          failAsset(event)
      }
    },
    stop() {
      if (stopped)
        return
      stopped = true
      multibar.stop()
    }
  }
}
