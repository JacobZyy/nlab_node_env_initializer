import type { RunOptions, RunResult } from '../types'
import { spawnSync } from 'node:child_process'
import process from 'node:process'
import { consola } from 'consola'
import pc from 'picocolors'
import { DEFAULT_TIMEOUT } from '../constants'

/** Error thrown when a command exits non-zero (and allowFail is not set) */
export class RunError extends Error {
  readonly cmd: string
  readonly args: string[]
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number

  constructor(cmd: string, args: string[], stdout: string, stderr: string, exitCode: number) {
    super(`Command failed: ${cmd} ${args.join(' ')} (exit ${exitCode})`)
    this.name = 'RunError'
    this.cmd = cmd
    this.args = args
    this.stdout = stdout
    this.stderr = stderr
    this.exitCode = exitCode
  }
}

/**
 * Synchronously run a command, returning captured stdout/stderr/exitCode.
 * Throws RunError on non-zero exit unless `opts.allowFail` is set.
 * When `opts.stream` is set, subprocess output goes directly to terminal (inherit stdio).
 */
export function run(cmd: string, args: string[], opts: RunOptions = {}): RunResult {
  const timeout = opts.timeout ?? DEFAULT_TIMEOUT

  if (opts.verbose)
    consola.info(pc.dim(`$ ${cmd} ${args.join(' ')}`))

  const result = spawnSync(cmd, args, {
    cwd: opts.cwd,
    env: opts.env ? { ...process.env, ...opts.env } : process.env,
    timeout,
    encoding: 'utf-8',
    stdio: opts.stream ? 'inherit' : ['pipe', 'pipe', 'pipe'],
  })

  if (result.error) {
    if (opts.allowFail)
      return { stdout: '', stderr: String(result.error), exitCode: -1 }
    throw new RunError(cmd, args, '', String(result.error), -1)
  }

  const stdout = result.stdout ?? ''
  const stderr = result.stderr ?? ''
  const exitCode = result.status ?? -1

  if (exitCode !== 0 && !opts.allowFail)
    throw new RunError(cmd, args, stdout, stderr, exitCode)

  return { stdout, stderr, exitCode }
}
