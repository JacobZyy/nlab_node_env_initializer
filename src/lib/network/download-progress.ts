import type { Writable } from 'node:stream'
import type { DownloadProgressEvent } from './download-manager'

import { createTtyRenderer } from './download-progress-tty'

export interface DownloadProgressRenderer {
  handle: (event: DownloadProgressEvent) => void
  stop: () => void
}

export interface DownloadProgressRendererOptions {
  stream: Writable & { isTTY?: boolean, columns?: number }
  tty?: boolean
}

function formatBytes(bytes: number): string {
  if (bytes < 1024)
    return `${bytes} B`
  if (bytes < 1024 * 1024)
    return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`
}

function formatDuration(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000))
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

function createNoopRenderer(): DownloadProgressRenderer {
  return { handle: () => {}, stop: () => {} }
}

function createLineRenderer(stream: Writable): DownloadProgressRenderer {
  return {
    handle(event) {
      if (event.type === 'asset-started')
        stream.write(`[${event.index + 1}/${event.total}] 开始 ${event.assetId}\n`)
      if (event.type === 'asset-cached')
        stream.write(`[${event.completed}/${event.total}] 缓存 ${event.assetId} · ${formatBytes(event.bytes)}\n`)
      if (event.type === 'asset-completed')
        stream.write(`[${event.completed}/${event.total}] 完成 ${event.assetId} · ${formatBytes(event.bytes)} · ${formatDuration(event.elapsedMs)}\n`)
      if (event.type === 'asset-failed')
        stream.write(`[${event.completed}/${event.total}] 失败 ${event.assetId} · ${event.error}\n`)
    },
    stop: () => {}
  }
}

export function createDownloadProgressRenderer(options?: DownloadProgressRendererOptions): DownloadProgressRenderer {
  if (!options)
    return createNoopRenderer()
  if (options.tty === true)
    return createTtyRenderer(options.stream)
  if (options.tty === false)
    return createLineRenderer(options.stream)
  if (options.stream.isTTY)
    return createTtyRenderer(options.stream)
  return createLineRenderer(options.stream)
}
