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
    prefetch: operation('prefetch'),
    backup: operation('backup'),
    restoreBackup: operation('restoreBackup'),
    detachCorepack: operation('detachCorepack'),
    restoreCorepack: operation('restoreCorepack'),
    detachManagers: operation('detachManagers'),
    restoreManagers: operation('restoreManagers'),
    installVitePlus: operation('installVitePlus'),
    rollbackVitePlus: operation('rollbackVitePlus'),
    configureProject: operation('configureProject'),
    installToolchains: operation('installToolchains'),
    migrateGlobals: operation('migrateGlobals'),
    enableVitePlus: operation('enableVitePlus'),
    verify: operation('verify'),
    cleanup: operation('cleanup')
  }
}

function plan(rt: AggressiveRuntime, cleanupOldEnv = false) {
  return buildAggressiveExecutionPlan({
    snapshot,
    choices: { mode: 'aggressive', globalProvider: 'vite-plus', cleanupOldEnv },
    preview: {
      vitePlusVersion: '0.2.4',
      currentNode: '26.5.0',
      defaultNode: '26.5.0',
      preserveDefault: false,
      globalProvider: 'vite-plus',
      nrmInitiallyPresent: false,
      manifest: { schemaVersion: 1, packages: [], exceptions: [], binConflicts: {} },
      references: [],
      oldManagerPaths: ['/home/.nvm'],
      legacyProtoPaths: ['/home/.proto']
    },
    assets: [],
    runtime: rt
  })
}

describe('aggressive execution plan', () => {
  it('orders prefetch before detach and keeps cleanup separately authorized', () => {
    const withoutCleanup = plan(runtime())
    expect(() => validateExecutionPlan(withoutCleanup)).not.toThrow()
    expect(withoutCleanup.steps.some(step => step.phase === 'cleanup')).toBe(false)
    const withCleanup = plan(runtime(), true)
    expect(() => validateExecutionPlan(withCleanup)).not.toThrow()
    expect(withCleanup.steps.at(-1)).toMatchObject({ id: 'cleanup-old-managers', destructive: true })
  })

  it('restores managers, Corepack, and backup after Vite+ failure', async () => {
    const rt = runtime('installVitePlus')
    const outcome = await executePlan(plan(rt), { env: {}, snapshot })
    expect(outcome).toMatchObject({ ok: false, failedStep: 'install-vite-plus' })
    expect(outcome.rolledBack.map(item => item.id)).toEqual(['install-vite-plus', 'detach-old-managers', 'detach-corepack', 'backup-old-environment'])
  })
})
