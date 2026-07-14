import type { AssetCacheEntry, RunOptions } from '../../types'
import type { ManagerCommandRunner } from './adapter'

import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  PACKAGE_REGISTRY_URL,
  PROTO_NODE_DIST_URL,
  PROTO_PNPM_REGISTRY_URL,
  PROTO_VERSION
} from '../../constants'
import { run } from '../run'
import { atomicWriteFile } from '../transaction/files'

interface ProtoConfigOptions {
  autoInstall: boolean
}

const MANAGED_CONFIG: Record<string, Record<string, string>> = {
  'settings': { telemetry: 'false' },
  'tools.node': {
    'dist-url': JSON.stringify(PROTO_NODE_DIST_URL),
    'shared-globals-dir': 'true'
  },
  'tools.npm': { 'shared-globals-dir': 'true' },
  'tools.pnpm': {
    'registry-url': JSON.stringify(PROTO_PNPM_REGISTRY_URL),
    'shared-globals-dir': 'true'
  }
}

function sectionBounds(lines: string[], section: string): { start: number, end: number } | undefined {
  const header = `[${section}]`
  const start = lines.findIndex(line => line.trim() === header)
  if (start < 0)
    return undefined
  const next = lines.findIndex((line, index) => index > start && /^\s*\[[^\]]+\]\s*$/.test(line))
  return { start, end: next < 0 ? lines.length : next }
}

function upsertSection(lines: string[], section: string, values: Record<string, string>): void {
  let bounds = section ? sectionBounds(lines, section) : { start: -1, end: lines.findIndex(line => /^\s*\[[^\]]+\]\s*$/.test(line)) }
  if (bounds?.end === -1)
    bounds.end = lines.length
  if (!bounds) {
    if (lines.at(-1)?.trim())
      lines.push('')
    lines.push(`[${section}]`)
    bounds = { start: lines.length - 1, end: lines.length }
  }
  Object.entries(values).forEach(([key, value]) => {
    const expression = new RegExp(`^\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*=`)
    const index = lines.findIndex((line, lineIndex) => lineIndex > bounds.start && lineIndex < bounds.end && expression.test(line))
    const next = `${key} = ${value}`
    if (index >= 0) {
      lines[index] = next
    }
    else {
      lines.splice(bounds.end, 0, next)
      bounds.end++
    }
  })
}

export function mergeProtoConfig(content: string, options: ProtoConfigOptions): string {
  const lines = content ? content.replace(/\n$/, '').split('\n') : []
  const config = { ...MANAGED_CONFIG, settings: { ...MANAGED_CONFIG.settings, 'auto-install': String(options.autoInstall) } }
  Object.entries(config).forEach(([section, values]) => upsertSection(lines, section, values))
  return `${lines.join('\n').replace(/^\n+/, '')}\n`
}

function options(env: Record<string, string | undefined>): RunOptions {
  return { allowFail: true, env, stream: true, timeout: 300_000 }
}

function mustSucceed(exitCode: number, operation: string): void {
  if (exitCode !== 0)
    throw new Error(`${operation} failed`)
}

export function installProtoBinary(
  asset: AssetCacheEntry,
  protoHome: string,
  env: Record<string, string | undefined>,
  runner: ManagerCommandRunner = run
): string {
  const binDir = join(protoHome, 'bin')
  mkdirSync(binDir, { recursive: true, mode: 0o700 })
  mustSucceed(runner('tar', ['-xJf', asset.path, '-C', binDir], options(env)).exitCode, 'unpack proto')
  const protoPath = join(binDir, 'proto')
  mustSucceed(runner(protoPath, ['--version'], options({ ...env, PROTO_HOME: protoHome })).exitCode, 'verify proto')
  return protoPath
}

export function writeProtoConfig(protoHome: string, autoInstall: boolean): string {
  mkdirSync(protoHome, { recursive: true, mode: 0o700 })
  const path = join(protoHome, '.prototools')
  const current = existsSync(path) ? readFileSync(path, 'utf8') : ''
  atomicWriteFile(path, mergeProtoConfig(current, { autoInstall }))
  return path
}

export function installProtoToolchains(input: {
  protoPath: string
  protoHome: string
  nodes: readonly string[]
  pnpmVersions: readonly string[]
  defaultNode: string
  preserveDefault: boolean
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
}): void {
  const runner = input.runner ?? run
  const env = { ...input.env, PROTO_HOME: input.protoHome, PROTO_NODE_VERSION: input.defaultNode, npm_config_registry: PACKAGE_REGISTRY_URL }
  input.nodes.forEach((version) => {
    mustSucceed(runner(input.protoPath, ['install', 'node', version], options(env)).exitCode, `install proto node ${version}`)
  })
  if (!input.preserveDefault)
    mustSucceed(runner(input.protoPath, ['pin', '--to', 'global', 'node', input.defaultNode], options(env)).exitCode, 'pin proto default')
  input.pnpmVersions.forEach((version) => {
    mustSucceed(runner(input.protoPath, ['install', 'pnpm', version], options(env)).exitCode, `install proto pnpm ${version}`)
  })
  mustSucceed(runner(input.protoPath, ['status'], options(env)).exitCode, `verify proto ${PROTO_VERSION}`)
}
