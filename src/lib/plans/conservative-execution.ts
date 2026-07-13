import type {
  AssetRequirement,
  ConservativePlanPreview,
  EnvironmentSnapshot,
  ExecutionContext,
  ExecutionPlan,
  StepResult,
  UserChoices
} from '../../types'

import { TOOLCHAIN_MATRIX } from '../../constants'
import { snapshotHash } from '../snapshot'

export interface ConservativeRuntime {
  prefetch: (assets: readonly AssetRequirement[], ctx: ExecutionContext) => Promise<StepResult>
  backup: (ctx: ExecutionContext) => Promise<StepResult>
  restoreBackup: (ctx: ExecutionContext) => Promise<StepResult>
  installManager: (preview: ConservativePlanPreview, ctx: ExecutionContext) => Promise<StepResult>
  installNode: (version: string, ctx: ExecutionContext) => Promise<StepResult>
  installPnpm: (node: string, pnpm: string, provider: 'corepack' | 'npm-global', ctx: ExecutionContext) => Promise<StepResult>
  configureDefault: (version: string, ctx: ExecutionContext) => Promise<StepResult>
  configureNrm: (provider: 'bun' | 'node', ctx: ExecutionContext) => Promise<StepResult>
  configureShell: (ctx: ExecutionContext) => Promise<StepResult>
  verify: (ctx: ExecutionContext) => Promise<StepResult>
}

export function buildConservativeExecutionPlan(input: {
  snapshot: EnvironmentSnapshot
  choices: UserChoices
  preview: ConservativePlanPreview
  assets: AssetRequirement[]
  runtime: ConservativeRuntime
}): ExecutionPlan {
  if (input.choices.mode !== 'conservative')
    throw new Error('conservative execution requires conservative choices')

  const installNodes = input.preview.pairs.filter(pair => !pair.installed)
  const steps: ExecutionPlan['steps'] = [
    {
      id: 'prefetch-assets',
      phase: 'prefetch',
      description: 'Prefetch and verify every required asset',
      destructive: false,
      execute: ctx => input.runtime.prefetch(input.assets, ctx)
    },
    {
      id: 'backup-shell',
      phase: 'backup',
      description: 'Backup shell configuration before mutation',
      destructive: false,
      execute: input.runtime.backup,
      rollback: input.runtime.restoreBackup
    },
    ...(input.preview.installManager
      ? [{
          id: 'install-fnm',
          phase: 'install' as const,
          description: 'Install locked fnm binary',
          destructive: false,
          execute: (ctx: ExecutionContext) => input.runtime.installManager(input.preview, ctx)
        }]
      : []),
    ...installNodes.map(pair => ({
      id: `install-node-${pair.node}`,
      phase: 'install' as const,
      description: `Install Node ${pair.node}`,
      destructive: false,
      execute: (ctx: ExecutionContext) => input.runtime.installNode(pair.node, ctx)
    })),
    ...input.preview.pairs.map(pair => ({
      id: `install-pnpm-${pair.node}`,
      phase: 'install' as const,
      description: `Install pnpm ${pair.pnpm} for Node ${pair.node} via ${pair.pnpmProvider}`,
      destructive: false,
      execute: (ctx: ExecutionContext) => input.runtime.installPnpm(pair.node, pair.pnpm, pair.pnpmProvider, ctx)
    })),
    ...(!input.preview.preserveDefault
      ? [{
          id: 'configure-default',
          phase: 'configure' as const,
          description: `Set initial default Node ${input.preview.defaultNode}`,
          destructive: false,
          execute: (ctx: ExecutionContext) => input.runtime.configureDefault(input.preview.defaultNode, ctx)
        }]
      : []),
    {
      id: 'configure-nrm',
      phase: 'configure',
      description: `Configure nrm via ${input.preview.nrmProvider}`,
      destructive: false,
      execute: ctx => input.runtime.configureNrm(input.preview.nrmProvider, ctx)
    },
    {
      id: 'configure-shell',
      phase: 'configure',
      description: 'Configure idempotent manager auto-switch hook',
      destructive: false,
      execute: input.runtime.configureShell
    },
    {
      id: 'verify-fresh-shell',
      phase: 'verify',
      description: 'Verify every toolchain pair and project switching in a fresh shell',
      destructive: false,
      execute: input.runtime.verify
    }
  ]

  return {
    mode: 'conservative',
    snapshotId: snapshotHash(input.snapshot),
    choices: input.choices,
    assets: input.assets,
    steps,
    expected: { toolchains: [...TOOLCHAIN_MATRIX], defaultNode: input.preview.defaultNode }
  }
}
