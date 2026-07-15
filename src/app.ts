import type { Option } from '@clack/prompts'
import type { RootCliOptions } from './lib/cli-options'
import type { ManagerAdapter } from './lib/managers/adapter'
import type { AggressiveObservedVersions, AggressiveRuntimeState, EnvironmentSnapshot, ExecutionContext, ExecutionPlan, ProxyEnvKey, RunJournal, SetupMode, UserChoices } from './types'

import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import process from 'node:process'

import * as p from '@clack/prompts'
import { consola } from 'consola'

import { STARTUP_NETWORK_TARGETS, STATE_SCHEMA_VERSION } from './constants'
import { CliUsageError, parseMode, validateNonInteractiveChoices } from './lib/cli-options'
import { createFnmAdapter, createNvmAdapter } from './lib/managers/adapter'
import { inventoryActiveNpmGlobals, inventoryBunGlobals } from './lib/migration/inventory'
import { scanLegacyReferences } from './lib/migration/references'
import { buildAssetRequirements } from './lib/network/assets'
import { probeNetworkTargets } from './lib/network/probe'
import { parseProxyAssignments } from './lib/network/proxy'
import { buildNetworkProbeReport, formatNetworkProbeReport } from './lib/network/report'
import {
  formatAggressivePreview,
  formatConservativePreview,
  formatEnvironmentSnapshot,
  formatExecutionSummary,
  formatRollback,
  formatStepCompleted,
  formatStepFailed,
  formatStepProgress,
  formatStepStarted
} from './lib/output'
import { buildAggressivePreview } from './lib/plans/aggressive'
import { buildAggressiveExecutionPlan } from './lib/plans/aggressive-execution'
import { createAggressiveRuntime } from './lib/plans/aggressive-runtime'
import { buildConservativePreview } from './lib/plans/conservative'
import { buildConservativeExecutionPlan } from './lib/plans/conservative-execution'
import { createConservativeRuntime } from './lib/plans/conservative-runtime'
import { createEnvironmentSnapshot, withBaselineNodeInventory } from './lib/snapshot'
import { writeRunJournal } from './lib/transaction/journal'
import { executePlan } from './lib/transaction/plan'

export class AppError extends Error {
  override name = 'AppError'

  constructor(message: string, readonly exitCode: number) {
    super(message)
  }
}

function isInteractive(options: RootCliOptions): boolean {
  return !options.nonInteractive && Boolean(process.stdin.isTTY && process.stdout.isTTY)
}

function processEnvironment(): Record<string, string | undefined> {
  return { ...process.env }
}

async function promptSelect<T extends string>(message: string, options: Array<{ value: T, label: string, hint?: string }>): Promise<T | undefined> {
  const selected = await p.select<T>({ message, options: options as Option<T>[] })
  if (p.isCancel(selected)) {
    p.cancel('已取消。')
    return undefined
  }
  return selected as T
}

async function promptConfirm(message: string): Promise<boolean | undefined> {
  const selected = await p.confirm({ message })
  if (p.isCancel(selected)) {
    p.cancel('已取消。')
    return undefined
  }
  return selected
}

async function ensureNetwork(options: RootCliOptions, mode: SetupMode): Promise<{ env: Record<string, string | undefined>, proxyUsed: boolean } | undefined> {
  let env = processEnvironment()
  if (options.proxy) {
    const session = parseProxyAssignments(options.proxy)
    env = { ...env, ...session.env }
  }
  const targets = STARTUP_NETWORK_TARGETS.filter(target => mode === 'aggressive'
    ? target.id !== 'github'
    : target.id !== 'vite-plus-installer')
  while (true) {
    const report = buildNetworkProbeReport(probeNetworkTargets(targets, env))
    consola.log(formatNetworkProbeReport(report))
    if (report.state !== 'blocked')
      return { env, proxyUsed: report.results.some(item => item.proxyUsed) }
    if (!isInteractive(options))
      throw new AppError('启动网络检测失败；请开启 Clash/VPN 或提供 --proxy。', 3)
    const action = await promptSelect('网络不可用，选择下一步', [
      { value: 'retry', label: '重新检测当前环境' },
      { value: 'proxy', label: '粘贴 proxy 环境变量' },
      { value: 'cancel', label: '取消退出' }
    ])
    if (!action || action === 'cancel')
      return undefined
    if (action === 'retry') {
      env = { ...process.env, ...Object.fromEntries(Object.entries(env).filter(([key]) => /proxy/i.test(key))) }
      continue
    }
    const input = await p.text({ message: '输入 HTTP_PROXY/HTTPS_PROXY/ALL_PROXY/NO_PROXY assignments' })
    if (p.isCancel(input))
      return undefined
    try {
      const session = parseProxyAssignments(input)
      env = { ...process.env, ...session.env }
    }
    catch (error) {
      consola.error(error instanceof Error ? error.message : String(error))
    }
  }
}

function managerAdapters(snapshot: EnvironmentSnapshot): ManagerAdapter[] {
  return snapshot.managers.flatMap((manager) => {
    if (!manager.exists || !manager.path)
      return []
    if (manager.name === 'nvm')
      return [createNvmAdapter(manager.path)]
    if (manager.name === 'fnm')
      return [createFnmAdapter(manager.path)]
    return []
  })
}

function printSnapshot(snapshot: EnvironmentSnapshot, verbose: boolean): void {
  formatEnvironmentSnapshot(snapshot, undefined, { verbose }).forEach(line => consola.info(line))
}

function journalWriter(input: {
  path: string
  runId: string
  snapshotId: string
  mode: SetupMode
  backupDir: string
  observedVersions?: AggressiveObservedVersions
  runtimeState?: AggressiveRuntimeState
}): { journal: RunJournal, write: (status?: RunJournal['status']) => void } {
  const journal: RunJournal = {
    schemaVersion: STATE_SCHEMA_VERSION,
    runId: input.runId,
    snapshotId: input.snapshotId,
    mode: input.mode,
    status: 'planned',
    completedStepIds: [],
    backupDir: input.backupDir
  }
  return {
    journal,
    write: (status) => {
      if (status)
        journal.status = status
      if (input.observedVersions)
        journal.observedVersions = { ...input.observedVersions }
      if (input.runtimeState) {
        journal.globalPackageResults = input.runtimeState.globalPackageResults.map(item => ({ ...item, origins: item.origins.map(origin => ({ ...origin })) }))
        journal.cleanupResult = input.runtimeState.cleanupResult
          ? {
              managerDeleted: input.runtimeState.cleanupResult.managerDeleted.map(target => ({ ...target, kinds: [...target.kinds] })),
              managerFailed: input.runtimeState.cleanupResult.managerFailed.map(item => ({ target: { ...item.target, kinds: [...item.target.kinds] }, error: item.error })),
              bunRemoved: [...input.runtimeState.cleanupResult.bunRemoved],
              bunFailed: input.runtimeState.cleanupResult.bunFailed.map(item => ({ ...item }))
            }
          : undefined
      }
      writeRunJournal(input.path, journal)
    }
  }
}

async function chooseMode(options: RootCliOptions): Promise<SetupMode | undefined> {
  const explicit = parseMode(options.mode)
  if (explicit)
    return explicit
  if (!isInteractive(options))
    throw new CliUsageError('non-interactive execution requires --mode')
  return promptSelect('选择工具链管理方案（无默认项）', [
    { value: 'conservative', label: '保守方案', hint: '保留 nvm/fnm，仅补齐五组基线' },
    { value: 'aggressive', label: '激进方案', hint: '完整迁移到 Vite+，验证后清理旧 Node 环境' },
    { value: 'cancel', label: '取消' }
  ]).then(value => value === 'cancel' ? undefined : value)
}

async function conservativeChoices(options: RootCliOptions, snapshot: EnvironmentSnapshot): Promise<UserChoices | undefined> {
  let manager = options.manager as UserChoices['manager']
  const managers = snapshot.managers.filter(item => item.exists && (item.name === 'nvm' || item.name === 'fnm'))
  if (managers.length > 1 && !manager) {
    if (!isInteractive(options))
      throw new CliUsageError('nvm/fnm conflict requires --manager')
    manager = await promptSelect('nvm/fnm 同时存在，选择本次 manager', [{ value: 'nvm', label: 'nvm' }, { value: 'fnm', label: 'fnm' }])
    if (!manager)
      return undefined
  }
  let nrmProvider = options.nrmProvider as UserChoices['nrmProvider']
  if (snapshot.tools.some(tool => tool.name === 'bun' && tool.exists) && !nrmProvider) {
    if (!isInteractive(options))
      throw new CliUsageError('existing Bun requires --nrm-provider')
    nrmProvider = await promptSelect('选择 nrm provider', [{ value: 'bun', label: 'Bun global（固定 Bun runtime）' }, { value: 'node', label: '每个目标 Node' }])
    if (!nrmProvider)
      return undefined
  }
  return { mode: 'conservative', manager, nrmProvider, cleanupOldEnv: false }
}

function referenceRoots(snapshot: EnvironmentSnapshot, home: string): string[] {
  return [...new Set([
    ...snapshot.shells.flatMap(shell => shell.rcFiles),
    join(home, '.config'),
    join(home, '.local', 'bin'),
    join(home, 'bin')
  ])].filter(existsSync)
}

async function confirmPlan(options: RootCliOptions, preview: string, destructive = false): Promise<boolean> {
  consola.log(preview)
  if (options.yes && (!destructive || options.cleanupOldEnv))
    return true
  if (!isInteractive(options))
    return true
  return (await promptConfirm('确认执行以上计划？')) ?? false
}

function exactToolVersion(value: string | undefined, name: string): string {
  const version = /(?:^|\D)v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))(?:$|\D)/.exec(value ?? '')?.[1]
  if (!version)
    throw new CliUsageError(`active ${name} has no exact version`)
  return version
}

function pathInside(path: string, root: string): boolean {
  if (!isAbsolute(path) || !isAbsolute(root))
    return false
  const child = relative(resolve(root), resolve(path))
  return child === '' || (!isAbsolute(child) && child !== '..' && !child.startsWith(`..${sep}`))
}

function activeNodeOwner(snapshot: EnvironmentSnapshot, nodePath: string | undefined, home: string): 'nvm' | 'fnm' | undefined {
  if (!nodePath)
    return undefined
  const nvmRoots = [snapshot.environment?.nvmDir, join(home, '.nvm'), ...snapshot.managers.filter(item => item.name === 'nvm').map(item => item.path)]
    .filter((path): path is string => Boolean(path))
  if (nvmRoots.some(root => pathInside(nodePath, root)))
    return 'nvm'
  const fnmRoots = [snapshot.environment?.fnmDir, join(home, '.fnm')].filter((path): path is string => Boolean(path))
  return fnmRoots.some(root => pathInside(nodePath, root)) ? 'fnm' : undefined
}

function vitePlusHome(snapshot: EnvironmentSnapshot, home: string): string {
  if (snapshot.environment?.vitePlusHome)
    return snapshot.environment.vitePlusHome
  return join(home, '.vite-plus')
}

function executionContext(input: {
  plan: ExecutionPlan
  env: Record<string, string | undefined>
  snapshot: EnvironmentSnapshot
  journalState: ReturnType<typeof journalWriter>
}): ExecutionContext {
  const descriptions = new Map(input.plan.steps.map(step => [step.id, step.description]))
  const vitePlusSpinner = p.spinner({ indicator: 'timer' })
  let vitePlusSpinnerActive = false
  const useVitePlusSpinner = (id: string): boolean => input.plan.mode === 'aggressive'
    && id === 'install-vite-plus'
    && process.stdout.isTTY === true
  return {
    env: input.env,
    snapshot: input.snapshot,
    onStepStarted: (id, description) => {
      if (useVitePlusSpinner(id)) {
        vitePlusSpinnerActive = true
        vitePlusSpinner.start('正在准备 Vite+（必要时下载并安装）')
        return
      }
      consola.info(formatStepStarted(description))
    },
    onStepProgress: (id, message) => {
      const formatted = formatStepProgress(message)
      if (useVitePlusSpinner(id) && vitePlusSpinnerActive) {
        vitePlusSpinner.message(formatted)
        return
      }
      consola.info(formatted)
    },
    onStepCompleted: (id, result) => {
      input.journalState.journal.completedStepIds.push(id)
      input.journalState.write('executing')
      const message = formatStepCompleted(descriptions.get(id) ?? id, result)
      if (useVitePlusSpinner(id) && vitePlusSpinnerActive) {
        vitePlusSpinner.stop(message)
        vitePlusSpinnerActive = false
        return
      }
      consola.success(message)
    },
    onStepFailed: (id, description, error) => {
      const message = formatStepFailed(description, error)
      if (useVitePlusSpinner(id) && vitePlusSpinnerActive) {
        vitePlusSpinner.error(message)
        vitePlusSpinnerActive = false
        return
      }
      consola.error(message)
    },
    onRollbackStarted: (_id, description) => consola.warn(formatRollback(description)),
    onRollbackCompleted: (id, result) => {
      const description = descriptions.get(id) ?? id
      const message = formatRollback(description, result)
      if (result.ok)
        consola.success(message)
      else
        consola.error(message)
    },
    onGlobalPackageResult: () => input.journalState.write('executing')
  }
}

// eslint-disable-next-line nlab/nested_complexity
async function runConservative(input: {
  options: RootCliOptions
  snapshot: EnvironmentSnapshot
  choices: UserChoices
  env: Record<string, string | undefined>
  home: string
}): Promise<number> {
  const preview = buildConservativePreview(input.snapshot, input.choices)
  const assets = buildAssetRequirements(input.snapshot, input.choices)
  const stateRoot = join(input.home, '.local', 'state', 'nlab-node-env-init')
  const runId = randomUUID()
  const backupDir = join(stateRoot, 'backups', runId)
  const journalPath = join(stateRoot, 'runs', `${runId}.json`)
  const runtime = createConservativeRuntime({
    snapshot: input.snapshot,
    preview,
    home: input.home,
    cacheDir: join(input.home, '.cache', 'nlab-node-env-init', 'assets'),
    stageDir: join(input.home, '.cache', 'nlab-node-env-init', 'stage'),
    backupDir,
    env: input.env
  })
  const plan = buildConservativeExecutionPlan({ snapshot: input.snapshot, choices: input.choices, preview, assets, runtime })
  if (!await confirmPlan(input.options, formatConservativePreview(preview, plan)))
    return 0
  const journalState = journalWriter({ path: journalPath, runId, snapshotId: plan.snapshotId, mode: 'conservative', backupDir })
  journalState.write()
  const outcome = await executePlan(plan, executionContext({ plan, env: input.env, snapshot: input.snapshot, journalState }))
  journalState.write(outcome.ok ? 'complete' : outcome.rolledBack.every(item => item.result.ok) ? 'rolled-back' : 'rollback-required')
  consola.log(formatExecutionSummary({ plan, outcome, backupDir, journalPath, shell: input.snapshot.shells[0]?.shell }))
  return outcome.ok ? 0 : 1
}

// Interactive and non-interactive migration choices converge at this composition boundary.
// eslint-disable-next-line complexity, nlab/nested_complexity
async function runAggressive(input: {
  options: RootCliOptions
  snapshot: EnvironmentSnapshot
  env: Record<string, string | undefined>
  home: string
  cwd: string
}): Promise<number> {
  const nodeTool = input.snapshot.tools.find(tool => tool.name === 'node' && tool.exists)
  const npmTool = input.snapshot.tools.find(tool => tool.name === 'npm' && tool.exists && tool.path)
  const activeNode = nodeTool ? exactToolVersion(nodeTool.version, 'Node') : undefined
  const npmPackages = npmTool?.path && activeNode
    ? inventoryActiveNpmGlobals({ npmPath: npmTool.path, nodeVersion: activeNode, owner: activeNodeOwner(input.snapshot, nodeTool?.path, input.home) })
    : []
  const bunTool = input.snapshot.tools.find(tool => tool.name === 'bun' && tool.exists && tool.path)
  const bunPackages = bunTool?.path
    ? inventoryBunGlobals({ home: input.home, bunPath: bunTool.path, pathValue: input.env.PATH })
    : []
  if (!isInteractive(input.options) && !input.options.cleanupOldEnv)
    throw new CliUsageError('aggressive non-interactive execution requires --cleanup-old-env')
  const choices: UserChoices = { mode: 'aggressive', cleanupOldEnv: true }
  const packages = [...npmPackages, ...bunPackages]
  const references = scanLegacyReferences(referenceRoots(input.snapshot, input.home))
  const preview = buildAggressivePreview({ snapshot: input.snapshot, choices, home: input.home, cwd: input.cwd, packages, references })
  const assets = buildAssetRequirements(input.snapshot, choices)
  const stateRoot = join(input.home, '.local', 'state', 'nlab-node-env-init')
  const runId = randomUUID()
  const backupDir = join(stateRoot, 'backups', runId)
  const journalPath = join(stateRoot, 'runs', `${runId}.json`)
  const observedVersions: AggressiveObservedVersions = {}
  const runtimeState: AggressiveRuntimeState = {
    globalPackageResults: preview.manifest.notAttempted.map(item => ({ ...item, origins: item.origins.map(origin => ({ ...origin })) }))
  }
  const runtime = createAggressiveRuntime({
    snapshot: input.snapshot,
    preview,
    observedVersions,
    state: runtimeState,
    home: input.home,
    stageDir: join(input.home, '.cache', 'nlab-node-env-init', 'stage'),
    backupDir,
    cwd: input.cwd,
    vitePlusHome: vitePlusHome(input.snapshot, input.home),
    env: input.env
  })
  const plan = buildAggressiveExecutionPlan({ snapshot: input.snapshot, choices, preview, assets, runtime })
  if (!await confirmPlan(input.options, formatAggressivePreview(preview, plan), true))
    return 0
  const journalState = journalWriter({ path: journalPath, runId, snapshotId: plan.snapshotId, mode: 'aggressive', backupDir, observedVersions, runtimeState })
  journalState.write()
  const outcome = await executePlan(plan, executionContext({ plan, env: input.env, snapshot: input.snapshot, journalState }))
  if (!outcome.ok) {
    const cleanupFailed = plan.steps.find(step => step.id === outcome.failedStep)?.phase === 'cleanup'
    journalState.write(cleanupFailed ? 'partial' : outcome.rolledBack.every(item => item.result.ok) ? 'rolled-back' : 'rollback-required')
    consola.log(formatExecutionSummary({
      plan,
      outcome,
      backupDir,
      journalPath,
      cleanupState: cleanupFailed ? 'partial-cleanup-failed' : undefined,
      shell: input.snapshot.shells[0]?.shell,
      observedVersions,
      globalPackageResults: runtimeState.globalPackageResults,
      cleanupResult: runtimeState.cleanupResult,
      protoDetected: preview.protoDetected
    }))
    return 1
  }
  journalState.write('complete')
  consola.log(formatExecutionSummary({
    plan,
    outcome,
    backupDir,
    journalPath,
    cleanupState: 'cleaned',
    shell: input.snapshot.shells[0]?.shell,
    observedVersions,
    globalPackageResults: runtimeState.globalPackageResults,
    cleanupResult: runtimeState.cleanupResult,
    protoDetected: preview.protoDetected
  }))
  return 0
}

// Root workflow intentionally exposes the product phase ordering in one place.
// eslint-disable-next-line complexity, nlab/nested_complexity
export async function runApplication(options: RootCliOptions): Promise<number> {
  if (options.manager && options.manager !== 'nvm' && options.manager !== 'fnm')
    throw new CliUsageError('--manager must be one of: nvm, fnm')
  if (options.nrmProvider && options.nrmProvider !== 'bun' && options.nrmProvider !== 'node')
    throw new CliUsageError('--nrm-provider must be one of: bun, node')
  if (!isInteractive(options) && !parseMode(options.mode))
    throw new CliUsageError('non-interactive execution requires --mode')
  const home = homedir()
  let mode = await chooseMode(options)
  if (!mode)
    return 0
  let snapshot = createEnvironmentSnapshot({ state: 'ready', proxyUsed: false }, { home })
  snapshot = withBaselineNodeInventory(snapshot, managerAdapters(snapshot))
  printSnapshot(snapshot, options.verbose)
  if (mode === 'conservative' && snapshot.managers.some(manager => (manager.name === 'proto' || manager.name === 'vite-plus') && manager.exists)) {
    if (!isInteractive(options))
      throw new CliUsageError('Vite+ or legacy proto detected; use --mode aggressive')
    const switchMode = await promptConfirm('检测到 Vite+ 或 legacy proto，保守方案不会叠加 nvm/fnm。切换到激进方案？')
    if (!switchMode)
      return 0
    mode = 'aggressive'
  }
  if (!isInteractive(options))
    validateNonInteractiveChoices({ ...options, mode }, snapshot)
  const network = await ensureNetwork(options, mode)
  if (!network)
    return 0
  snapshot = { ...snapshot, network: { state: 'ready', proxyUsed: network.proxyUsed } }
  if (mode === 'conservative') {
    const choices = await conservativeChoices(options, snapshot)
    return choices ? runConservative({ options, snapshot, choices, env: network.env, home }) : 0
  }
  return runAggressive({ options, snapshot, env: network.env, home, cwd: process.cwd() })
}

export function proxyKeysInSession(env: Record<string, string | undefined>): ProxyEnvKey[] {
  return Object.keys(env).filter(key => /^(?:https?|all|no)_proxy$/i.test(key)) as ProxyEnvKey[]
}
