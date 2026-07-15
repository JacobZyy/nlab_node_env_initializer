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
  backup: (ctx: ExecutionContext) => Promise<StepResult>
  restoreBackup: (ctx: ExecutionContext) => Promise<StepResult>
  installVitePlus: (ctx: ExecutionContext) => Promise<StepResult>
  rollbackVitePlus: (ctx: ExecutionContext) => Promise<StepResult>
  bootstrapDefaults: (ctx: ExecutionContext) => Promise<StepResult>
  configureProject: (ctx: ExecutionContext) => Promise<StepResult>
  installToolchains: (ctx: ExecutionContext) => Promise<StepResult>
  migrateGlobals: (ctx: ExecutionContext) => Promise<StepResult>
  cutoverShell: (ctx: ExecutionContext) => Promise<StepResult>
  restoreShell: (ctx: ExecutionContext) => Promise<StepResult>
  verify: (ctx: ExecutionContext) => Promise<StepResult>
  cleanup: (paths: readonly string[], bunPackages: readonly string[], ctx: ExecutionContext) => Promise<StepResult>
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
  if (!input.choices.cleanupOldEnv)
    throw new Error('aggressive execution requires cleanup authorization')
  const rollback = input.runtime.restoreBackup
  const steps: ExecutionPlan['steps'] = [
    {
      id: 'backup-old-environment',
      phase: 'backup',
      description: '备份 shell、Vite+ 入口、nrm 配置与迁移清单',
      destructive: false,
      execute: input.runtime.backup,
      rollback
    },
    {
      id: 'install-vite-plus',
      phase: 'install',
      description: '复用有效 Vite+；缺失或损坏时调用上游默认 installer',
      destructive: false,
      execute: input.runtime.installVitePlus,
      rollback: input.runtime.rollbackVitePlus
    },
    {
      id: 'bootstrap-vite-plus-defaults',
      phase: 'install',
      description: '安装并验证 Vite+ default Node、default pnpm 与 nrm',
      destructive: false,
      execute: input.runtime.bootstrapDefaults
    },
    {
      id: 'migrate-project-node-declaration',
      phase: 'configure',
      description: '窄迁移当前项目 .nvmrc → .node-version',
      destructive: false,
      execute: input.runtime.configureProject
    },
    {
      id: 'install-vite-plus-toolchains',
      phase: 'configure',
      description: '安装并验证五组目标 Node/pnpm',
      destructive: false,
      execute: input.runtime.installToolchains
    },
    {
      id: 'migrate-global-cli',
      phase: 'configure',
      description: '迁移并验证当前 npm/Bun global CLI 到 Vite+',
      destructive: false,
      execute: input.runtime.migrateGlobals
    },
    {
      id: 'cutover-vite-plus-shell',
      phase: 'configure',
      description: '原子停用 nvm/fnm 初始化并切换 Vite+ 权威 PATH',
      destructive: false,
      execute: input.runtime.cutoverShell,
      rollback: input.runtime.restoreShell
    },
    {
      id: 'verify-aggressive-toolchain',
      phase: 'verify',
      description: '验证 Vite+ 工具链、shim、全局 runtime 与全新 shell',
      destructive: false,
      execute: input.runtime.verify
    },
    {
      id: 'cleanup-old-environment',
      phase: 'cleanup',
      description: '删除已授权的旧 manager 目录与已验证 Bun globals',
      destructive: true,
      execute: (ctx: ExecutionContext) => input.runtime.cleanup(input.preview.oldManagerPaths, input.preview.bunGlobalCleanup, ctx)
    }
  ]
  return {
    mode: 'aggressive',
    snapshotId: snapshotHash(input.snapshot),
    choices: input.choices,
    assets: input.assets,
    steps,
    expected: { toolchains: [...TOOLCHAIN_MATRIX] }
  }
}
