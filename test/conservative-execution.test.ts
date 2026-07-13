import type { ConservativeRuntime } from '../src/lib/plans/conservative-execution'
import type { EnvironmentSnapshot, StepResult } from '../src/types'

import { describe, expect, it, vi } from 'vitest'

import { buildConservativeExecutionPlan } from '../src/lib/plans/conservative-execution'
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

function runtime(failOperation?: keyof ConservativeRuntime): ConservativeRuntime {
  const operation = (name: keyof ConservativeRuntime) => vi.fn(async (): Promise<StepResult> => ({ ok: name !== failOperation, message: name === failOperation ? 'injected failure' : undefined }))
  return {
    prefetch: operation('prefetch'),
    backup: operation('backup'),
    restoreBackup: operation('restoreBackup'),
    installManager: operation('installManager'),
    installNode: operation('installNode'),
    installPnpm: operation('installPnpm'),
    configureDefault: operation('configureDefault'),
    configureNrm: operation('configureNrm'),
    configureShell: operation('configureShell'),
    verify: operation('verify')
  }
}

function build(rt: ConservativeRuntime) {
  return buildConservativeExecutionPlan({
    snapshot,
    choices: { mode: 'conservative', cleanupOldEnv: false },
    preview: {
      manager: 'fnm',
      installManager: true,
      defaultNode: '24.15.0',
      preserveDefault: false,
      nrmProvider: 'node',
      pairs: [
        { node: '14.21.3', pnpm: '7.4.1', legacy: true, installed: false, pnpmProvider: 'npm-global' },
        { node: '24.15.0', pnpm: '10.12.4', legacy: false, installed: true, pnpmProvider: 'corepack' }
      ]
    },
    assets: [],
    runtime: rt
  })
}

describe('conservative execution plan', () => {
  it('orders gate, backup, exact installs, config, and fresh-shell verification', () => {
    const plan = build(runtime())
    expect(() => validateExecutionPlan(plan)).not.toThrow()
    expect(plan.steps.map(step => step.id)).toEqual([
      'prefetch-assets',
      'backup-shell',
      'install-fnm',
      'install-node-14.21.3',
      'install-pnpm-14.21.3',
      'install-pnpm-24.15.0',
      'configure-default',
      'configure-nrm',
      'configure-shell',
      'verify-fresh-shell'
    ])
  })

  it('rolls shell backup back when verification fails', async () => {
    const rt = runtime('verify')
    const outcome = await executePlan(build(rt), { env: {}, snapshot })
    expect(outcome).toMatchObject({ ok: false, failedStep: 'verify-fresh-shell' })
    expect(rt.restoreBackup).toHaveBeenCalled()
  })
})
