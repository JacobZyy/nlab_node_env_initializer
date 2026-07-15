import type { GlobalPackageRecord, RunOptions, RunResult } from '../../types'

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

import { run } from '../run'

export type InventoryRunner = (cmd: string, args: string[], opts: RunOptions) => RunResult

export interface NodeInstall {
  manager: 'nvm' | 'fnm'
  version: string
  root: string
}

function exactVersion(name: string): string | undefined {
  const version = name.replace(/^v/, '')
  return /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(version) ? version : undefined
}

function directories(path: string): string[] {
  if (!existsSync(path))
    return []
  return readdirSync(path, { withFileTypes: true }).filter(entry => entry.isDirectory() && !entry.isSymbolicLink()).map(entry => entry.name)
}

export function discoverLegacyNodeInstalls(home: string): NodeInstall[] {
  const nvmRoot = join(home, '.nvm', 'versions', 'node')
  const fnmRoots = [
    join(home, '.fnm', 'node-versions'),
    join(home, '.local', 'share', 'fnm', 'node-versions')
  ]
  return [
    ...directories(nvmRoot).flatMap((name) => {
      const version = exactVersion(name)
      return version ? [{ manager: 'nvm' as const, version, root: join(nvmRoot, name) }] : []
    }),
    ...fnmRoots.flatMap(fnmRoot => directories(fnmRoot).flatMap((name) => {
      const version = exactVersion(name)
      return version ? [{ manager: 'fnm' as const, version, root: join(fnmRoot, name, 'installation') }] : []
    }))
  ]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sourceKind(pkg: Record<string, unknown>): GlobalPackageRecord['source'] {
  const resolved = typeof pkg.resolved === 'string' ? pkg.resolved : ''
  if (pkg.link === true || resolved.startsWith('link:'))
    return 'link'
  if (resolved.startsWith('file:'))
    return 'file'
  if (resolved.startsWith('workspace:'))
    return 'workspace'
  if (/^(?:git\+|git:|github:)/.test(resolved))
    return 'git'
  return resolved.startsWith('http') || !resolved ? 'registry' : 'unknown'
}

function readPackageMetadata(path: string): Record<string, unknown> {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as unknown
    return isRecord(value) ? value : {}
  }
  catch {
    return {}
  }
}

function packageMetadata(root: string, name: string): Record<string, unknown> {
  return readPackageMetadata(join(root, 'lib', 'node_modules', name, 'package.json'))
}

function activePackageMetadata(globalRoot: string, name: string): Record<string, unknown> {
  return readPackageMetadata(join(globalRoot, name, 'package.json'))
}

function packageBins(metadata: Record<string, unknown>): string[] {
  if (typeof metadata.bin === 'string')
    return typeof metadata.name === 'string' ? [metadata.name.replace(/^@[^/]+\//, '')] : []
  return isRecord(metadata.bin) ? Object.keys(metadata.bin) : []
}

function compareVersion(left: string, right: string): number {
  const a = left.split('.').map(Number)
  const b = right.split('.').map(Number)
  return a.reduce((result, value, index) => result || value - (b[index] ?? 0), 0)
}

function satisfiesComparator(version: string, comparator: string): boolean {
  const match = /^(>=|<=|[><^~])?\s*(\d+)(?:\.(\d+|[x*]))?(?:\.(\d+|[x*]))?$/i.exec(comparator.trim())
  if (!match?.[2])
    return false
  const operator = match[1] ?? ''
  const parts = [match[2], match[3] ?? '0', match[4] ?? '0']
  const target = parts.map(part => /^[x*]$/i.test(part) ? 0 : Number(part)).join('.')
  const comparison = compareVersion(version, target)
  if (operator === '>=')
    return comparison >= 0
  if (operator === '<=')
    return comparison <= 0
  if (operator === '>')
    return comparison > 0
  if (operator === '<')
    return comparison < 0
  if (operator === '^')
    return comparison >= 0 && Number(version.split('.')[0]) === Number(parts[0])
  if (operator === '~')
    return comparison >= 0 && version.split('.').slice(0, 2).join('.') === target.split('.').slice(0, 2).join('.')
  return parts.some(part => /^[x*]$/i.test(part))
    ? version.split('.').every((part, index) => /^[x*]$/i.test(parts[index] ?? '*') || part === parts[index])
    : comparison === 0
}

export function satisfiesNodeEngine(version: string, range: string): boolean {
  if (!/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(version))
    return false
  return range.split('||').some(branch => branch.trim().split(/\s+/).filter(Boolean).every(comparator => satisfiesComparator(version, comparator)))
}

// npm's nested JSON is decoded defensively at this composition boundary.
// eslint-disable-next-line nlab/nested_complexity
export function inspectLegacyGlobals(install: NodeInstall, runner: InventoryRunner = run, targetNode?: string): GlobalPackageRecord[] {
  const nodePath = join(install.root, 'bin', 'node')
  const npmCliPath = join(install.root, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')
  const result = runner(nodePath, [npmCliPath, 'ls', '-g', '--depth=0', '--json', '--long'], { allowFail: true, timeout: 30_000 })
  if (result.exitCode !== 0 && !result.stdout.trim())
    throw new Error(`global package inventory failed for Node ${install.version}`)
  let value: unknown
  try {
    value = JSON.parse(result.stdout) as unknown
  }
  catch {
    throw new Error(`invalid npm global inventory for Node ${install.version}`)
  }
  const dependencies = isRecord(value) && isRecord(value.dependencies) ? value.dependencies : {}
  // eslint-disable-next-line nlab/nested_complexity
  return Object.entries(dependencies).map(([name, raw]) => {
    const pkg = isRecord(raw) ? raw : {}
    const metadata = packageMetadata(install.root, name)
    const engines = isRecord(metadata.engines) ? metadata.engines : undefined
    const nodeEngine = typeof engines?.node === 'string' ? engines.node : undefined
    return {
      name,
      version: typeof pkg.version === 'string' ? pkg.version : 'invalid',
      source: sourceKind(pkg),
      manager: install.manager,
      nodeVersion: install.version,
      bins: packageBins(metadata),
      native: existsSync(join(install.root, 'lib', 'node_modules', name, 'build', 'Release')) || Boolean(metadata.gypfile),
      engineCompatible: !nodeEngine || Boolean(targetNode && satisfiesNodeEngine(targetNode, nodeEngine))
    }
  })
}

// Active npm is the only npm inventory source used by aggressive migration.
export function inventoryActiveNpmGlobals(input: {
  npmPath: string
  nodeVersion: string
  runner?: InventoryRunner
}): GlobalPackageRecord[] {
  const runner = input.runner ?? run
  const rootResult = runner(input.npmPath, ['root', '-g'], { allowFail: true, timeout: 15_000 })
  const globalRoot = rootResult.stdout.trim().split('\n')[0] ?? ''
  if (rootResult.exitCode !== 0 || !isAbsolute(globalRoot) || !existsSync(globalRoot))
    throw new Error('active npm global root is unavailable')

  const listed = runner(input.npmPath, ['ls', '-g', '--depth=0', '--json', '--long'], { allowFail: true, timeout: 30_000 })
  if (listed.exitCode !== 0 && !listed.stdout.trim())
    throw new Error('active npm global package inventory failed')
  let value: unknown
  try {
    value = JSON.parse(listed.stdout) as unknown
  }
  catch {
    throw new Error('invalid active npm global inventory')
  }
  const dependencies = isRecord(value) && isRecord(value.dependencies) ? value.dependencies : {}
  return Object.entries(dependencies).map(([name, raw]) => {
    const pkg = isRecord(raw) ? raw : {}
    const metadata = activePackageMetadata(globalRoot, name)
    const engines = isRecord(metadata.engines) ? metadata.engines : undefined
    const nodeEngine = typeof engines?.node === 'string' ? engines.node : undefined
    return {
      name,
      version: typeof pkg.version === 'string' ? pkg.version : 'invalid',
      source: sourceKind(pkg),
      manager: 'npm' as const,
      nodeVersion: input.nodeVersion,
      bins: packageBins(metadata),
      native: existsSync(join(globalRoot, name, 'build', 'Release')) || Boolean(metadata.gypfile),
      engineCompatible: !nodeEngine || satisfiesNodeEngine(input.nodeVersion, nodeEngine)
    }
  })
}

function bunGlobalRoot(output: string, home: string): string {
  const header = output.split('\n').map(line => line.trim()).find(line => line.includes(' node_modules'))
  const marker = header?.lastIndexOf(' node_modules') ?? -1
  return marker > 0 ? header!.slice(0, marker).trim() : join(home, '.bun', 'install', 'global')
}

// Bun's human tree output and package metadata meet at this decoder boundary.
// eslint-disable-next-line nlab/nested_complexity
export function inventoryBunGlobals(input: {
  home: string
  bunPath: string
  pathValue?: string
  targetNode?: string
  runner?: InventoryRunner
}): GlobalPackageRecord[] {
  const runner = input.runner ?? run
  const bin = runner(input.bunPath, ['pm', 'bin', '-g'], { allowFail: true, timeout: 15_000 })
  if (bin.exitCode !== 0 || !bin.stdout.trim().split('\n')[0])
    return []
  const binRoot = bin.stdout.trim().split('\n')[0]!
  if (!(input.pathValue ?? '').split(':').includes(binRoot))
    return []
  const listed = runner(input.bunPath, ['pm', 'ls', '-g'], { allowFail: true, timeout: 30_000 })
  if (listed.exitCode !== 0)
    return []
  const globalRoot = bunGlobalRoot(listed.stdout, input.home)
  // eslint-disable-next-line nlab/nested_complexity
  return listed.stdout.split('\n').flatMap((line) => {
    const match = /[├└]──\s+((?:@[^/\s]+\/)?[^@\s]+)@(\S+)\s*$/.exec(line)
    if (!match?.[1] || !match[2])
      return []
    const metadata = readPackageMetadata(join(globalRoot, 'node_modules', match[1], 'package.json'))
    const engines = isRecord(metadata.engines) ? metadata.engines : undefined
    const nodeEngine = typeof engines?.node === 'string' ? engines.node : undefined
    return [{
      name: match[1],
      version: match[2],
      source: 'registry' as const,
      manager: 'bun' as const,
      bins: packageBins(metadata),
      native: existsSync(join(globalRoot, 'node_modules', match[1], 'build', 'Release')) || Boolean(metadata.gypfile),
      engineCompatible: !nodeEngine || !input.targetNode || satisfiesNodeEngine(input.targetNode, nodeEngine)
    }]
  })
}
