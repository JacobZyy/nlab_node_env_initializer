import type { IntegrityExpectation, RunOptions, RunResult } from '../../types'

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import process from 'node:process'

export const DEFAULT_DOWNLOAD_TIMEOUT_MS = 300_000

export interface DownloadRunOptions extends RunOptions {
  signal?: AbortSignal
}

export type DownloadRunner = (cmd: string, args: string[], opts: DownloadRunOptions) => Promise<RunResult>

function hashFile(path: string, algorithm: 'sha256' | 'sha512'): string {
  return createHash(algorithm).update(readFileSync(path)).digest('hex')
}

export function verifyExpectedIntegrity(path: string, integrity: IntegrityExpectation | undefined): boolean {
  if (!integrity)
    return true
  if (integrity.algorithm !== 'sha256' && integrity.algorithm !== 'sha512')
    return false
  return hashFile(path, integrity.algorithm) === integrity.value
}

export function sanitizeDownloadError(value: string): string {
  return value
    .replace(/https?:\/\/([^:@/\s]+):([^@/\s]+)@/g, (_match, user) => `https://${user}:***@`)
    .replace(/([?&](?:token|access_token|auth|password|passwd|key|signature|sig)=)[^&\s]+/gi, '$1***')
    .replace(/(https?:\/\/[^\s?]+)\?\S+/g, '$1?***')
    .trim()
}

export function createDownloadRunner(): DownloadRunner {
  return (cmd, args, opts) => new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: opts.env ? { ...process.env, ...opts.env } : process.env,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const abort = (): void => {
      if (!settled)
        child.kill('SIGTERM')
    }
    const timeout = setTimeout(abort, opts.timeout ?? DEFAULT_DOWNLOAD_TIMEOUT_MS)
    opts.signal?.addEventListener('abort', abort, { once: true })
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => stdout += chunk)
    child.stderr.on('data', chunk => stderr += chunk)
    child.on('error', (error) => {
      settled = true
      clearTimeout(timeout)
      opts.signal?.removeEventListener('abort', abort)
      resolve({ stdout, stderr: String(error), exitCode: -1 })
    })
    child.on('close', (code, signal) => {
      settled = true
      clearTimeout(timeout)
      opts.signal?.removeEventListener('abort', abort)
      resolve({ stdout, stderr: signal ? `${stderr}\nterminated by ${signal}` : stderr, exitCode: code ?? -1 })
    })
  })
}
