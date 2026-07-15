import type { RunOptions, RunResult, ToolchainPair } from '../../types'
import type { ManagerCommandRunner } from './adapter'

import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync
} from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import process from 'node:process'
import { stripVTControlCharacters } from 'node:util'

import {
  PACKAGE_REGISTRY_ENV,
  PACKAGE_REGISTRY_URL,
  VITE_PLUS_INSTALLER_URL,
  VITE_PLUS_NODE_DIST_MIRROR
} from '../../constants'
import { sanitizeDownloadError } from '../network/download-runner'
import { run, runAsync } from '../run'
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

export interface VitePlusInspection {
  path: string
  version: string
}

export interface VitePlusBootstrapVersions {
  node: string
  pnpm: string
  nrm: string
}

export type VitePlusProgressReporter = (message: string) => void

function commandEnvironment(vitePlusHome: string, env: Record<string, string | undefined>): Record<string, string | undefined> {
  return {
    ...env,
    CI: 'true',
    ...PACKAGE_REGISTRY_ENV,
    PATH: [join(vitePlusHome, 'bin'), env.PATH ?? process.env.PATH].filter(Boolean).join(':'),
    VP_HOME: vitePlusHome,
    VP_NODE_DIST_MIRROR: VITE_PLUS_NODE_DIST_MIRROR
  }
}

function commandOptions(
  vitePlusHome: string,
  env: Record<string, string | undefined>,
  overrides: Partial<RunOptions> = {}
): RunOptions {
  return {
    allowFail: true,
    env: commandEnvironment(vitePlusHome, env),
    stream: true,
    timeout: 300_000,
    ...overrides
  }
}

function mustSucceed(exitCode: number, operation: string): void {
  if (exitCode !== 0)
    throw new Error(`${operation} failed`)
}

function installerFailure(result: RunResult): string {
  const lines = stripVTControlCharacters(sanitizeDownloadError(`${result.stdout}\n${result.stderr}`))
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
  const decisive = lines.toReversed().find(line => /^(?:error:|ERR_\w+)/i.test(line)) ?? lines.at(-1)
  return `install Vite+ with upstream defaults failed${decisive ? `: ${decisive}` : ''}`
}

function firstLine(value: string): string {
  return value.trim().split('\n')[0] ?? ''
}

function exactVersion(value: string, operation: string): string {
  const version = /(?:^|\D)v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Z.-]+)?)(?=$|\D)/i.exec(firstLine(value))?.[1]
  if (!version)
    throw new Error(`${operation} returned no exact version`)
  return version
}

function commandVersion(
  command: string,
  vitePlusHome: string,
  cwd: string,
  env: Record<string, string | undefined>,
  runner: ManagerCommandRunner,
  operation: string
): string {
  const result = runner(command, ['--version'], commandOptions(vitePlusHome, env, { cwd, stream: false }))
  mustSucceed(result.exitCode, operation)
  return exactVersion(result.stdout || result.stderr, operation)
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

export function inspectVitePlus(input: {
  path: string | undefined
  vitePlusHome: string
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
}): VitePlusInspection | undefined {
  if (!input.path || !isAbsolute(input.path) || !existsSync(input.path))
    return undefined
  const runner = input.runner ?? run
  const version = runner(input.path, ['--version'], commandOptions(input.vitePlusHome, input.env, { stream: false, timeout: 15_000 }))
  const help = runner(input.path, ['--help'], commandOptions(input.vitePlusHome, input.env, { stream: false, timeout: 15_000 }))
  if (version.exitCode !== 0 || help.exitCode !== 0)
    return undefined
  try {
    return { path: input.path, version: exactVersion(version.stdout || version.stderr, 'inspect Vite+ CLI') }
  }
  catch {
    return undefined
  }
}

export async function installVitePlusDefault(input: {
  vitePlusHome: string
  installerRoot: string
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
  onProgress?: VitePlusProgressReporter
}): Promise<VitePlusInspection> {
  const runner = input.runner ?? run
  rmSync(input.installerRoot, { recursive: true, force: true })
  const neutralHome = join(input.installerRoot, 'home')
  mkdirSync(neutralHome, { recursive: true, mode: 0o700 })
  const installer = join(input.installerRoot, 'install-vite-plus.sh')
  const downloadArgs = [
    '--fail',
    '--silent',
    '--show-error',
    '--location',
    '--retry',
    '3',
    '--output',
    installer,
    VITE_PLUS_INSTALLER_URL
  ]
  input.onProgress?.('下载 Vite+ installer')
  const downloadOptions: RunOptions = { allowFail: true, env: input.env, timeout: 60_000 }
  const downloaded = input.runner
    ? runner('curl', downloadArgs, downloadOptions)
    : await runAsync('curl', downloadArgs, downloadOptions)
  mustSucceed(downloaded.exitCode, 'download Vite+ installer')

  const installerEnv = commandEnvironment(input.vitePlusHome, input.env)
  installerEnv.HOME = neutralHome
  // Keep installer and all later Vite+ package downloads on taobao.
  installerEnv.VP_NODE_MANAGER = 'yes'
  installerEnv.VP_VERSION = undefined
  installerEnv.VP_LOCAL_TGZ = undefined
  installerEnv.VP_PR_VERSION = undefined
  const installerOptions: RunOptions = {
    allowFail: true,
    cwd: input.installerRoot,
    env: installerEnv,
    stream: false,
    timeout: 300_000
  }
  input.onProgress?.('运行 Vite+ upstream installer（首次安装可能耗时）')
  // Keep this subprocess asynchronous: parent spinner must continue rendering
  // while the upstream installer performs silent downloads and dependency setup.
  const installed = input.runner
    ? runner('bash', [installer], installerOptions)
    : await runAsync('bash', [installer], installerOptions)
  if (installed.exitCode !== 0)
    throw new Error(installerFailure(installed))

  input.onProgress?.('验证 Vite+ CLI')
  const path = join(input.vitePlusHome, 'bin', 'vp')
  const inspection = inspectVitePlus({ path, vitePlusHome: input.vitePlusHome, env: input.env, runner })
  if (!inspection)
    throw new Error('upstream Vite+ installer produced no usable CLI')
  return inspection
}

export function bootstrapVitePlusDefaults(input: {
  vitePlusPath: string
  vitePlusHome: string
  fixtureRoot: string
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
  onProgress?: VitePlusProgressReporter
}): VitePlusBootstrapVersions {
  const runner = input.runner ?? run
  rmSync(input.fixtureRoot, { recursive: true, force: true })
  mkdirSync(input.fixtureRoot, { recursive: true, mode: 0o700 })
  input.onProgress?.('设置 Vite+ default Node（vp env setup --env-only）')
  mustSucceed(
    runner(input.vitePlusPath, ['env', 'setup', '--env-only'], commandOptions(input.vitePlusHome, input.env, { cwd: input.fixtureRoot })).exitCode,
    'setup Vite+ default environment'
  )
  input.onProgress?.('验证 Vite+ default Node')
  const node = commandVersion(join(input.vitePlusHome, 'bin', 'node'), input.vitePlusHome, input.fixtureRoot, input.env, runner, 'verify Vite+ default Node')
  input.onProgress?.('安装 Vite+ default pnpm 与 nrm（vp install -g pnpm nrm）')
  mustSucceed(
    runner(input.vitePlusPath, ['install', '-g', 'pnpm', 'nrm'], commandOptions(input.vitePlusHome, input.env, { cwd: input.fixtureRoot })).exitCode,
    'install Vite+ default pnpm and nrm'
  )
  input.onProgress?.('验证 Vite+ default pnpm 与 nrm')
  const pnpm = commandVersion(join(input.vitePlusHome, 'bin', 'pnpm'), input.vitePlusHome, input.fixtureRoot, input.env, runner, 'verify Vite+ default pnpm')
  const nrm = commandVersion(join(input.vitePlusHome, 'bin', 'nrm'), input.vitePlusHome, input.fixtureRoot, input.env, runner, 'verify Vite+ nrm')
  return { node, pnpm, nrm }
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
  return commandVersion(join(vitePlusHome, 'bin', command), vitePlusHome, fixture.path, env, runner, `resolve ${command} in ${basename(fixture.path)}`)
}

function downloadX64Bootstrap(input: {
  vitePlusVersion: string
  vitePlusHome: string
  workspace: string
  env: Record<string, string | undefined>
  runner: ManagerCommandRunner
}): string {
  const packageName = 'vite-plus-cli-darwin-x64'
  const archive = join(input.workspace, `${packageName}.tgz`)
  const unpacked = join(input.workspace, 'vite-plus-x64')
  const url = `${PACKAGE_REGISTRY_URL}@voidzero-dev/${packageName}/-/${packageName}-${input.vitePlusVersion}.tgz`
  rmSync(unpacked, { recursive: true, force: true })
  mkdirSync(unpacked, { recursive: true, mode: 0o700 })
  mustSucceed(
    input.runner('curl', ['--fail', '--silent', '--show-error', '--location', '--retry', '3', '--output', archive, url], commandOptions(input.vitePlusHome, input.env, { cwd: input.workspace, stream: false })).exitCode,
    'download matching x64 Vite+ CLI'
  )
  mustSucceed(
    input.runner('tar', ['-xzf', archive, '--strip-components=1', '-C', unpacked], commandOptions(input.vitePlusHome, input.env, { cwd: input.workspace, stream: false })).exitCode,
    'unpack matching x64 Vite+ CLI'
  )
  const path = join(unpacked, 'vp')
  if (!existsSync(path))
    throw new Error('matching x64 Vite+ package is missing vp')
  const inspected = input.runner('arch', ['-x86_64', path, '--version'], commandOptions(input.vitePlusHome, input.env, { cwd: input.workspace, stream: false }))
  mustSucceed(inspected.exitCode, 'verify matching x64 Vite+ CLI')
  if (exactVersion(inspected.stdout || inspected.stderr, 'verify matching x64 Vite+ CLI') !== input.vitePlusVersion)
    throw new Error('matching x64 Vite+ CLI version differs from installed Vite+')
  return path
}

function bootstrapNode14X64(input: {
  vitePlusVersion: string
  vitePlusHome: string
  fixture: VitePlusFixture
  workspace: string
  env: Record<string, string | undefined>
  runner: ManagerCommandRunner
}): void {
  const runtimeRoot = join(input.vitePlusHome, 'js_runtime', 'node', input.fixture.node)
  const runtime = join(runtimeRoot, 'bin', 'node')
  if (existsSync(runtime)) {
    const architecture = input.runner(runtime, ['-p', 'process.arch'], commandOptions(input.vitePlusHome, input.env, { stream: false }))
    if (architecture.exitCode === 0 && firstLine(architecture.stdout) === 'x64')
      return
    rmSync(runtimeRoot, { recursive: true, force: true })
  }
  const x64VitePlus = downloadX64Bootstrap(input)
  const bootstrapNode = join(input.workspace, 'x64-bootstrap', 'node')
  installExecutable(x64VitePlus, bootstrapNode)
  const bootstrapped = input.runner('arch', ['-x86_64', bootstrapNode, '--version'], commandOptions(input.vitePlusHome, input.env, {
    cwd: input.fixture.path,
    env: {
      ...commandEnvironment(input.vitePlusHome, input.env),
      PATH: [join(input.workspace, 'x64-bootstrap'), '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':')
    },
    stream: false
  }))
  mustSucceed(bootstrapped.exitCode, 'bootstrap Node 14 x64 with Vite+')
  if (exactVersion(bootstrapped.stdout, 'bootstrap Node 14 x64 with Vite+') !== input.fixture.node)
    throw new Error(`Vite+ x64 bootstrap did not resolve Node ${input.fixture.node}`)
}

export function prepareVitePlusToolchains(input: {
  vitePlusHome: string
  fixtureRoot: string
  matrix: readonly ToolchainPair[]
  vitePlusVersion: string
  platform: VitePlusPlatform
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
}): VitePlusFixture[] {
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
  if (`${input.platform.os}/${input.platform.arch}` === 'darwin/arm64') {
    const node14 = fixtures.find(fixture => fixture.node.startsWith('14.'))
    if (!node14)
      throw new Error('macOS arm64 Vite+ initialization requires a Node 14 fixture')
    bootstrapNode14X64({
      vitePlusVersion: input.vitePlusVersion,
      vitePlusHome: input.vitePlusHome,
      fixture: node14,
      workspace: input.fixtureRoot,
      env: input.env,
      runner
    })
  }
  fixtures.forEach((fixture) => {
    const node = runShim(input.vitePlusHome, fixture, 'node', input.env, runner)
    const pnpm = runShim(input.vitePlusHome, fixture, 'pnpm', input.env, runner)
    if (node !== fixture.node || pnpm !== fixture.pnpm)
      throw new Error(`Vite+ fixture mismatch: expected Node ${fixture.node}/pnpm ${fixture.pnpm}, got ${node}/${pnpm}`)
  })
  return fixtures
}

export function verifyVitePlusToolchains(input: {
  vitePlusHome: string
  fixtures: readonly VitePlusFixture[]
  platform: VitePlusPlatform
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
}): void {
  const runner = input.runner ?? run
  const ordered = [...input.fixtures, input.fixtures[0]].filter((fixture): fixture is VitePlusFixture => Boolean(fixture))
  ordered.forEach((fixture) => {
    const node = runShim(input.vitePlusHome, fixture, 'node', input.env, runner)
    const pnpm = runShim(input.vitePlusHome, fixture, 'pnpm', input.env, runner)
    if (node !== fixture.node || pnpm !== fixture.pnpm)
      throw new Error(`Vite+ round-trip mismatch: expected Node ${fixture.node}/pnpm ${fixture.pnpm}, got ${node}/${pnpm}`)
  })
  if (input.platform.os === 'darwin' && input.platform.arch === 'arm64') {
    input.fixtures.forEach((fixture) => {
      const runtime = join(input.vitePlusHome, 'js_runtime', 'node', fixture.node, 'bin', 'node')
      const result = runner(runtime, ['-p', 'process.arch'], commandOptions(input.vitePlusHome, input.env, { stream: false }))
      mustSucceed(result.exitCode, `inspect Vite+ Node ${fixture.node} architecture`)
      const expected = fixture.node.startsWith('14.') ? 'x64' : 'arm64'
      if (firstLine(result.stdout) !== expected)
        throw new Error(`Vite+ Node ${fixture.node} architecture is ${firstLine(result.stdout)}, expected ${expected}`)
    })
  }
}

export function installVitePlusGlobals(input: {
  vitePlusPath: string
  vitePlusHome: string
  specs: readonly string[]
  cwd: string
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
}): void {
  if (input.specs.length === 0)
    return
  const runner = input.runner ?? run
  mustSucceed(
    runner(input.vitePlusPath, ['install', '-g', ...input.specs], commandOptions(input.vitePlusHome, input.env, { cwd: input.cwd })).exitCode,
    'Vite+ global package migration'
  )
  mustSucceed(
    runner(input.vitePlusPath, ['list', '-g'], commandOptions(input.vitePlusHome, input.env, { cwd: input.cwd, stream: false, timeout: 30_000 })).exitCode,
    'list Vite+ global packages'
  )
}

export function verifyVitePlusGlobalBins(input: {
  vitePlusHome: string
  bins: readonly string[]
  cwd: string
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
}): void {
  const runner = input.runner ?? run
  ;[...new Set(input.bins)].forEach((bin) => {
    const path = join(input.vitePlusHome, 'bin', bin)
    if (!existsSync(path))
      throw new Error(`Vite+ global bin missing after migration: ${bin}`)
    const version = runner(path, ['--version'], commandOptions(input.vitePlusHome, input.env, { cwd: input.cwd, stream: false, timeout: 15_000 }))
    if (version.exitCode === 0)
      return
    const help = runner(path, ['--help'], commandOptions(input.vitePlusHome, input.env, { cwd: input.cwd, stream: false, timeout: 15_000 }))
    if (help.exitCode !== 0)
      throw new Error(`Vite+ global bin failed startup verification: ${bin}`)
  })
}
