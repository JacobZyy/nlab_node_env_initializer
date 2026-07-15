import type { AggressiveRuntime } from '../src/lib/plans/aggressive-execution'
import type { EnvironmentSnapshot, StepResult } from '../src/types'

import { describe, expect, it, vi } from 'vitest'

import { buildAggressiveExecutionPlan } from '../src/lib/plans/aggressive-execution'
import { executePlan, validateExecutionPlan } from '../src/lib/transaction/plan'

const snapshot: EnvironmentSnapshot = {
  platform: { os: 'linux', arch: 'x64' },
  shells: [],
  pathEntries: [],
  managers: [],
  baselineNodes: [],
  tools: [],
  projectDeclarations: {},
  network: { state: 'ready', proxyUsed: false }
}

function runtime(fail?: keyof AggressiveRuntime): AggressiveRuntime {
  const operation = (name: keyof AggressiveRuntime) => vi.fn(async (): Promise<StepResult> => ({ ok: name !== fail, message: name === fail ? 'injected' : undefined }))
  return {
    backup: operation('backup'),
    restoreBackup: operation('restoreBackup'),
    installVitePlus: operation('installVitePlus'),
    rollbackVitePlus: operation('rollbackVitePlus'),
    bootstrapDefaults: operation('bootstrapDefaults'),
    configureProject: operation('configureProject'),
    installToolchains: operation('installToolchains'),
    migrateGlobals: operation('migrateGlobals'),
    cutoverShell: operation('cutoverShell'),
    restoreShell: operation('restoreShell'),
    verify: operation('verify'),
    cleanup: vi.fn(async (): Promise<StepResult> => ({ ok: fail !== 'cleanup', message: fail === 'cleanup' ? 'injected' : undefined }))
  }
}

const preview = {
  defaultPolicy: 'upstream' as const,
  manifest: { schemaVersion: 1, candidates: [], notAttempted: [] },
  references: [],
  cleanupTargets: [{ manager: 'nvm' as const, kinds: ['launcher' as const], path: '/home/.nvm' }],
  projectDeclarationAction: 'no-nvmrc' as const,
  protoDetected: true
}

function plan(rt: AggressiveRuntime) {
  return buildAggressiveExecutionPlan({
    snapshot,
    choices: { mode: 'aggressive', cleanupOldEnv: true },
    preview,
    assets: [],
    runtime: rt
  })
}

describe('aggressive execution plan', () => {
  it('orders bootstrap, migration, fresh-shell verification, then cleanup', () => {
    const result = plan(runtime())
    expect(() => validateExecutionPlan(result)).not.toThrow()
    expect(result.steps.map(step => step.id)).toEqual([
      'backup-old-environment',
      'install-vite-plus',
      'bootstrap-vite-plus-defaults',
      'migrate-project-node-declaration',
      'install-vite-plus-toolchains',
      'migrate-global-cli',
      'cutover-vite-plus-shell',
      'verify-aggressive-toolchain',
      'cleanup-old-environment'
    ])
    expect(result.steps.at(-1)).toMatchObject({ destructive: true })
  })

  it('requires explicit cleanup authorization', () => {
    expect(() => buildAggressiveExecutionPlan({
      snapshot,
      choices: { mode: 'aggressive', cleanupOldEnv: false },
      preview,
      assets: [],
      runtime: runtime()
    })).toThrow('cleanup authorization')
  })

  it('rolls back Vite+ and the backup after install failure', async () => {
    const outcome = await executePlan(plan(runtime('installVitePlus')), { env: {}, snapshot })
    expect(outcome).toMatchObject({ ok: false, failedStep: 'install-vite-plus' })
    expect(outcome.rolledBack.map(item => item.id)).toEqual(['install-vite-plus', 'backup-old-environment'])
  })
})
