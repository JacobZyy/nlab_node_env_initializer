import type { RunOptions, RunResult } from '../types'
import { spawn, spawnSync } from 'node:child_process'
import process from 'node:process'
import { consola } from 'consola'
import { DEFAULT_TIMEOUT } from '../constants'
import { terminalTheme } from './terminal-theme'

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

function childEnvironment(env: RunOptions['env']): NodeJS.ProcessEnv {
  const childEnv = { ...process.env }
  Object.entries(env ?? {}).forEach(([key, value]) => {
    if (value === undefined)
      delete childEnv[key]
    else
      childEnv[key] = value
  })
  return childEnv
}

/**
 * Synchronously run a command, returning captured stdout/stderr/exitCode.
 * Throws RunError on non-zero exit unless `opts.allowFail` is set.
 * When `opts.stream` is set, subprocess output goes directly to terminal (inherit stdio).
 */
export function run(cmd: string, args: string[], opts: RunOptions = {}): RunResult {
  const timeout = opts.timeout ?? DEFAULT_TIMEOUT

  if (opts.verbose)
    consola.info(terminalTheme.command(`$ ${cmd} ${args.join(' ')}`))

  const result = spawnSync(cmd, args, {
    cwd: opts.cwd,
    env: childEnvironment(opts.env),
    timeout,
    encoding: 'utf-8',
    stdio: opts.stream ? 'inherit' : ['pipe', 'pipe', 'pipe']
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

/**
 * Asynchronously run a command so terminal renderers can keep updating while it executes.
 * Captured mode is intended for quiet child processes wrapped by parent progress UI.
 */
export function runAsync(cmd: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  const timeout = opts.timeout ?? DEFAULT_TIMEOUT
  if (opts.verbose)
    consola.info(terminalTheme.command(`$ ${cmd} ${args.join(' ')}`))

  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: childEnvironment(opts.env),
      stdio: opts.stream ? 'inherit' : ['ignore', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    let timedOut = false

    if (!opts.stream) {
      child.stdout?.setEncoding('utf8')
      child.stderr?.setEncoding('utf8')
      child.stdout?.on('data', chunk => stdout += String(chunk))
      child.stderr?.on('data', chunk => stderr += String(chunk))
    }

    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
    }, timeout)

    const finish = (result: RunResult): void => {
      if (settled)
        return
      settled = true
      clearTimeout(timer)
      if (result.exitCode !== 0 && !opts.allowFail)
        reject(new RunError(cmd, args, result.stdout, result.stderr, result.exitCode))
      else
        resolve(result)
    }

    child.once('error', (error) => {
      finish({ stdout, stderr: String(error), exitCode: -1 })
    })
    child.once('close', (code, signal) => {
      const termination = timedOut
        ? `Command timed out after ${String(timeout)}ms`
        : signal
          ? `Command terminated by ${signal}`
          : ''
      finish({
        stdout,
        stderr: [stderr, termination].filter(Boolean).join('\n'),
        exitCode: timedOut ? -1 : code ?? -1
      })
    })
  })
}
