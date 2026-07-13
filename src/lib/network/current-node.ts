import type { RunOptions, RunResult } from '../../types'

import { run } from '../run'

export type CurrentNodeRunner = (cmd: string, args: string[], opts: RunOptions) => RunResult

interface NodeRelease {
  version: string
  lts: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function decodeRelease(value: unknown): NodeRelease | undefined {
  if (!isRecord(value) || typeof value.version !== 'string')
    return undefined
  if (!/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(value.version))
    return undefined
  return { version: value.version, lts: value.lts }
}

function versionParts(version: string): number[] {
  return version.slice(1).split('.').map(Number)
}

function compareVersions(left: string, right: string): number {
  const a = versionParts(left)
  const b = versionParts(right)
  return a.reduce((result, value, index) => result || value - (b[index] ?? 0), 0)
}

export function resolveCurrentNode(index: unknown): string {
  if (!Array.isArray(index))
    throw new Error('Node index must be an array')
  const current = index
    .map(decodeRelease)
    .filter((release): release is NodeRelease => release !== undefined && release.lts === false)
    .sort((left, right) => compareVersions(right.version, left.version))[0]
  if (!current)
    throw new Error('Node index contains no Current release')
  return current.version.slice(1)
}

export function fetchCurrentNode(env: Record<string, string | undefined>, runner: CurrentNodeRunner = run): string {
  const response = runner('curl', ['--fail', '--silent', '--show-error', '--location', '--max-time', '20', 'https://nodejs.org/download/release/index.json'], {
    allowFail: true,
    env,
    timeout: 25_000
  })
  if (response.exitCode !== 0)
    throw new Error('failed to resolve Node Current release')
  try {
    return resolveCurrentNode(JSON.parse(response.stdout) as unknown)
  }
  catch (error) {
    throw new Error('invalid Node Current release index', { cause: error })
  }
}
