import type {
  AggressivePlanPreview,
  AggressiveObservedVersions,
  ConservativePlanPreview,
  EnvironmentSnapshot,
  ExecutionOutcome,
  ExecutionPlan,
  StepResult
} from '../types'

export const PROTO_RETENTION_NOTICE = '检测到 ~/.proto，本工具不会修改或删除该目录；确认不再使用后请自行清理。'

function section(title: string, lines: readonly string[]): string[] {
  return [`\n${title}`, ...lines.map(line => `  - ${line}`)]
}

function assetSummary(plan: ExecutionPlan): string {
  const consumers = [...new Set(plan.assets.map(asset => asset.consumer))]
  return `${plan.assets.length} 项（consumer: ${consumers.join(', ') || 'none'}）`
}

function stepLines(plan: ExecutionPlan): string[] {
  return plan.steps.map((step, index) => `${index + 1}. [${step.phase}] ${step.description}`)
}

export function formatConservativePreview(preview: ConservativePlanPreview, plan: ExecutionPlan): string {
  const pairs = preview.pairs.map(pair => `Node ${pair.node} + pnpm ${pair.pnpm}（${pair.pnpmProvider}，${pair.installed ? '复用 Node' : '安装 Node'}）`)
  return [
    '即将执行：保守方案',
    ...section('工具链策略', [
      `manager: ${preview.manager}${preview.installManager ? '（将安装）' : '（复用）'}`,
      `default Node: ${preview.defaultNode}${preview.preserveDefault ? '（保留已有值）' : '（将设置）'}`,
      `nrm provider: ${preview.nrmProvider}`,
      `资产门禁: ${assetSummary(plan)}`
    ]),
    ...section('Node / pnpm 组合', pairs),
    ...section('确认后按顺序执行', stepLines(plan)),
    '\n执行前不会修改 shell、manager、Corepack 或用户目录。'
  ].join('\n')
}

export function formatAggressivePreview(preview: AggressivePlanPreview, plan: ExecutionPlan): string {
  const packages = preview.manifest.packages.map(pkg => `${pkg.name}@${pkg.version}（来自 ${pkg.manager}）`)
  const exceptions = preview.manifest.exceptions.map(item => `${item.package.name}@${item.package.version}: ${item.reason}`)
  const references = preview.references.filter(item => !item.autoReplace).map(item => `${item.file}:${item.line}（${item.kind}，仅报告）`)
  const pairs = plan.expected.toolchains.map(pair => `Node ${pair.node} + pnpm ${pair.pnpm}`)
  return [
    '即将执行：激进方案',
    ...section('目标状态', [
      'Vite+: 复用有效安装；缺失或损坏时调用官方 installer，不指定版本，初始化 npm registry 使用 taobao',
      'default Node / pnpm / nrm: 使用 Vite+ 上游默认，不指定版本或 alias',
      'package 下载源: 全流程使用 taobao；nrm source 配置策略不变',
      'global CLI provider: Vite+',
      `资产门禁: ${assetSummary(plan)}`
    ]),
    ...section('Node / pnpm 目标组合', pairs),
    ...section('旧环境影响', [
      'bootstrap、目标组合、global CLI 全部验证后才切换 shell PATH；旧 Corepack 不修改',
      preview.oldManagerPaths.length > 0 ? `验证 fresh shell 后删除旧目录: ${preview.oldManagerPaths.join(', ')}` : '未检测到可删除的旧 manager 目录',
      preview.bunGlobalCleanup.length > 0 ? `Bun runtime 保留；验证后移除 Bun globals: ${preview.bunGlobalCleanup.join(', ')}` : 'Bun runtime 保留；无待移除 Bun globals',
      ...(preview.protoDetected ? [PROTO_RETENTION_NOTICE] : []),
      'cleanup 前失败恢复可逆配置；cleanup 失败逐项报告且退出非零'
    ]),
    ...section('迁移的全局 CLI', packages.length > 0 ? packages : ['无']),
    ...section('跳过或需人工处理', [...exceptions, ...references].length > 0 ? [...exceptions, ...references] : ['无']),
    ...section('确认后按顺序执行', stepLines(plan)),
    '\n确认后才会创建 execution journal 并开始环境修改。'
  ].join('\n')
}

export function formatStepStarted(description: string): string {
  return `开始：${description}`
}

export function formatStepCompleted(description: string, result: StepResult): string {
  return `完成：${description}${result.message ? `：${result.message}` : ''}`
}

export function formatStepFailed(description: string, error: string): string {
  return `失败：${description}：${error}`
}

export function formatRollback(description: string, result?: StepResult): string {
  if (!result)
    return `回滚：正在恢复 ${description}`
  return `回滚${result.ok ? '完成' : '失败'}：${description}${result.message ? `：${result.message}` : ''}`
}

function shellActivationLine(shell: EnvironmentSnapshot['shells'][number]['shell'] | undefined): string {
  if (shell === 'fish')
    return '  - 当前终端生效: source ~/.config/fish/config.fish（或重开终端）'
  if (shell === 'zsh')
    return '  - 当前终端生效: source ~/.zshrc（或重开终端）'
  if (shell === 'bash')
    return '  - 当前终端生效: source ~/.bashrc（或重开终端）'
  return '  - 当前终端生效: 重开终端'
}

export function formatExecutionSummary(input: {
  plan: ExecutionPlan
  outcome: ExecutionOutcome
  backupDir: string
  journalPath: string
  cleanupState?: string
  shell?: EnvironmentSnapshot['shells'][number]['shell']
  observedVersions?: AggressiveObservedVersions
  protoDetected?: boolean
}): string {
  const failedDescription = input.plan.steps.find(step => step.id === input.outcome.failedStep)?.description
  const status = !input.outcome.ok
    ? '失败'
    : input.cleanupState && input.cleanupState !== 'cleaned'
      ? '部分完成'
      : '完成'
  const lines = [
    `\n执行结果：${status}`,
    `  - 方案: ${input.plan.mode === 'aggressive' ? '激进' : '保守'}`,
    `  - 已完成步骤: ${input.outcome.completed.length}/${input.plan.steps.length}`,
    `  - journal: ${input.journalPath}`,
    `  - backup: ${input.backupDir}`
  ]
  if (input.cleanupState)
    lines.push(`  - 旧环境: ${input.cleanupState}`)
  if (input.observedVersions) {
    const observed = Object.entries(input.observedVersions).filter((entry): entry is [string, string] => Boolean(entry[1]))
    if (observed.length > 0)
      lines.push(`  - 实际版本: ${observed.map(([name, version]) => `${name}=${version}`).join(', ')}`)
  }
  if (input.protoDetected)
    lines.push(`  - ${PROTO_RETENTION_NOTICE}`)
  if (input.outcome.ok)
    lines.push(shellActivationLine(input.shell))
  if (!input.outcome.ok) {
    lines.push(`  - 失败步骤: ${failedDescription ?? input.outcome.failedStep ?? 'unknown'}`)
    lines.push(`  - 原因: ${input.outcome.error ?? 'unknown'}`)
    lines.push(`  - rollback: ${input.outcome.rolledBack.every(item => item.result.ok) ? '已完成' : '需要人工检查'}`)
  }
  return lines.join('\n')
}
