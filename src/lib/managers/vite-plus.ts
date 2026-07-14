import type { AssetCacheEntry, RunOptions, ToolchainPair } from '../../types'
import type { ManagerCommandRunner } from './adapter'

import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import process from 'node:process'

import {
  PACKAGE_REGISTRY_URL,
  VITE_PLUS_BOOTSTRAP_PNPM_VERSION,
  VITE_PLUS_NODE_DIST_MIRROR,
  VITE_PLUS_VERSION
} from '../../constants'
import { run } from '../run'
import { atomicWriteFile } from '../transaction/files'

export interface VitePlusPlatform {
  os: NodeJS.Platform
  arch: NodeJS.Architecture
}

export interface VitePlusFixture {
  path: string
  node: string
  pnpm?: string
  pnpmDeclaration?: 'packageManager' | 'devEngines'
}

function commandOptions(
  vitePlusHome: string,
  env: Record<string, string | undefined>,
  overrides: Partial<RunOptions> = {}
): RunOptions {
  const path = [join(vitePlusHome, 'bin'), env.PATH ?? process.env.PATH].filter(Boolean).join(':')
  return {
    allowFail: true,
    env: {
      ...env,
      CI: 'true',
      NPM_CONFIG_REGISTRY: PACKAGE_REGISTRY_URL,
      npm_config_registry: PACKAGE_REGISTRY_URL,
      PATH: path,
      VP_HOME: vitePlusHome,
      VP_NODE_DIST_MIRROR: VITE_PLUS_NODE_DIST_MIRROR
    },
    stream: true,
    timeout: 300_000,
    ...overrides
  }
}

function mustSucceed(exitCode: number, operation: string): void {
  if (exitCode !== 0)
    throw new Error(`${operation} failed`)
}

function firstLine(value: string): string {
  return value.trim().split('\n')[0] ?? ''
}

function normalizedVersion(value: string): string {
  return firstLine(value).replace(/^v/, '')
}

function installExecutable(source: string, destination: string): void {
  mkdirSync(dirname(destination), { recursive: true, mode: 0o700 })
  const temporary = `${destination}.tmp-${String(process.pid)}-${String(Date.now())}`
  try {
    copyFileSync(source, temporary)
    chmodSync(temporary, (statSync(source).mode & 0o777) | 0o111)
    renameSync(temporary, destination)
  }
  finally {
    rmSync(temporary, { force: true })
  }
}

export function vitePlusPlatformSuffix(platform: VitePlusPlatform): string {
  const key = `${platform.os}-${platform.arch}`
  const suffixes: Record<string, string> = {
    'darwin-arm64': 'darwin-arm64',
    'darwin-x64': 'darwin-x64',
    'linux-arm64': 'linux-arm64-gnu',
    'linux-x64': 'linux-x64-gnu'
  }
  const suffix = suffixes[key]
  if (!suffix)
    throw new Error(`unsupported Vite+ platform: ${key}`)
  return suffix
}

export function vitePlusCliAssetId(platform: VitePlusPlatform): string {
  return `vite-plus-cli-${vitePlusPlatformSuffix(platform)}-${VITE_PLUS_VERSION}`
}

export function extractVitePlusExecutable(
  asset: AssetCacheEntry,
  destination: string,
  env: Record<string, string | undefined>,
  runner: ManagerCommandRunner = run
): void {
  const unpackDir = mkdtempSync(join(tmpdir(), 'nlab-vite-plus-'))
  try {
    mustSucceed(
      runner('tar', ['-xzf', asset.path, '--strip-components=1', '-C', unpackDir], commandOptions(join(unpackDir, 'home'), env)).exitCode,
      'unpack Vite+ CLI'
    )
    const source = join(unpackDir, 'vp')
    if (!existsSync(source) || !statSync(source).isFile())
      throw new Error('unpacked Vite+ package is missing vp')
    installExecutable(source, destination)
  }
  finally {
    rmSync(unpackDir, { recursive: true, force: true })
  }
}

export function vitePlusWrapperManifest(): string {
  return `${JSON.stringify({
    name: 'vp-global',
    version: VITE_PLUS_VERSION,
    private: true,
    packageManager: `pnpm@${VITE_PLUS_BOOTSTRAP_PNPM_VERSION}`,
    dependencies: { 'vite-plus': VITE_PLUS_VERSION }
  }, null, 2)}\n`
}

function replaceRelativeSymlink(target: string, path: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const temporary = `${path}.new-${String(process.pid)}`
  rmSync(temporary, { force: true })
  symlinkSync(target, temporary)
  renameSync(temporary, path)
}

export function installVitePlus(input: {
  asset: AssetCacheEntry
  vitePlusHome: string
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
}): string {
  const runner = input.runner ?? run
  const versionDir = join(input.vitePlusHome, VITE_PLUS_VERSION)
  const binary = join(versionDir, 'bin', 'vp')
  const packageJson = join(versionDir, 'package.json')
  const dependency = join(versionDir, 'node_modules', 'vite-plus', 'package.json')
  mkdirSync(versionDir, { recursive: true, mode: 0o700 })

  if (!existsSync(binary) || !existsSync(packageJson) || !existsSync(dependency)) {
    extractVitePlusExecutable(input.asset, binary, input.env, runner)
    atomicWriteFile(packageJson, vitePlusWrapperManifest())
    const installed = runner(binary, ['install'], commandOptions(input.vitePlusHome, input.env, { cwd: versionDir }))
    mustSucceed(installed.exitCode, `install Vite+ ${VITE_PLUS_VERSION} dependencies`)
    if (!existsSync(dependency))
      throw new Error('Vite+ dependency install produced no vite-plus package')
  }

  replaceRelativeSymlink(VITE_PLUS_VERSION, join(input.vitePlusHome, 'current'))
  replaceRelativeSymlink('../current/bin/vp', join(input.vitePlusHome, 'bin', 'vp'))
  mustSucceed(runner(binary, ['env', 'setup', '--env-only'], commandOptions(input.vitePlusHome, input.env)).exitCode, 'create Vite+ env files')
  mustSucceed(runner(binary, ['env', 'setup', '--refresh'], commandOptions(input.vitePlusHome, input.env)).exitCode, 'create Vite+ shims')
  mustSucceed(runner(binary, ['env', 'on'], commandOptions(input.vitePlusHome, input.env)).exitCode, 'enable Vite+ managed mode')
  mustSucceed(runner(binary, ['--version'], commandOptions(input.vitePlusHome, input.env, { stream: false })).exitCode, 'verify Vite+ CLI')
  return join(input.vitePlusHome, 'bin', 'vp')
}

export function writeVitePlusFixture(
  root: string,
  name: string,
  node: string,
  pnpm?: string,
  pnpmDeclaration: 'packageManager' | 'devEngines' = 'packageManager'
): VitePlusFixture {
  const path = join(root, name)
  mkdirSync(path, { recursive: true, mode: 0o700 })
  atomicWriteFile(join(path, '.node-version'), `${node}\n`)
  atomicWriteFile(join(path, 'package.json'), `${JSON.stringify({
    name: `nlab-${name}`,
    private: true,
    ...(pnpm && pnpmDeclaration === 'packageManager' ? { packageManager: `pnpm@${pnpm}` } : {}),
    ...(pnpm && pnpmDeclaration === 'devEngines' ? { devEngines: { packageManager: { name: 'pnpm', version: pnpm } } } : {})
  }, null, 2)}\n`)
  return { path, node, pnpm, ...(pnpm ? { pnpmDeclaration } : {}) }
}

function runShim(
  vitePlusHome: string,
  fixture: VitePlusFixture,
  command: 'node' | 'pnpm',
  env: Record<string, string | undefined>,
  runner: ManagerCommandRunner
): string {
  const executed = runner(join(vitePlusHome, 'bin', command), ['--version'], commandOptions(vitePlusHome, env, { cwd: fixture.path, stream: false }))
  mustSucceed(executed.exitCode, `resolve ${command} in ${basename(fixture.path)}`)
  return normalizedVersion(executed.stdout)
}

function bootstrapNode14X64(input: {
  asset: AssetCacheEntry
  vitePlusHome: string
  fixture: VitePlusFixture
  workspace: string
  env: Record<string, string | undefined>
  runner: ManagerCommandRunner
}): void {
  const bootstrapNode = join(input.workspace, 'x64-bootstrap', 'node')
  extractVitePlusExecutable(input.asset, bootstrapNode, input.env, input.runner)
  const bootstrapped = input.runner('arch', ['-x86_64', bootstrapNode, '--version'], commandOptions(input.vitePlusHome, input.env, {
    cwd: input.fixture.path,
    env: {
      ...commandOptions(input.vitePlusHome, input.env).env,
      PATH: [join(input.workspace, 'x64-bootstrap'), '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':')
    },
    stream: false
  }))
  mustSucceed(bootstrapped.exitCode, 'bootstrap Node 14 x64 with Vite+')
  if (normalizedVersion(bootstrapped.stdout) !== input.fixture.node)
    throw new Error(`Vite+ x64 bootstrap resolved Node ${normalizedVersion(bootstrapped.stdout)} instead of ${input.fixture.node}`)
}

export function prepareVitePlusToolchains(input: {
  vitePlusPath: string
  vitePlusHome: string
  fixtureRoot: string
  matrix: readonly ToolchainPair[]
  currentNode: string
  defaultNode: string
  preserveDefault: boolean
  platform: VitePlusPlatform
  x64Asset?: AssetCacheEntry
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
}): { fixtures: VitePlusFixture[], latestFixture: VitePlusFixture, latestPnpm: string } {
  const runner = input.runner ?? run
  rmSync(input.fixtureRoot, { recursive: true, force: true })
  mkdirSync(input.fixtureRoot, { recursive: true, mode: 0o700 })
  const fixtures = input.matrix.map((pair, index) => writeVitePlusFixture(
    input.fixtureRoot,
    `node-${pair.node}-pnpm-${pair.pnpm}`,
    pair.node,
    pair.pnpm,
    index === 2 ? 'devEngines' : 'packageManager'
  ))
  const node14 = fixtures.find(fixture => fixture.node.startsWith('14.'))
  if (input.platform.os === 'darwin' && input.platform.arch === 'arm64') {
    if (!node14 || !input.x64Asset)
      throw new Error('macOS arm64 Vite+ initialization requires the x64 CLI asset and Node 14 fixture')
    bootstrapNode14X64({ asset: input.x64Asset, vitePlusHome: input.vitePlusHome, fixture: node14, workspace: input.fixtureRoot, env: input.env, runner })
  }

  if (!input.preserveDefault) {
    mustSucceed(
      runner(input.vitePlusPath, ['env', 'default', input.defaultNode], commandOptions(input.vitePlusHome, input.env)).exitCode,
      `set Vite+ default Node ${input.defaultNode}`
    )
  }
  mustSucceed(
    runner(input.vitePlusPath, ['install', '-g', 'pnpm@latest', '--node', input.currentNode], commandOptions(input.vitePlusHome, input.env)).exitCode,
    'install Vite+ default pnpm@latest'
  )

  fixtures.forEach((fixture) => {
    const node = runShim(input.vitePlusHome, fixture, 'node', input.env, runner)
    const pnpm = runShim(input.vitePlusHome, fixture, 'pnpm', input.env, runner)
    if (node !== fixture.node || pnpm !== fixture.pnpm)
      throw new Error(`Vite+ fixture mismatch: expected Node ${fixture.node}/pnpm ${fixture.pnpm}, got ${node}/${pnpm}`)
  })

  const latestFixture = writeVitePlusFixture(input.fixtureRoot, `node-${input.currentNode}-pnpm-latest`, input.currentNode)
  const latestNode = runShim(input.vitePlusHome, latestFixture, 'node', input.env, runner)
  const latestPnpm = runShim(input.vitePlusHome, latestFixture, 'pnpm', input.env, runner)
  if (latestNode !== input.currentNode || !/^\d+\.\d+\.\d+$/.test(latestPnpm))
    throw new Error(`Vite+ latest fixture mismatch: Node ${latestNode}/pnpm ${latestPnpm}`)
  return { fixtures, latestFixture, latestPnpm }
}

export function verifyVitePlusToolchains(input: {
  vitePlusHome: string
  fixtures: readonly VitePlusFixture[]
  latestFixture: VitePlusFixture
  latestPnpm: string
  platform: VitePlusPlatform
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
}): void {
  const runner = input.runner ?? run
  const ordered = [...input.fixtures, input.fixtures[0], input.latestFixture].filter((fixture): fixture is VitePlusFixture => Boolean(fixture))
  ordered.forEach((fixture) => {
    const node = runShim(input.vitePlusHome, fixture, 'node', input.env, runner)
    const pnpm = runShim(input.vitePlusHome, fixture, 'pnpm', input.env, runner)
    const expectedPnpm = fixture.pnpm ?? input.latestPnpm
    if (node !== fixture.node || pnpm !== expectedPnpm)
      throw new Error(`Vite+ round-trip mismatch: expected Node ${fixture.node}/pnpm ${expectedPnpm}, got ${node}/${pnpm}`)
  })

  if (input.platform.os === 'darwin' && input.platform.arch === 'arm64') {
    const architectures = input.fixtures.map((fixture) => {
      const runtime = join(input.vitePlusHome, 'js_runtime', 'node', fixture.node, 'bin', 'node')
      const result = runner(runtime, ['-p', 'process.arch'], commandOptions(input.vitePlusHome, input.env, { stream: false }))
      mustSucceed(result.exitCode, `inspect Vite+ Node ${fixture.node} architecture`)
      return { node: fixture.node, arch: firstLine(result.stdout) }
    })
    architectures.forEach(({ node, arch }) => {
      const expected = node.startsWith('14.') ? 'x64' : 'arm64'
      if (arch !== expected)
        throw new Error(`Vite+ Node ${node} architecture is ${arch}, expected ${expected}`)
    })
  }
}

export function installVitePlusGlobals(input: {
  vitePlusPath: string
  vitePlusHome: string
  specs: readonly string[]
  currentNode: string
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
}): void {
  if (input.specs.length === 0)
    return
  const runner = input.runner ?? run
  mustSucceed(
    runner(input.vitePlusPath, ['install', '-g', ...input.specs, '--node', input.currentNode], commandOptions(input.vitePlusHome, input.env)).exitCode,
    'Vite+ global package migration'
  )
}
