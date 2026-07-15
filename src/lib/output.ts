import type {
  AggressiveCleanupResult,
  AggressiveObservedVersions,
  AggressivePlanPreview,
  ConservativePlanPreview,
  EnvironmentSnapshot,
  ExecutionOutcome,
  ExecutionPlan,
  GlobalPackageMigrationResult,
  OldManagerCleanupTarget,
  StepResult
} from '../types'
import type { TerminalTheme } from './terminal-theme'

import { terminalErrorTheme, terminalTheme } from './terminal-theme'

export const PROTO_RETENTION_NOTICE = '检测到 legacy ~/.proto 目录；本工具不读取、不修改、不删除。'

function section(title: string, lines: readonly string[], theme: TerminalTheme): string[] {
  return [`\n${theme.heading(title)}`, ...lines.map(line => `  ${theme.muted('-')} ${line}`)]
}

function stepLines(plan: ExecutionPlan, theme: TerminalTheme): string[] {
  return plan.steps.map((step, index) => `${theme.accent(String(index + 1))}. ${theme.muted(`[${step.phase}]`)} ${step.description}`)
}

export function formatConservativePreview(preview: ConservativePlanPreview, plan: ExecutionPlan, theme: TerminalTheme = terminalTheme): string {
  const pairs = preview.pairs.map(pair => `Node ${theme.value(pair.node)} + pnpm ${theme.value(pair.pnpm)}（${theme.accent(pair.pnpmProvider)}，${pair.installed ? '复用 Node' : '安装 Node'}）`)
  return [
    theme.heading('即将执行：保守方案'),
    ...section('工具链策略', [
      `manager: ${theme.value(preview.manager)}${preview.installManager ? '（将安装）' : '（复用）'}`,
      `default Node: ${theme.value(preview.defaultNode)}${preview.preserveDefault ? '（保留已有值）' : '（将设置）'}`,
      `nrm provider: ${theme.value(preview.nrmProvider)}`,
      `执行前下载并校验 ${theme.value(String(plan.assets.length))} 个安装文件；全部准备成功后才修改环境。`
    ], theme),
    ...section('Node / pnpm 组合', pairs, theme),
    ...section('确认后按顺序执行', stepLines(plan, theme), theme),
    `\n${theme.muted('执行前不会修改 shell、manager、Corepack 或用户目录。')}`
  ].join('\n')
}

function originLabel(origin: GlobalPackageMigrationResult['origins'][number]): string {
  return origin.owner ? `${origin.provider}（属于 ${origin.owner}）` : origin.provider
}

function originsLabel(origins: GlobalPackageMigrationResult['origins']): string {
  return origins.length > 0 ? [...new Set(origins.map(originLabel))].join('、') : '旧环境未安装'
}

function notAttemptedText(result: GlobalPackageMigrationResult): string {
  return result.reason === 'version-not-selected'
    ? '目标环境同名包只能保留一个版本'
    : '无法从观测名称和版本构造安全的精确安装规格'
}

function referenceText(reference: AggressivePlanPreview['references'][number], theme: TerminalTheme): string {
  const kinds = {
    'init': '旧 manager 初始化',
    'use-exec': '旧 manager use/exec',
    'absolute-node-path': '旧 Node 绝对路径',
    'complex': '复杂旧 manager 引用'
  } as const
  return `${theme.path(`${reference.file}:${String(reference.line)}`)}（${kinds[reference.kind]}，${reference.autoReplace ? '将自动移除' : '仅提示'}）`
}

function cleanupTargetText(target: OldManagerCleanupTarget, theme: TerminalTheme): string {
  const kinds = target.kinds.map(kind => kind === 'launcher' ? '启动器' : '数据').join('+')
  return `${target.manager} ${kinds}目录：${theme.path(target.path)}`
}

function projectActionText(action: AggressivePlanPreview['projectDeclarationAction']): string {
  if (action === 'no-nvmrc')
    return '项目没有 .nvmrc：不修改 .node-version'
  if (action === 'keep-symlink')
    return '项目声明：.node-version 已是指向 .nvmrc 的相对软链，保持不变'
  if (action === 'create-symlink')
    return '项目声明：创建 .node-version -> .nvmrc 相对软链'
  if (action === 'replace-file')
    return '项目声明：备份现有 .node-version 文件，再替换为指向 .nvmrc 的相对软链'
  return '项目声明：备份现有 .node-version 软链，再改为指向 .nvmrc'
}

// Preview deliberately assembles all user-visible destructive effects in one place.
// eslint-disable-next-line nlab/nested_complexity
export function formatAggressivePreview(preview: AggressivePlanPreview, plan: ExecutionPlan, theme: TerminalTheme = terminalTheme): string {
  const candidates = preview.manifest.candidates.map((candidate) => {
    const versionPolicy = candidate.name === 'nrm' && !candidate.requestedVersion ? '，使用上游默认版本' : ''
    const required = candidate.required ? '，必需基础 CLI' : ''
    return `将尝试安装 ${theme.value(candidate.spec)}（来源：${theme.accent(originsLabel(candidate.origins))}${versionPolicy}${required}）`
  })
  const notAttempted = preview.manifest.notAttempted.map(result => theme.warning(`${result.spec ?? result.name}：不执行，${notAttemptedText(result)}；来源：${originsLabel(result.origins)}`))
  const references = preview.references.map(reference => referenceText(reference, theme))
  const pairs = plan.expected.toolchains.map(pair => `Node ${theme.value(pair.node)} + pnpm ${theme.value(pair.pnpm)}`)
  const nrm = preview.manifest.candidates.find(candidate => candidate.name === 'nrm')
  const bunCandidates = preview.manifest.candidates.filter(candidate => candidate.origins.some(origin => origin.provider === 'bun')).map(candidate => candidate.name)
  const cleanup = preview.cleanupTargets.length > 0
    ? preview.cleanupTargets.map(target => cleanupTargetText(target, theme))
    : ['未检测到可删除的旧 nvm/fnm 目录']
  const pnpmHome = preview.pnpmHome
    ? `保留原 PNPM_HOME ${theme.path(preview.pnpmHome)}、环境变量、可执行文件和 PATH 入口；新终端优先使用 Vite+ 的 pnpm，旧 pnpm 仍保留作备用`
    : '未检测到旧 PNPM_HOME'

  return [
    theme.heading('即将执行：激进方案'),
    ...section('目标状态', [
      'Vite+：复用有效安装；缺失或损坏时调用官方 installer，不指定版本',
      'npm / Corepack：随 Vite+ 管理的目标 Node 提供',
      'pnpm：由 Vite+ 安装上游默认版本，不重复安装旧 global 版本',
      nrm ? `nrm：作为用户全局包安装 ${theme.value(nrm.spec)}，再配置并验证 zz/taobao` : theme.warning('nrm：旧版本无法构造精确安装规格，执行会在 PATH 切换前停止'),
      'package 下载源：全流程使用 taobao；nrm source 配置策略不变',
      '确认后由 Vite+ 按步骤下载并验证；切换 PATH 前失败会停止并保留或恢复旧环境。'
    ], theme),
    ...section('Node / pnpm 目标组合', pairs, theme),
    ...section('项目与旧环境影响', [
      projectActionText(preview.projectDeclarationAction),
      'Vite+ 基础工具、五组目标和 nrm 验证后才切换 shell PATH；全新 shell 验证后才清理旧环境',
      ...cleanup,
      bunCandidates.length > 0 ? `Bun runtime 保留；仅在目标安装成功后删除这些 Bun 副本：${bunCandidates.map(theme.value).join(', ')}` : 'Bun runtime 保留；无候选 Bun 副本',
      pnpmHome,
      ...(preview.protoDetected ? [theme.warning(PROTO_RETENTION_NOTICE)] : []),
      '清理失败会逐项报告并退出非零；已完成的不可逆删除不会被写成“已回滚”'
    ], theme),
    ...section('用户全局 package', candidates.length > 0 ? candidates : ['无'], theme),
    ...section('未执行或需人工处理', [...notAttempted, ...references].length > 0 ? [...notAttempted, ...references] : ['无'], theme),
    ...section('确认后按顺序执行', stepLines(plan, theme), theme),
    `\n${theme.muted('确认后才会创建 execution journal 并开始环境修改。')}`
  ].join('\n')
}

export function formatStepStarted(description: string, theme: TerminalTheme = terminalTheme): string {
  return `${theme.accent('开始')}：${description}`
}

export function formatStepProgress(description: string, theme: TerminalTheme = terminalTheme): string {
  return `${theme.accent('进度')}：${description}`
}

export function formatStepCompleted(description: string, result: StepResult, theme: TerminalTheme = terminalTheme): string {
  return `${theme.success('完成')}：${description}${result.message ? `：${result.message}` : ''}`
}

export function formatStepFailed(description: string, error: string, theme: TerminalTheme = terminalErrorTheme): string {
  return `${theme.error('失败')}：${description}：${error}`
}

export function formatRollback(description: string, result?: StepResult, theme?: TerminalTheme): string {
  const activeTheme = theme ?? (result?.ok === false ? terminalErrorTheme : terminalTheme)
  if (!result)
    return `${activeTheme.warning('回滚')}：正在恢复 ${description}`
  const status = result.ok ? activeTheme.success('回滚完成') : activeTheme.error('回滚失败')
  return `${status}：${description}${result.message ? `：${result.message}` : ''}`
}

function shellActivationLine(shell: EnvironmentSnapshot['shells'][number]['shell'] | undefined, theme: TerminalTheme): string {
  if (shell === 'fish')
    return `  - 当前终端生效: ${theme.command('source ~/.config/fish/config.fish')}（或重开终端）`
  if (shell === 'zsh')
    return `  - 当前终端生效: ${theme.command('source ~/.zshrc')}（或重开终端）`
  if (shell === 'bash')
    return `  - 当前终端生效: ${theme.command('source ~/.bashrc')}（或重开终端）`
  return '  - 当前终端生效: 重开终端'
}

function snapshotLine(label: string, value: string, theme: TerminalTheme): string {
  return `${theme.accent(label)}：${value}`
}

function normalizedVersion(value: string | undefined): string | undefined {
  if (!value)
    return undefined
  return /(?:^|\D)v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Z.-]+)?)(?=$|\D)/i.exec(value)?.[1] ?? value.trim()
}

function projectDeclarationValue(key: string, value: string, verbose: boolean): string {
  return key === 'packageManager' && !verbose ? value.split('+')[0]! : value
}

// eslint-disable-next-line nlab/nested_complexity
export function formatEnvironmentSnapshot(
  snapshot: EnvironmentSnapshot,
  theme: TerminalTheme = terminalTheme,
  options: { verbose?: boolean } = {}
): string[] {
  const managers = snapshot.managers
    .filter(item => item.exists && item.name !== 'proto')
    .map((item) => {
      const version = normalizedVersion(item.version)
      return `${item.name}${version ? `@${version}` : ''}${item.defaultVersion ? `(default=${normalizedVersion(item.defaultVersion) ?? item.defaultVersion})` : ''}`
    })
    .join(', ') || 'none'
  const baseline = snapshot.baselineNodes
    .map(item => `${item.manager}: node@${normalizedVersion(item.version) ?? item.version} / pnpm@${normalizedVersion(item.pnpm?.version) ?? 'missing'} / corepack=${item.corepack}`)
    .join(', ') || 'none'
  const tools = snapshot.tools
    .filter(item => item.exists)
    .map(item => `${item.name}@${normalizedVersion(item.version) ?? 'unknown'}=${item.path ?? 'unknown'}`)
    .join(', ') || 'none'
  const lines = [
    snapshotLine('环境', theme.value(`${snapshot.platform.os}/${snapshot.platform.arch} shell=${snapshot.shells.map(item => item.shell).join(',') || 'unknown'}`), theme),
    snapshotLine('manager', theme.value(managers), theme),
    ...(snapshot.managers.some(item => item.name === 'proto' && item.exists) ? [snapshotLine('legacy', theme.warning(PROTO_RETENTION_NOTICE), theme)] : []),
    snapshotLine('baseline', theme.value(baseline), theme),
    snapshotLine('tools', theme.value(tools), theme),
    snapshotLine('PATH', theme.path(snapshot.pathEntries.map(item => item.path).join(':') || 'empty'), theme)
  ]
  if (snapshot.environment) {
    const values = Object.entries(snapshot.environment).filter((entry): entry is [string, string] => Boolean(entry[1]))
    lines.push(snapshotLine('配置', theme.value(values.map(([key, value]) => `${key}=${value}`).join(', ') || 'none'), theme))
  }
  const declarations = Object.entries(snapshot.projectDeclarations).filter((entry): entry is [string, string] => Boolean(entry[1]))
  lines.push(snapshotLine('项目声明', theme.value(declarations.map(([key, value]) => `${key}=${projectDeclarationValue(key, value, options.verbose === true)}`).join(', ') || 'none'), theme))
  return lines
}

interface ExecutionSummaryInput {
  plan: ExecutionPlan
  outcome: ExecutionOutcome
  backupDir: string
  journalPath: string
  cleanupState?: string
  shell?: EnvironmentSnapshot['shells'][number]['shell']
  observedVersions?: AggressiveObservedVersions
  globalPackageResults?: GlobalPackageMigrationResult[]
  cleanupResult?: AggressiveCleanupResult
  protoDetected?: boolean
}

function executionStatus(input: ExecutionSummaryInput): '完成' | '部分完成' | '失败' {
  if (input.cleanupState && input.cleanupState !== 'cleaned')
    return '部分完成'
  if (!input.outcome.ok)
    return '失败'
  return '完成'
}

function cleanupStateText(state: string): string {
  if (state === 'cleaned')
    return '清理完成'
  if (state === 'partial-cleanup-failed')
    return '部分清理失败，详情见下方'
  return state
}

function styledExecutionStatus(status: ReturnType<typeof executionStatus>, theme: TerminalTheme): string {
  if (status === '完成')
    return theme.success(status)
  if (status === '部分完成')
    return theme.warning(status)
  return theme.error(status)
}

function observedVersionsLine(versions: AggressiveObservedVersions | undefined, theme: TerminalTheme): string | undefined {
  const observed = Object.entries(versions ?? {}).filter((entry): entry is [string, string] => Boolean(entry[1]))
  if (observed.length === 0)
    return undefined
  return `  - 实际版本: ${theme.value(observed.map(([name, version]) => `${name}=${version}`).join(', '))}`
}

function failureSummaryLines(input: ExecutionSummaryInput, theme: TerminalTheme): string[] {
  const failedDescription = input.plan.steps.find(step => step.id === input.outcome.failedStep)?.description
  const rollback = input.cleanupState === 'partial-cleanup-failed'
    ? theme.warning('未执行；清理阶段不会恢复已经删除的目录')
    : input.outcome.rolledBack.every(item => item.result.ok) ? theme.success('已完成') : theme.warning('需要人工检查')
  return [
    `  - 失败步骤: ${theme.error(failedDescription ?? input.outcome.failedStep ?? 'unknown')}`,
    `  - 原因: ${theme.error(input.outcome.error ?? 'unknown')}`,
    `  - rollback: ${rollback}`
  ]
}

function managerCleanupState(owner: 'nvm' | 'fnm', cleanup: AggressiveCleanupResult | undefined): 'deleted' | 'failed' | 'pending' {
  if (!cleanup)
    return 'pending'
  const deleted = cleanup.managerDeleted.filter(target => target.manager === owner)
  const failed = cleanup.managerFailed.filter(item => item.target.manager === owner)
  const hasFnmDataTarget = owner === 'fnm' && [
    ...deleted.map(target => target.kinds),
    ...failed.map(item => item.target.kinds)
  ].some(kinds => kinds.includes('data'))
  if (hasFnmDataTarget) {
    if (failed.some(item => item.target.kinds.includes('data')))
      return 'failed'
    if (deleted.some(target => target.kinds.includes('data')))
      return 'deleted'
    return 'pending'
  }
  if (failed.length > 0)
    return 'failed'
  if (deleted.length > 0)
    return 'deleted'
  return 'pending'
}

function packageSourceFates(result: GlobalPackageMigrationResult, cleanup: AggressiveCleanupResult | undefined): string[] {
  const fates: string[] = []
  const providers = new Set(result.origins.map(origin => origin.provider))
  if (providers.has('bun')) {
    if (cleanup?.bunRemoved.includes(result.name))
      fates.push('Bun 副本已删除')
    else if (cleanup?.bunFailed.some(item => item.package === result.name))
      fates.push('Bun 副本删除失败')
    else
      fates.push(result.status === 'installed' ? 'Bun 副本尚未清理' : '原 Bun 副本保留')
  }
  ;([...new Set(result.origins.map(origin => origin.owner).filter((owner): owner is 'nvm' | 'fnm' => Boolean(owner)))]).forEach((owner) => {
    const state = managerCleanupState(owner, cleanup)
    if (state === 'deleted')
      fates.push(`原包已随 ${owner} 删除`)
    else if (state === 'failed')
      fates.push(`${owner} 清理失败，原包可能仍在`)
    else
      fates.push(`原 ${owner} 环境尚未清理`)
  })
  if (result.origins.some(origin => origin.provider === 'npm' && !origin.owner))
    fates.push('原 npm 来源不在本次旧 Node 管理器清理范围')
  return [...new Set(fates)]
}

type ProviderCommitState = 'committed' | 'rolled-back' | 'uncertain'

function installedPackageText(name: string, result: GlobalPackageMigrationResult, providerState: ProviderCommitState, theme: TerminalTheme): string {
  if (providerState === 'committed')
    return `${name}：${theme.success('安装成功')}，由 Vite+ 提供${result.installedVersion ? ` ${theme.value(result.installedVersion)}` : ''}`
  if (providerState === 'rolled-back')
    return `${name}：安装步骤成功，但整体已回滚；不再视为已由 Vite+ 承接`
  return `${name}：安装步骤成功，但整体回滚未完全成功；当前由谁提供需检查`
}

function packagePrimaryText(name: string, result: GlobalPackageMigrationResult, providerState: ProviderCommitState, theme: TerminalTheme): string {
  if (result.status === 'installed')
    return installedPackageText(name, result, providerState, theme)
  if (result.status === 'failed')
    return `${name}：${theme.error('安装失败')}：${result.error ?? 'unknown'}`
  return `${name}：${theme.warning('未执行')}，${notAttemptedText(result)}`
}

// Source fate and provider commit state intentionally meet only at this formatter boundary.
// eslint-disable-next-line nlab/nested_complexity
function packageResultLine(
  result: GlobalPackageMigrationResult,
  cleanup: AggressiveCleanupResult | undefined,
  providerState: ProviderCommitState,
  theme: TerminalTheme
): string {
  const name = theme.value(result.spec ?? result.name)
  const primary = packagePrimaryText(name, result, providerState, theme)
  const fates = packageSourceFates(result, cleanup)
  return `${primary}${fates.length > 0 ? `；${fates.join('；')}` : ''}`
}

// eslint-disable-next-line nlab/nested_complexity
export function formatExecutionSummary(input: ExecutionSummaryInput, theme: TerminalTheme = terminalTheme): string {
  const status = executionStatus(input)
  const providerState: ProviderCommitState = input.outcome.ok || input.cleanupState === 'partial-cleanup-failed'
    ? 'committed'
    : input.outcome.rolledBack.every(item => item.result.ok) ? 'rolled-back' : 'uncertain'
  const lines = [
    `\n${theme.heading('执行结果')}：${styledExecutionStatus(status, theme)}`,
    `  - 方案: ${input.plan.mode === 'aggressive' ? '激进' : '保守'}`,
    `  - 已完成步骤: ${theme.value(`${String(input.outcome.completed.length)}/${String(input.plan.steps.length)}`)}`,
    `  - journal: ${theme.path(input.journalPath)}`,
    `  - backup: ${theme.path(input.backupDir)}`
  ]
  if (input.cleanupState)
    lines.push(`  - 旧环境: ${cleanupStateText(input.cleanupState)}`)
  const versionsLine = observedVersionsLine(input.observedVersions, theme)
  if (versionsLine)
    lines.push(versionsLine)
  if ((input.globalPackageResults?.length ?? 0) > 0) {
    lines.push(`\n${theme.heading('全局 package 结果')}`)
    // eslint-disable-next-line nlab/nested_complexity
    lines.push(...input.globalPackageResults!.map(result => `  - ${packageResultLine(result, input.cleanupResult, providerState, theme)}`))
  }
  if (input.protoDetected)
    lines.push(`  - ${theme.warning(PROTO_RETENTION_NOTICE)}`)
  if (input.outcome.ok)
    lines.push(shellActivationLine(input.shell, theme))
  else
    lines.push(...failureSummaryLines(input, theme))
  return lines.join('\n')
}
