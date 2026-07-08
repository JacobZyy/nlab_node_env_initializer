import type { PlatformInfo } from '../types'
import { Buffer } from 'node:buffer'
import { spawnSync } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { arch, platform } from 'node:os'
import { dirname } from 'node:path'
import { consola } from 'consola'
import { GHPROXY, NPM_MIRROR } from '../constants'

/** Detect current platform os+arch. Throws on unsupported. */
export function detectPlatform(): PlatformInfo {
  const os
    = platform() === 'darwin'
      ? 'darwin'
      : platform() === 'linux'
        ? 'linux'
        : null
  if (os === null)
    throw new Error(`Unsupported platform: ${String(platform())}`)

  const architecture = arch() === 'arm64' ? 'arm64' : arch() === 'x64' ? 'x64' : null
  if (architecture === null)
    throw new Error(`Unsupported arch: ${String(arch())}`)

  return { os, arch: architecture }
}

/** Build npmmirror bun binary download URL. */
export function buildBunUrl(os: string, archName: string, registry?: string): string {
  const base = registry ?? NPM_MIRROR
  return `${base}/-/binary/bun/latest/bun-${os}-${archName}.zip`
}

/** Prefix a GitHub URL with ghproxy. Non-GitHub URLs returned unchanged. */
export function withGhproxy(url: string): string {
  if (url.startsWith('https://github.com'))
    return `${GHPROXY}/${url}`
  return url
}

/** Build fnm GitHub release download URL through ghproxy. */
export function buildFnmGhproxyUrl(os: string): string {
  return `${GHPROXY}/https://github.com/Schniz/fnm/releases/latest/download/fnm-${os}.zip`
}

/** Stream a binary from url to dest via fetch. Retries once on network error. */
export async function downloadBinary(
  url: string,
  dest: string,
  opts?: { timeout?: number },
): Promise<void> {
  const timeoutMs = opts?.timeout ?? 120_000

  const attempt = async (): Promise<void> => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      consola.info(`Downloading ${url}`)
      const res = await fetch(url, { signal: controller.signal })
      if (!res.ok)
        throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`)
      if (!res.body)
        throw new Error(`Empty response body for ${url}`)

      await mkdir(dirname(dest), { recursive: true })
      const stream = createWriteStream(dest)
      const reader = res.body.getReader()

      await new Promise<void>((resolve, reject) => {
        const pump = async (): Promise<void> => {
          const { done, value } = await reader.read()
          if (done) {
            stream.end(resolve)
            return
          }
          stream.write(Buffer.from(value), pump as (err: Error | null | undefined) => void)
        }
        pump().catch(reject)
        stream.on('error', reject)
      })
    }
    finally {
      clearTimeout(timer)
    }
  }

  try {
    await attempt()
  }
  catch (firstErr) {
    consola.info(`Download failed, retrying once: ${String(firstErr)}`)
    try {
      await attempt()
    }
    catch (secondErr) {
      throw new Error(`Download failed after retry: ${String(secondErr)}`)
    }
  }
}

/** Extract a zip file to dir via system unzip. Throws on non-zero exit. */
export function extractZip(file: string, dir: string): void {
  const result = spawnSync('unzip', ['-o', file, '-d', dir])
  if (result.status !== 0)
    throw new Error(`unzip failed (exit ${String(result.status)}): ${String(result.stderr)}`)
}

/** Extract a tar.gz file to dir via system tar. Throws on non-zero exit. */
export function extractTarGz(file: string, dir: string): void {
  const result = spawnSync('tar', ['-xzf', file, '-C', dir])
  if (result.status !== 0)
    throw new Error(`tar failed (exit ${String(result.status)}): ${String(result.stderr)}`)
}
