import type { Buffer } from 'node:buffer'

import { Writable } from 'node:stream'
import { describe, expect, it } from 'vitest'

import { createDownloadProgressRenderer } from '../src/lib/network/download-progress'

class MemoryStream extends Writable {
  readonly chunks: string[] = []
  readonly isTTY = false

  override _write(chunk: Buffer | string, _encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    this.chunks.push(String(chunk))
    callback()
  }
}

describe('download progress renderer', () => {
  it('prints only deterministic lifecycle lines for non-TTY streams', () => {
    const stream = new MemoryStream()
    const renderer = createDownloadProgressRenderer({ stream, tty: false })

    renderer.handle({ type: 'batch-started', total: 2, concurrency: 2 })
    renderer.handle({ type: 'asset-started', assetId: 'node-archive', index: 0, total: 2 })
    renderer.handle({ type: 'asset-progress', assetId: 'node-archive', downloadedBytes: 1024, totalBytes: 2048, bytesPerSecond: 512, elapsedMs: 1000 })
    renderer.handle({ type: 'asset-completed', assetId: 'node-archive', completed: 1, total: 2, bytes: 2048, elapsedMs: 2000 })
    renderer.handle({ type: 'asset-cached', assetId: 'vite-plus', completed: 2, total: 2, bytes: 4096 })
    renderer.stop()
    renderer.stop()

    expect(stream.chunks.join('')).toBe(`${[
      '[1/2] 开始 node-archive',
      '[1/2] 完成 node-archive · 2.0 KiB · 2s',
      '[2/2] 缓存 vite-plus · 4.0 KiB'
    ].join('\n')}\n`)
    expect(stream.chunks.join('')).not.toContain('% Total')
    expect(stream.chunks.join('')).not.toContain('\u001B[')
  })

  it('prints failed lifecycle lines without sampling output', () => {
    const stream = new MemoryStream()
    const renderer = createDownloadProgressRenderer({ stream, tty: false })

    renderer.handle({ type: 'asset-started', assetId: 'asset', index: 0, total: 1 })
    renderer.handle({ type: 'asset-progress', assetId: 'asset', downloadedBytes: 1, bytesPerSecond: 1, elapsedMs: 1000 })
    renderer.handle({ type: 'asset-failed', assetId: 'asset', completed: 0, total: 1, error: 'curl exit 28' })

    expect(stream.chunks).toEqual([
      '[1/1] 开始 asset\n',
      '[0/1] 失败 asset · curl exit 28\n'
    ])
  })
})
