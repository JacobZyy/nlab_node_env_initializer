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
      description: 'Prefetch and verify every aggressive-plan asset',
      destructive: false,
      execute: ctx => input.runtime.prefetch(input.assets, ctx)
    },
    {
      id: 'backup-old-environment',
      phase: 'backup',
      description: 'Backup shell, Corepack, proto config, and migration manifest',
      destructive: false,
      execute: input.runtime.backup,
      rollback
    },
    {
      id: 'detach-corepack',
      phase: 'detach',
      description: 'Disable old pnpm/pnpx Corepack shims',
      destructive: false,
      execute: input.runtime.detachCorepack,
      rollback: input.runtime.restoreCorepack
    },
    {
      id: 'detach-old-managers',
      phase: 'detach',
      description: 'Detach nvm/fnm initialization while retaining data directories',
      destructive: false,
      execute: input.runtime.detachManagers,
      rollback: input.runtime.restoreManagers
    },
    {
      id: 'install-proto',
      phase: 'install',
      description: `Install locked proto ${input.preview.protoVersion}`,
      destructive: false,
      execute: input.runtime.installProto,
      rollback: input.runtime.rollbackProto
    },
    {
      id: 'configure-proto-bootstrap',
      phase: 'configure',
      description: 'Configure proto with auto-install disabled',
      destructive: false,
      execute: input.runtime.configureProtoBootstrap
    },
    {
      id: 'install-proto-toolchains',
      phase: 'configure',
      description: 'Install baseline Node/pnpm and resolved Current',
      destructive: false,
      execute: input.runtime.installToolchains
    },
    {
      id: 'migrate-global-cli',
      phase: 'configure',
      description: `Migrate global CLI through ${input.preview.globalProvider}`,
      destructive: false,
      execute: ctx => input.runtime.migrateGlobals(input.preview.globalProvider, ctx)
    },
    {
      id: 'enable-proto',
      phase: 'configure',
      description: 'Enable proto auto-install and authoritative shell PATH',
      destructive: false,
      execute: input.runtime.enableProto
    },
    {
      id: 'verify-aggressive-toolchain',
      phase: 'verify',
      description: 'Verify proto toolchains, shims, global runtime, and fresh shells',
      destructive: false,
      execute: input.runtime.verify
    },
    ...(input.choices.cleanupOldEnv
      ? [{
          id: 'cleanup-old-managers',
          phase: 'cleanup' as const,
          description: 'Delete separately-authorized old manager directories',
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
