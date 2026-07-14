import type {
  AggressivePlanPreview,
  AssetRequirement,
  EnvironmentSnapshot,
  ExecutionContext,
  ExecutionPlan,
  StepResult,
  UserChoices
} from '../../types'

import { TOOLCHAIN_MATRIX } from '../../constants'
import { snapshotHash } from '../snapshot'

export interface AggressiveRuntime {
  prefetch: (assets: readonly AssetRequirement[], ctx: ExecutionContext) => Promise<StepResult>
  backup: (ctx: ExecutionContext) => Promise<StepResult>
  restoreBackup: (ctx: ExecutionContext) => Promise<StepResult>
  detachCorepack: (ctx: ExecutionContext) => Promise<StepResult>
  restoreCorepack: (ctx: ExecutionContext) => Promise<StepResult>
  detachManagers: (ctx: ExecutionContext) => Promise<StepResult>
  restoreManagers: (ctx: ExecutionContext) => Promise<StepResult>
  installProto: (ctx: ExecutionContext) => Promise<StepResult>
  rollbackProto: (ctx: ExecutionContext) => Promise<StepResult>
  configureProtoBootstrap: (ctx: ExecutionContext) => Promise<StepResult>
  installToolchains: (ctx: ExecutionContext) => Promise<StepResult>
  migrateGlobals: (provider: 'bun' | 'proto', ctx: ExecutionContext) => Promise<StepResult>
  enableProto: (ctx: ExecutionContext) => Promise<StepResult>
  verify: (ctx: ExecutionContext) => Promise<StepResult>
  cleanup: (paths: readonly string[], ctx: ExecutionContext) => Promise<StepResult>
}

export function buildAggressiveExecutionPlan(input: {
  snapshot: EnvironmentSnapshot
  choices: UserChoices
  preview: AggressivePlanPreview
  assets: AssetRequirement[]
  runtime: AggressiveRuntime
}): ExecutionPlan {
  if (input.choices.mode !== 'aggressive')
    throw new Error('aggressive execution requires aggressive choices')
  const rollback = input.runtime.restoreBackup
  const steps: ExecutionPlan['steps'] = [
    {
      id: 'prefetch-assets',
      phase: 'prefetch',
      description: '下载并校验激进方案全部必需资产',
      destructive: false,
      execute: ctx => input.runtime.prefetch(input.assets, ctx)
    },
    {
      id: 'backup-old-environment',
      phase: 'backup',
      description: '备份 shell、Corepack、proto 配置与迁移清单',
      destructive: false,
      execute: input.runtime.backup,
      rollback
    },
    {
      id: 'detach-corepack',
      phase: 'detach',
      description: '停用旧 Node 中接管 pnpm/pnpx 的 Corepack shim',
      destructive: false,
      execute: input.runtime.detachCorepack,
      rollback: input.runtime.restoreCorepack
    },
    {
      id: 'detach-old-managers',
      phase: 'detach',
      description: '停用 nvm/fnm 初始化与 PATH，暂时保留旧目录',
      destructive: false,
      execute: input.runtime.detachManagers,
      rollback: input.runtime.restoreManagers
    },
    {
      id: 'install-proto',
      phase: 'install',
      description: `安装锁定版本 proto ${input.preview.protoVersion}`,
      destructive: false,
      execute: input.runtime.installProto,
      rollback: input.runtime.rollbackProto
    },
    {
      id: 'configure-proto-bootstrap',
      phase: 'configure',
      description: '配置 proto（首次生成 shim 前关闭 auto-install）',
      destructive: false,
      execute: input.runtime.configureProtoBootstrap
    },
    {
      id: 'install-proto-toolchains',
      phase: 'configure',
      description: '安装五组基线 Node/pnpm 与已解析的 Current Node',
      destructive: false,
      execute: input.runtime.installToolchains
    },
    {
      id: 'migrate-global-cli',
      phase: 'configure',
      description: `通过 ${input.preview.globalProvider} 迁移全局 CLI`,
      destructive: false,
      execute: ctx => input.runtime.migrateGlobals(input.preview.globalProvider, ctx)
    },
    {
      id: 'enable-proto',
      phase: 'configure',
      description: '启用 proto auto-install 与权威 shell PATH',
      destructive: false,
      execute: input.runtime.enableProto
    },
    {
      id: 'verify-aggressive-toolchain',
      phase: 'verify',
      description: '验证 proto 工具链、shim、全局 runtime 与全新 shell',
      destructive: false,
      execute: input.runtime.verify
    },
    ...(input.choices.cleanupOldEnv
      ? [{
          id: 'cleanup-old-managers',
          phase: 'cleanup' as const,
          description: '删除已单独授权的旧 manager 目录',
          destructive: true,
          execute: (ctx: ExecutionContext) => input.runtime.cleanup(input.preview.oldManagerPaths, ctx)
        }]
      : [])
  ]
  return {
    mode: 'aggressive',
    snapshotId: snapshotHash(input.snapshot),
    choices: input.choices,
    assets: input.assets,
    steps,
    expected: { toolchains: [...TOOLCHAIN_MATRIX], defaultNode: input.preview.defaultNode }
  }
}
