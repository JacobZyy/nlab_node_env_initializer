import type { RunOptions, RunResult } from '../types'
import type { NodeInstall } from './migration/inventory'

import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import process from 'node:process'

import { discoverLegacyNodeInstalls, inspectLegacyGlobals } from './migration/inventory'
import { run } from './run'
import { detachLegacyManagerConfig, removeMarkerBlock } from './shell'

export type LocalResetRunner = (cmd: string, args: string[], options: RunOptions) => RunResult

interface RecordedPackage {
  name: string
  version: string
  source: string
  bins: string[]
  native: boolean
}

interface RecordedNodeInstall extends NodeInstall {
  packages: RecordedPackage[]
}

interface RecordedBunPackage {
  name: string
  requested: string
  version: string
  bins: string[]
}

interface RecordedVitePlusPackage {
  name: string
  version: string
  node: string
  bins: string[]
}

export interface LocalTestSnapshot {
  schemaVersion: 1
  createdAt: string
  home: string
  brewManagers: string[]
  nodeInstalls: RecordedNodeInstall[]
  bun: {
    path: string
    version?: string
    packages: RecordedBunPackage[]
  }
  vitePlus: {
    path: string
    version?: string
    packages: RecordedVitePlusPackage[]
  }
  copiedFiles: Array<{ source: string, snapshotName: string }>
}

export interface LocalTestSnapshotResult {
  directory: string
  snapshot: LocalTestSnapshot
}

export interface LocalResetResult {
  snapshotDirectory: string
  deleted: string[]
  archived: string[]
  changedShellFiles: string[]
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function readJson(path: string): Record<string, unknown> {
  if (!existsSync(path))
    return {}
  try {
    return record(JSON.parse(readFileSync(path, 'utf8')) as unknown) ?? {}
  }
  catch (error) {
    throw new Error(`cannot snapshot invalid JSON: ${path}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function packageBins(metadata: Record<string, unknown>): string[] {
  if (typeof metadata.bin === 'string')
    return typeof metadata.name === 'string' ? [metadata.name.replace(/^@[^/]+\//, '')] : []
  return record(metadata.bin) ? Object.keys(metadata.bin as Record<string, unknown>) : []
}

function bunGlobals(home: string): RecordedBunPackage[] {
  const globalRoot = join(home, '.bun', 'install', 'global')
  const manifest = readJson(join(globalRoot, 'package.json'))
  const requested = new Map<string, string>()
  ;['dependencies', 'devDependencies', 'optionalDependencies'].forEach((section) => {
    const dependencies = record(manifest[section]) ?? {}
    Object.entries(dependencies).forEach(([name, value]) => {
      if (typeof value === 'string')
        requested.set(name, value)
    })
  })
  return [...requested.entries()].map(([name, spec]) => {
    const metadata = readJson(join(globalRoot, 'node_modules', name, 'package.json'))
    return {
      name,
      requested: spec,
      version: typeof metadata.version === 'string' ? metadata.version : spec,
      bins: packageBins(metadata)
    }
  }).sort((left, right) => left.name.localeCompare(right.name))
}

function vitePlusMetadataFiles(home: string): string[] {
  const root = join(home, '.vite-plus', 'packages')
  if (!existsSync(root))
    return []
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name)
    if (entry.isFile() && entry.name.endsWith('.json'))
      return [path]
    if (!entry.isDirectory() || !entry.name.startsWith('@'))
      return []
    return readdirSync(path, { withFileTypes: true })
      .filter(child => child.isFile() && child.name.endsWith('.json'))
      .map(child => join(path, child.name))
  })
}

function vitePlusGlobals(home: string): RecordedVitePlusPackage[] {
  return vitePlusMetadataFiles(home).flatMap((path) => {
    const metadata = readJson(path)
    const platform = record(metadata.platform)
    if (typeof metadata.name !== 'string' || typeof metadata.version !== 'string' || typeof platform?.node !== 'string')
      return []
    return [{
      name: metadata.name,
      version: metadata.version,
      node: platform.node,
      bins: Array.isArray(metadata.bins) ? metadata.bins.filter((bin): bin is string => typeof bin === 'string') : []
    }]
  }).sort((left, right) => left.name.localeCompare(right.name))
}

function commandVersion(runner: LocalResetRunner, cmd: string): string | undefined {
  const result = runner(cmd, ['--version'], { allowFail: true, timeout: 10_000 })
  return result.exitCode === 0 ? result.stdout.trim().split('\n')[0] || undefined : undefined
}

function installedBrewManagers(runner: LocalResetRunner): string[] {
  return ['fnm', 'nvm'].filter((manager) => {
    const result = runner('brew', ['list', '--versions', manager], { allowFail: true, timeout: 10_000 })
    return result.exitCode === 0 && Boolean(result.stdout.trim())
  })
}

function timestampName(now: Date): string {
  return `${now.toISOString().replace(/[:.]/g, '-')}-${String(process.pid)}`
}

function copySnapshotFiles(home: string, directory: string): LocalTestSnapshot['copiedFiles'] {
  const candidates = [
    { source: join(home, '.bun', 'install', 'global', 'package.json'), snapshotName: 'bun-global-package.json' },
    { source: join(home, '.bun', 'install', 'global', 'bun.lock'), snapshotName: 'bun-global.lock' },
    { source: join(home, '.nrmrc'), snapshotName: 'nrmrc' },
    { source: join(home, '.zshrc'), snapshotName: 'zshrc' },
    { source: join(home, '.bashrc'), snapshotName: 'bashrc' },
    { source: join(home, '.config', 'fish', 'config.fish'), snapshotName: 'fish-config.fish' },
    { source: join(home, '.proto', '.prototools'), snapshotName: 'legacy-prototools' },
    { source: join(home, '.vite-plus', 'config.json'), snapshotName: 'vite-plus-config.json' }
  ]
  return candidates.flatMap((entry) => {
    if (!existsSync(entry.source) || !lstatSync(entry.source).isFile())
      return []
    const destination = join(directory, entry.snapshotName)
    copyFileSync(entry.source, destination)
    chmodSync(destination, 0o600)
    return [entry]
  })
}

function recordedNodeInstalls(home: string, runner: LocalResetRunner): RecordedNodeInstall[] {
  return discoverLegacyNodeInstalls(home).map((install) => {
    let packages: RecordedPackage[]
    try {
      packages = inspectLegacyGlobals(install, runner).map(pkg => ({
        name: pkg.name,
        version: pkg.version,
        source: pkg.source,
        bins: pkg.bins,
        native: pkg.native
      })).sort((left, right) => left.name.localeCompare(right.name))
    }
    catch (error) {
      throw new Error(`refusing reset because Node ${install.version} globals could not be recorded: ${error instanceof Error ? error.message : String(error)}`)
    }
    return { ...install, packages }
  })
}

function shellQuote(value: string): string {
  return `'${value.replaceAll('\'', `'"'"'`)}'`
}

function restorablePackage(pkg: RecordedPackage): boolean {
  return pkg.source === 'registry' && pkg.version !== 'invalid' && !['npm', 'corepack', 'pnpm'].includes(pkg.name)
}

function renderRestoreScript(snapshot: LocalTestSnapshot): string {
  const lines = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    '# Generated inventory restore helper. Review before running.',
    `BUN_BIN="\${BUN_BIN:-$HOME/.bun/bin/bun}"`,
    `VP_BIN="\${VP_BIN:-$HOME/.vite-plus/bin/vp}"`
  ]
  if (snapshot.brewManagers.includes('fnm'))
    lines.push('', 'command -v fnm >/dev/null 2>&1 || brew install fnm')
  if (snapshot.brewManagers.includes('nvm'))
    lines.push('', 'brew list nvm >/dev/null 2>&1 || brew install nvm', 'export NVM_DIR="$HOME/.nvm"', '[ -s "$(brew --prefix nvm)/nvm.sh" ] && source "$(brew --prefix nvm)/nvm.sh"')

  snapshot.nodeInstalls.forEach((install) => {
    const packages = install.packages.filter(restorablePackage).map(pkg => `${pkg.name}@${pkg.version}`)
    lines.push('', `# ${install.manager} Node ${install.version}`)
    if (install.manager === 'proto') {
      lines.push('# legacy proto runtime was preserved; packages are inventory-only')
      packages.forEach(spec => lines.push(`# manual migration candidate: ${spec}`))
    }
    else if (install.manager === 'fnm') {
      lines.push(`fnm install ${shellQuote(install.version)}`)
      if (packages.length > 0)
        lines.push(`fnm exec --using ${shellQuote(install.version)} npm install --global -- ${packages.map(shellQuote).join(' ')}`)
    }
    else {
      lines.push(`nvm install ${shellQuote(install.version)}`)
      if (packages.length > 0)
        lines.push(`nvm exec ${shellQuote(install.version)} npm install --global -- ${packages.map(shellQuote).join(' ')}`)
    }
    install.packages.filter(pkg => !restorablePackage(pkg) && !['npm', 'corepack', 'pnpm'].includes(pkg.name)).forEach((pkg) => {
      lines.push(`# manual restore required: ${pkg.name}@${pkg.version} source=${pkg.source}`)
    })
  })

  if (snapshot.bun.packages.length > 0) {
    lines.push('', '# Bun globals')
    lines.push(`"$BUN_BIN" add --global --exact -- ${snapshot.bun.packages.map(pkg => shellQuote(`${pkg.name}@${pkg.version}`)).join(' ')}`)
  }
  if (snapshot.vitePlus.packages.length > 0) {
    lines.push('', '# Vite+ globals (reinstall Vite+ first)')
    snapshot.vitePlus.packages.forEach((pkg) => {
      lines.push(`"$VP_BIN" install -g ${shellQuote(`${pkg.name}@${pkg.version}`)} --node ${shellQuote(pkg.node)}`)
    })
  }
  lines.push('')
  return lines.join('\n')
}

function renderInventory(snapshot: LocalTestSnapshot): string {
  const lines = [`createdAt: ${snapshot.createdAt}`, `home: ${snapshot.home}`, '']
  snapshot.nodeInstalls.forEach((install) => {
    lines.push(`[${install.manager} Node ${install.version}]`)
    lines.push(...(install.packages.length > 0 ? install.packages.map(pkg => `${pkg.name}@${pkg.version}`) : ['(none)']))
    lines.push('')
  })
  lines.push('[Bun globals]')
  lines.push(...(snapshot.bun.packages.length > 0 ? snapshot.bun.packages.map(pkg => `${pkg.name}@${pkg.version}`) : ['(none)']))
  lines.push('')
  lines.push('[Vite+ globals]')
  lines.push(...(snapshot.vitePlus.packages.length > 0 ? snapshot.vitePlus.packages.map(pkg => `${pkg.name}@${pkg.version} node=${pkg.node}`) : ['(none)']))
  lines.push('')
  return lines.join('\n')
}

// Filesystem probing and snapshot serialization intentionally converge at this safety gate.
// eslint-disable-next-line nlab/nested_complexity
export function snapshotLocalTestEnvironment(options: {
  home?: string
  now?: Date
  runner?: LocalResetRunner
  snapshotRoot?: string
} = {}): LocalTestSnapshotResult {
  const home = resolve(options.home ?? homedir())
  if (home === resolve('/'))
    throw new Error('refusing to snapshot with HOME=/')
  const runner = options.runner ?? run
  const now = options.now ?? new Date()
  const directory = join(options.snapshotRoot ?? join(home, '.local', 'state', 'nlab-node-env-init-test-snapshots'), timestampName(now))
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  chmodSync(directory, 0o700)
  const bunPath = join(home, '.bun', 'bin', 'bun')
  const vitePlusPath = join(home, '.vite-plus', 'bin', 'vp')
  const snapshot: LocalTestSnapshot = {
    schemaVersion: 1,
    createdAt: now.toISOString(),
    home,
    brewManagers: installedBrewManagers(runner),
    nodeInstalls: recordedNodeInstalls(home, runner),
    bun: {
      path: bunPath,
      version: existsSync(bunPath) ? commandVersion(runner, bunPath) : undefined,
      packages: bunGlobals(home)
    },
    vitePlus: {
      path: vitePlusPath,
      version: existsSync(vitePlusPath) ? commandVersion(runner, vitePlusPath) : undefined,
      packages: vitePlusGlobals(home)
    },
    copiedFiles: copySnapshotFiles(home, directory)
  }
  const globalsJsonPath = join(directory, 'globals.json')
  const globalsTextPath = join(directory, 'globals.txt')
  writeFileSync(globalsJsonPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8')
  writeFileSync(globalsTextPath, renderInventory(snapshot), 'utf8')
  chmodSync(globalsJsonPath, 0o600)
  chmodSync(globalsTextPath, 0o600)
  const restorePath = join(directory, 'restore-globals.sh')
  writeFileSync(restorePath, renderRestoreScript(snapshot), 'utf8')
  chmodSync(restorePath, 0o700)
  return { directory, snapshot }
}

function assertHomeChild(path: string, home: string): string {
  const base = resolve(home)
  const absolute = resolve(path)
  const child = relative(base, absolute)
  if (!child || child.startsWith('..') || isAbsolute(child))
    throw new Error(`refusing to remove path outside HOME: ${path}`)
  return absolute
}

function removeHomePath(path: string, home: string, deleted: string[]): void {
  const absolute = assertHomeChild(path, home)
  if (!existsSync(absolute))
    return
  const stat = lstatSync(absolute)
  rmSync(absolute, { recursive: stat.isDirectory() && !stat.isSymbolicLink(), force: true })
  deleted.push(absolute)
}

function archiveNlabState(home: string, snapshotDirectory: string, archived: string[]): void {
  const state = assertHomeChild(join(home, '.local', 'state', 'nlab-node-env-init'), home)
  if (!existsSync(state))
    return
  const destination = join(snapshotDirectory, 'previous-nlab-state')
  renameSync(state, destination)
  archived.push(destination)
}

function cleanShellFiles(home: string): string[] {
  const files = [
    join(home, '.zshrc'),
    join(home, '.bashrc'),
    join(home, '.config', 'fish', 'config.fish')
  ]
  return files.filter((file) => {
    let changed = detachLegacyManagerConfig(file)
    ;['proto', 'vite-plus', 'nlab-global'].forEach((tool) => {
      changed = removeMarkerBlock(file, tool) || changed
    })
    return changed
  })
}

function uninstallBrewManagers(snapshot: LocalTestSnapshot, runner: LocalResetRunner): void {
  snapshot.brewManagers.forEach((manager) => {
    const result = runner('brew', ['uninstall', manager], { allowFail: true, stream: true, timeout: 120_000 })
    if (result.exitCode !== 0)
      throw new Error(`brew uninstall ${manager} failed; no HOME data was removed`)
  })
}

export function resetLocalTestEnvironment(input: LocalTestSnapshotResult, runner: LocalResetRunner = run): LocalResetResult {
  const home = resolve(input.snapshot.home)
  if (home === resolve('/'))
    throw new Error('refusing to reset with HOME=/')
  if (!existsSync(join(input.directory, 'globals.json')))
    throw new Error('refusing reset without a completed globals snapshot')

  uninstallBrewManagers(input.snapshot, runner)

  const deleted: string[] = []
  const archived: string[] = []
  archiveNlabState(home, input.directory, archived)
  ;[
    join(home, '.nvm'),
    join(home, '.fnm'),
    join(home, '.local', 'share', 'fnm'),
    join(home, '.local', 'state', 'fnm_multishells'),
    join(home, '.vite-plus'),
    join(home, '.cache', 'nlab-node-env-init'),
    join(home, '.local', 'share', 'nlab-node-env-init'),
    join(home, '.nrmrc')
  ].forEach(path => removeHomePath(path, home, deleted))

  const protectedBunBins = new Set(['bun', 'bunx'])
  input.snapshot.bun.packages.flatMap(pkg => pkg.bins).forEach((bin) => {
    if (basename(bin) === bin && !protectedBunBins.has(bin))
      removeHomePath(join(home, '.bun', 'bin', bin), home, deleted)
  })
  removeHomePath(join(home, '.bun', 'install', 'global'), home, deleted)

  return {
    snapshotDirectory: input.directory,
    deleted,
    archived,
    changedShellFiles: cleanShellFiles(home)
  }
}
