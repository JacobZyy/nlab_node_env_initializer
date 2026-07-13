import type {
  EnvironmentSnapshot,
  ManagerSnapshot,
  NetworkSessionSnapshot,
  PathEntry,
  ProjectDeclarations,
  ShellSnapshot,
  ToolSnapshot
} from '../types'

import type { ManagerAdapter } from './managers/adapter'
import { createHash } from 'node:crypto'
import { accessSync, constants, existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

import process from 'node:process'
import { PROTO_VERSION } from '../constants'
import { inspectBaselineNodes } from './managers/adapter'
import { run } from './run'

function readOptionalText(path: string): string | undefined {
  if (!existsSync(path))
    return undefined
  const value = readFileSync(path, 'utf8').trim()
  return value || undefined
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function readRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

export function decodeProjectDeclarations(packageJson: unknown): Omit<ProjectDeclarations, 'nvmrc' | 'nodeVersion'> {
  const root = readRecord(packageJson)
  if (!root)
    return {}

  const engines = readRecord(root.engines)
  const devEngines = readRecord(root.devEngines)
  const runtime = readRecord(devEngines?.runtime)
  const packageManager = readRecord(devEngines?.packageManager)
  return {
    packageManager: readString(root.packageManager),
    enginesNode: readString(engines?.node),
    devEnginesRuntime: runtime?.name === 'node' ? readString(runtime.version) : undefined,
    devEnginesPackageManager: packageManager?.name === 'pnpm' ? readString(packageManager.version) : undefined
  }
}

export function readProjectDeclarations(cwd: string): ProjectDeclarations {
  let packageJson: unknown
  const packageJsonPath = join(cwd, 'package.json')
  try {
    packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as unknown
  }
  catch {
    packageJson = undefined
  }
  return {
    nvmrc: readOptionalText(join(cwd, '.nvmrc')),
    nodeVersion: readOptionalText(join(cwd, '.node-version')),
    ...decodeProjectDeclarations(packageJson)
  }
}

function isWritable(path: string): boolean {
  try {
    accessSync(path, constants.W_OK)
    return true
  }
  catch {
    return false
  }
}

export function buildPathEntries(pathValue: string | undefined): PathEntry[] {
  return (pathValue ?? '').split(':').filter(Boolean).map(path => ({ path, writable: isWritable(path) }))
}

function normalizeShell(shellPath: string | undefined): ShellSnapshot['shell'] {
  const shell = basename(shellPath ?? '')
  if (shell === 'zsh' || shell === 'bash' || shell === 'fish')
    return shell
  return 'unknown'
}

function shellRcFiles(shell: ShellSnapshot['shell'], home: string): string[] {
  if (shell === 'zsh')
    return [join(home, '.zshrc')]
  if (shell === 'bash')
    return [join(home, '.bashrc')]
  if (shell === 'fish')
    return [join(home, '.config', 'fish', 'config.fish')]
  return []
}

function readShellSnapshot(env: NodeJS.ProcessEnv, home: string): ShellSnapshot {
  const shell = normalizeShell(env.SHELL)
  const rcFiles = shellRcFiles(shell, home)
  const managedHook = rcFiles.some(path => readOptionalText(path)?.includes('# >>> nlab-node-env-init') ?? false)
  return { shell, rcFiles, managedHook }
}

function detectExecutable(name: string): ToolSnapshot {
  const whichResult = run('which', [name], { allowFail: true, timeout: 5_000 })
  if (whichResult.exitCode !== 0)
    return { name, exists: false }

  const path = whichResult.stdout.trim().split('\n')[0]
  const versionResult = run(name, ['--version'], { allowFail: true, timeout: 5_000 })
  return {
    name,
    exists: true,
    path: path || undefined,
    version: versionResult.exitCode === 0 ? versionResult.stdout.trim().split('\n')[0] : undefined,
    source: path ? 'PATH' : undefined
  }
}

function managerFromTool(name: ManagerSnapshot['name'], tool: ToolSnapshot): ManagerSnapshot {
  let defaultVersion: string | undefined
  if (name === 'fnm' && tool.path) {
    const listed = run(tool.path, ['list'], { allowFail: true, timeout: 5_000 })
    defaultVersion = parseFnmDefault(listed.stdout)
  }
  return { name, exists: tool.exists, path: tool.path, version: tool.version, defaultVersion }
}

function detectNvm(env: NodeJS.ProcessEnv, home: string): ManagerSnapshot {
  const nvmDir = env.NVM_DIR || join(home, '.nvm')
  const exists = existsSync(join(nvmDir, 'nvm.sh'))
  const defaultVersion = exists
    ? parseExactVersion(run('bash', ['-lc', 'source "$NVM_DIR/nvm.sh" --no-use; nvm version default'], { allowFail: true, env: { NVM_DIR: nvmDir }, timeout: 5_000 }).stdout)
    : undefined
  return { name: 'nvm', exists, path: exists ? nvmDir : undefined, defaultVersion }
}

function environmentConfig(env: NodeJS.ProcessEnv): EnvironmentSnapshot['environment'] {
  const npmPrefix = run('npm', ['config', 'get', 'prefix'], { allowFail: true, timeout: 5_000 })
  return {
    nvmDir: readString(env.NVM_DIR),
    fnmDir: readString(env.FNM_DIR),
    protoHome: readString(env.PROTO_HOME),
    pnpmHome: readString(env.PNPM_HOME),
    npmGlobalPrefix: npmPrefix.exitCode === 0 ? readString(npmPrefix.stdout) : undefined,
    nodeMirror: readString(env.NVM_NODEJS_ORG_MIRROR ?? env.FNM_NODE_DIST_MIRROR),
    packageRegistry: readString(env.npm_config_registry ?? env.NPM_CONFIG_REGISTRY),
    caFile: readString(env.NODE_EXTRA_CA_CERTS ?? env.npm_config_cafile ?? env.NPM_CONFIG_CAFILE)
  }
}

function parseExactVersion(value: string): string | undefined {
  return /(?:^|\s)v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))(?=["'\s]|$)/.exec(value)?.[1]
}

export function parseFnmDefault(output: string): string | undefined {
  return output.split('\n').flatMap(line => /\bdefault\b/.test(line) ? [parseExactVersion(line)] : []).find((value): value is string => Boolean(value))
}

export function parseProtoDefault(content: string): string | undefined {
  const lines = content.split('\n')
  const versionsIndex = lines.findIndex(line => line.trim() === '[versions]')
  if (versionsIndex < 0)
    return undefined
  const line = lines.slice(versionsIndex + 1).find(value => /^\s*node\s*=/.test(value))
  return line ? parseExactVersion(line.replace(/^\s*node\s*=\s*["']?/, '')) : undefined
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value))
    return value.map(canonicalize)
  const record = readRecord(value)
  if (!record)
    return value
  return Object.fromEntries(Object.keys(record).sort().map(key => [key, canonicalize(record[key])]))
}

export function snapshotHash(snapshot: EnvironmentSnapshot): string {
  return createHash('sha256').update(JSON.stringify(canonicalize(snapshot))).digest('hex')
}

// Composition root; individual detectors own their validation branches.
// eslint-disable-next-line nlab/nested_complexity
export function createEnvironmentSnapshot(
  network: NetworkSessionSnapshot,
  options: { cwd?: string, env?: NodeJS.ProcessEnv, home?: string } = {}
): EnvironmentSnapshot {
  const cwd = options.cwd ?? process.cwd()
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const tools = ['node', 'npm', 'pnpm', 'corepack', 'bun', 'nrm', 'fnm', 'proto'].map(detectExecutable)
  const byName = new Map(tools.map(tool => [tool.name, tool]))
  const fnm = byName.get('fnm') ?? { name: 'fnm', exists: false }
  const proto = byName.get('proto') ?? { name: 'proto', exists: false }
  const protoManager = managerFromTool('proto', proto)
  const protoConfig = readOptionalText(join(home, '.proto', '.prototools'))
  protoManager.defaultVersion = protoConfig ? parseProtoDefault(protoConfig) : undefined

  return {
    platform: { os: process.platform, arch: process.arch },
    shells: [readShellSnapshot(env, home)],
    pathEntries: buildPathEntries(env.PATH),
    managers: [detectNvm(env, home), managerFromTool('fnm', fnm), protoManager],
    baselineNodes: [],
    tools,
    projectDeclarations: readProjectDeclarations(cwd),
    network,
    environment: environmentConfig(env)
  }
}

export function isCompatibleProto(manager: ManagerSnapshot): boolean {
  return manager.exists && manager.version === `proto ${PROTO_VERSION}`
}

export function withBaselineNodeInventory(
  snapshot: EnvironmentSnapshot,
  adapters: readonly ManagerAdapter[]
): EnvironmentSnapshot {
  return {
    ...snapshot,
    baselineNodes: adapters.flatMap(adapter => inspectBaselineNodes(adapter))
  }
}
