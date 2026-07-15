import type {
  AggressiveObservedVersions,
  AggressivePlanPreview,
  ConservativePlanPreview,
  EnvironmentSnapshot,
  ExecutionOutcome,
  ExecutionPlan,
  StepResult
} from '../types'
import type { TerminalTheme } from './terminal-theme'

import { terminalErrorTheme, terminalTheme } from './terminal-theme'

export const PROTO_RETENTION_NOTICE = '检测到 ~/.proto，本工具不会修改或删除该目录；确认不再使用后请自行清理。'

function section(title: string, lines: readonly string[], theme: TerminalTheme): string[] {
  return [`\n${theme.heading(title)}`, ...lines.map(line => `  ${theme.muted('-')} ${line}`)]
}

function assetSummary(plan: ExecutionPlan, theme: TerminalTheme): string {
  const consumers = [...new Set(plan.assets.map(asset => asset.consumer))]
  return `${theme.value(String(plan.assets.length))} 项（consumer: ${theme.accent(consumers.join(', ') || 'none')}）`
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
      `资产门禁: ${assetSummary(plan, theme)}`
    ], theme),
    ...section('Node / pnpm 组合', pairs, theme),
    ...section('确认后按顺序执行', stepLines(plan, theme), theme),
    `\n${theme.muted('执行前不会修改 shell、manager、Corepack 或用户目录。')}`
  ].join('\n')
}

export function formatAggressivePreview(preview: AggressivePlanPreview, plan: ExecutionPlan, theme: TerminalTheme = terminalTheme): string {
  const packages = preview.manifest.packages.map(pkg => `${theme.value(`${pkg.name}@${pkg.version}`)}（来自 ${theme.accent(pkg.manager)}）`)
  const exceptions = preview.manifest.exceptions.map(item => theme.warning(`${item.package.name}@${item.package.version}: ${item.reason}`))
  const references = preview.references.filter(item => !item.autoReplace).map(item => `${theme.path(`${item.file}:${String(item.line)}`)}（${item.kind}，仅报告）`)
  const pairs = plan.expected.toolchains.map(pair => `Node ${theme.value(pair.node)} + pnpm ${theme.value(pair.pnpm)}`)
  return [
    theme.heading('即将执行：激进方案'),
    ...section('目标状态', [
      'Vite+: 复用有效安装；缺失或损坏时调用官方 installer，不指定版本，初始化 npm registry 使用 taobao',
      'default Node / pnpm / nrm: 使用 Vite+ 上游默认，不指定版本或 alias',
      'package 下载源: 全流程使用 taobao；nrm source 配置策略不变',
      'global CLI provider: Vite+',
      `资产门禁: ${assetSummary(plan, theme)}`
    ], theme),
    ...section('Node / pnpm 目标组合', pairs, theme),
    ...section('旧环境影响', [
      'bootstrap、目标组合、global CLI 全部验证后才切换 shell PATH；旧 Corepack 不修改',
      preview.oldManagerPaths.length > 0 ? `验证 fresh shell 后删除旧目录: ${preview.oldManagerPaths.map(theme.path).join(', ')}` : '未检测到可删除的旧 manager 目录',
      preview.bunGlobalCleanup.length > 0 ? `Bun runtime 保留；验证后移除 Bun globals: ${preview.bunGlobalCleanup.map(theme.value).join(', ')}` : 'Bun runtime 保留；无待移除 Bun globals',
      ...(preview.protoDetected ? [theme.warning(PROTO_RETENTION_NOTICE)] : []),
      'cleanup 前失败恢复可逆配置；cleanup 失败逐项报告且退出非零'
    ], theme),
    ...section('迁移的全局 CLI', packages.length > 0 ? packages : ['无'], theme),
    ...section('跳过或需人工处理', [...exceptions, ...references].length > 0 ? [...exceptions, ...references] : ['无'], theme),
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

export function formatEnvironmentSnapshot(snapshot: EnvironmentSnapshot, theme: TerminalTheme = terminalTheme): string[] {
  const managers = snapshot.managers
    .filter(item => item.exists)
    .map(item => `${item.name}${item.defaultVersion ? `(default=${item.defaultVersion})` : ''}`)
    .join(', ') || 'none'
  const baseline = snapshot.baselineNodes
    .map(item => `${item.manager}:node@${item.version}/pnpm@${item.pnpm?.version ?? 'missing'}(${item.corepack})`)
    .join(', ') || 'none'
  const tools = snapshot.tools
    .filter(item => item.exists)
    .map(item => `${item.name}@${item.version ?? 'unknown'}=${item.path ?? 'unknown'}`)
    .join(', ') || 'none'
  const lines = [
    snapshotLine('环境', theme.value(`${snapshot.platform.os}/${snapshot.platform.arch} shell=${snapshot.shells.map(item => item.shell).join(',') || 'unknown'}`), theme),
    snapshotLine('manager', theme.value(managers), theme),
    snapshotLine('baseline', theme.value(baseline), theme),
    snapshotLine('tools', theme.value(tools), theme),
    snapshotLine('PATH', theme.path(snapshot.pathEntries.map(item => item.path).join(':') || 'empty'), theme)
  ]
  if (snapshot.environment) {
    const values = Object.entries(snapshot.environment).filter((entry): entry is [string, string] => Boolean(entry[1]))
    lines.push(snapshotLine('配置', theme.value(values.map(([key, value]) => `${key}=${value}`).join(', ') || 'none'), theme))
  }
  const declarations = Object.entries(snapshot.projectDeclarations).filter((entry): entry is [string, string] => Boolean(entry[1]))
  lines.push(snapshotLine('项目声明', theme.value(declarations.map(([key, value]) => `${key}=${value}`).join(', ') || 'none'), theme))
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
  protoDetected?: boolean
}

function executionStatus(input: ExecutionSummaryInput): '完成' | '部分完成' | '失败' {
  if (!input.outcome.ok)
    return '失败'
  if (input.cleanupState && input.cleanupState !== 'cleaned')
    return '部分完成'
  return '完成'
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
  const rollback = input.outcome.rolledBack.every(item => item.result.ok) ? theme.success('已完成') : theme.warning('需要人工检查')
  return [
    `  - 失败步骤: ${theme.error(failedDescription ?? input.outcome.failedStep ?? 'unknown')}`,
    `  - 原因: ${theme.error(input.outcome.error ?? 'unknown')}`,
    `  - rollback: ${rollback}`
  ]
}

export function formatExecutionSummary(input: ExecutionSummaryInput, theme: TerminalTheme = terminalTheme): string {
  const status = executionStatus(input)
  const lines = [
    `\n${theme.heading('执行结果')}：${styledExecutionStatus(status, theme)}`,
    `  - 方案: ${input.plan.mode === 'aggressive' ? '激进' : '保守'}`,
    `  - 已完成步骤: ${theme.value(`${String(input.outcome.completed.length)}/${String(input.plan.steps.length)}`)}`,
    `  - journal: ${theme.path(input.journalPath)}`,
    `  - backup: ${theme.path(input.backupDir)}`
  ]
  if (input.cleanupState)
    lines.push(`  - 旧环境: ${input.cleanupState}`)
  const versionsLine = observedVersionsLine(input.observedVersions, theme)
  if (versionsLine)
    lines.push(versionsLine)
  if (input.protoDetected)
    lines.push(`  - ${theme.warning(PROTO_RETENTION_NOTICE)}`)
  if (input.outcome.ok)
    lines.push(shellActivationLine(input.shell, theme))
  else
    lines.push(...failureSummaryLines(input, theme))
  return lines.join('\n')
}
