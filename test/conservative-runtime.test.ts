import type { ManagerCommandRunner } from '../src/lib/managers/adapter'
import type { ConservativePlanPreview, EnvironmentSnapshot } from '../src/types'

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { buildConservativeExecutionPlan } from '../src/lib/plans/conservative-execution'
import { createConservativeRuntime } from '../src/lib/plans/conservative-runtime'
import { executePlan } from '../src/lib/transaction/plan'

function fixture() {
  const home = join(tmpdir(), `nlab-conservative-runtime-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  mkdirSync(home)
  const rcfile = join(home, '.zshrc')
  writeFileSync(rcfile, '# untouched\n')
  const snapshot: EnvironmentSnapshot = {
    platform: { os: 'linux', arch: 'x64' },
    shells: [{ shell: 'zsh', rcFiles: [rcfile], managedHook: false }],
    pathEntries: [],
    managers: [{ name: 'fnm', exists: true, path: '/fake/fnm' }],
    baselineNodes: [],
    tools: [],
    projectDeclarations: {},
    network: { state: 'ready', proxyUsed: false }
  }
  const preview: ConservativePlanPreview = {
    manager: 'fnm',
    installManager: false,
    defaultNode: '24.15.0',
    preserveDefault: true,
    nrmProvider: 'node',
    pairs: []
  }
  return { home, rcfile, snapshot, preview }
}

describe('conservative runtime safety boundary', () => {
  it('stops at the asset gate before backup or shell mutation', async () => {
    const input = fixture()
    const backupDir = join(input.home, 'backup')
    const choices = { mode: 'conservative' as const, cleanupOldEnv: false }
    const assets = [{
      id: 'unverified-consumer',
      required: true,
      consumer: 'vite-plus' as const,
      source: 'package-registry' as const,
      url: 'https://example.invalid/vite-plus'
    }]
    const runtime = createConservativeRuntime({
      ...input,
      cacheDir: join(input.home, 'cache'),
      stageDir: join(input.home, 'stage'),
      backupDir,
      env: {}
    })
    const plan = buildConservativeExecutionPlan({ snapshot: input.snapshot, choices, preview: input.preview, assets, runtime })
    const outcome = await executePlan(plan, { env: {}, snapshot: input.snapshot })
    expect(outcome).toMatchObject({ ok: false, failedStep: 'prefetch-assets' })
    expect(existsSync(backupDir)).toBe(false)
    expect(readFileSync(input.rcfile, 'utf8')).toBe('# untouched\n')
  })

  it('sources the managed rcfile in a fresh shell during verification', async () => {
    const input = fixture()
    const runner: ManagerCommandRunner = vi.fn(() => ({ stdout: '', stderr: '', exitCode: 0 }))
    const choices = { mode: 'conservative' as const, cleanupOldEnv: false }
    const runtime = createConservativeRuntime({
      ...input,
      cacheDir: join(input.home, 'cache'),
      stageDir: join(input.home, 'stage'),
      backupDir: join(input.home, 'backup'),
      env: { HOME: input.home },
      runner
    })
    const plan = buildConservativeExecutionPlan({ snapshot: input.snapshot, choices, preview: input.preview, assets: [], runtime })
    expect((await executePlan(plan, { env: {}, snapshot: input.snapshot })).ok).toBe(true)
    expect(runner).toHaveBeenCalledWith('zsh', ['-df', '-c', expect.stringContaining('source "$NLAB_RCFILE"')], expect.objectContaining({
      env: expect.objectContaining({ NLAB_RCFILE: input.rcfile, NLAB_MANAGER: 'fnm' })
    }))
  })
})
