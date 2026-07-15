import type { EnvironmentSnapshot, ExecutionPlan, PlanStep } from '../src/types'

import { describe, expect, it, vi } from 'vitest'

import { snapshotHash } from '../src/lib/snapshot'
import { executePlan, PlanValidationError, validateExecutionPlan } from '../src/lib/transaction/plan'

const snapshot: EnvironmentSnapshot = {
  platform: { os: 'darwin', arch: 'arm64' },
  shells: [],
  pathEntries: [],
  managers: [],
  baselineNodes: [],
  tools: [],
  projectDeclarations: {},
  network: { state: 'ready', proxyUsed: false }
}

function step(id: string, phase: PlanStep['phase'], options: Partial<PlanStep> = {}): PlanStep {
  return {
    id,
    phase,
    description: id,
    destructive: false,
    execute: vi.fn(async () => ({ ok: true })),
    ...options
  }
}

function plan(steps: PlanStep[], mode: 'conservative' | 'aggressive' = 'conservative'): ExecutionPlan {
  return {
    mode,
    snapshotId: snapshotHash(snapshot),
    choices: { mode, cleanupOldEnv: mode === 'aggressive' },
    assets: [],
    steps,
    expected: { toolchains: [] }
  }
}

describe('validateExecutionPlan', () => {
  it('accepts monotonic phases beginning with prefetch', () => {
    expect(() => validateExecutionPlan(plan([
      step('assets', 'prefetch'),
      step('backup', 'backup'),
      step('install', 'install'),
      step('verify', 'verify')
    ]))).not.toThrow()
  })

  it('accepts aggressive plans beginning with backup', () => {
    expect(() => validateExecutionPlan(plan([
      step('backup', 'backup'),
      step('install', 'install'),
      step('verify', 'verify'),
      step('cleanup', 'cleanup', { destructive: true })
    ], 'aggressive'))).not.toThrow()
  })

  it.each([
    [plan([step('install', 'install')]), 'begin with prefetch'],
    [plan([step('a', 'prefetch'), step('b', 'install'), step('c', 'backup')]), 'phase order regressed'],
    [plan([step('same', 'prefetch'), step('same', 'backup')]), 'duplicate'],
    [plan([step('assets', 'prefetch', { destructive: true })]), 'destructive step'],
    [plan([step('assets', 'prefetch'), step('cleanup', 'cleanup', { destructive: true })]), 'earlier verify']
  ])('rejects invalid plan %#', (input, message) => {
    expect(() => validateExecutionPlan(input)).toThrow(message)
  })
})

describe('executePlan', () => {
  it('executes steps sequentially', async () => {
    const result = await executePlan(plan([step('assets', 'prefetch'), step('install', 'install')]), { env: {}, snapshot })
    expect(result).toMatchObject({ ok: true, completed: [{ id: 'assets' }, { id: 'install' }], rolledBack: [] })
  })

  it('emits durable journal callbacks after each completed step', async () => {
    const completed: string[] = []
    const result = await executePlan(plan([step('assets', 'prefetch'), step('install', 'install')]), {
      env: {},
      snapshot,
      onStepCompleted: id => completed.push(id)
    })
    expect(result.ok).toBe(true)
    expect(completed).toEqual(['assets', 'install'])
  })

  it('passes optional sub-step progress through the execution context', async () => {
    const progress: string[] = []
    const progressive = step('install', 'install', {
      execute: vi.fn(async (ctx) => {
        ctx.onStepProgress?.('install', '下载 installer')
        ctx.onStepProgress?.('install', '验证 CLI')
        return { ok: true }
      })
    })

    const result = await executePlan(plan([step('assets', 'prefetch'), progressive]), {
      env: {},
      snapshot,
      onStepProgress: (id, message) => progress.push(`${id}:${message}`)
    })

    expect(result.ok).toBe(true)
    expect(progress).toEqual(['install:下载 installer', 'install:验证 CLI'])
  })

  it('emits start, failure, and rollback progress in transaction order', async () => {
    const events: string[] = []
    const input = plan([
      step('assets', 'prefetch'),
      step('install', 'install', {
        execute: vi.fn(async () => ({ ok: false, message: 'boom' })),
        rollback: vi.fn(async () => ({ ok: true }))
      })
    ])
    const outcome = await executePlan(input, {
      env: {},
      snapshot,
      onStepStarted: id => events.push(`start:${id}`),
      onStepCompleted: id => events.push(`complete:${id}`),
      onStepFailed: id => events.push(`failed:${id}`),
      onRollbackStarted: id => events.push(`rollback-start:${id}`),
      onRollbackCompleted: id => events.push(`rollback-complete:${id}`)
    })
    expect(outcome.ok).toBe(false)
    expect(events).toEqual([
      'start:assets',
      'complete:assets',
      'start:install',
      'failed:install',
      'rollback-start:install',
      'rollback-complete:install'
    ])
  })

  it('rolls completed mutations back in reverse order', async () => {
    const order: string[] = []
    const input = plan([
      step('assets', 'prefetch'),
      step('one', 'install', { rollback: vi.fn(async () => {
        order.push('one')
        return { ok: true }
      }) }),
      step('two', 'configure', { rollback: vi.fn(async () => {
        order.push('two')
        return { ok: true }
      }) }),
      step('fail', 'verify', { execute: vi.fn(async () => ({ ok: false, message: 'boom' })) })
    ])
    const result = await executePlan(input, { env: {}, snapshot })
    expect(result).toMatchObject({ ok: false, failedStep: 'fail', error: 'boom' })
    expect(order).toEqual(['two', 'one'])
  })

  it('rolls back a failing step that may have partially mutated before reporting failure', async () => {
    const rollback = vi.fn(async () => ({ ok: true }))
    const input = plan([
      step('assets', 'prefetch'),
      step('partial', 'detach', { execute: vi.fn(async () => ({ ok: false, message: 'second target failed' })), rollback })
    ])
    const outcome = await executePlan(input, { env: {}, snapshot })
    expect(outcome).toMatchObject({ ok: false, failedStep: 'partial', rolledBack: [{ id: 'partial', result: { ok: true } }] })
    expect(rollback).toHaveBeenCalledOnce()
  })

  it('rejects a stale snapshot before side effects', async () => {
    const input = plan([step('assets', 'prefetch')])
    await expect(executePlan(input, { env: {}, snapshot: { ...snapshot, network: { state: 'blocked', proxyUsed: false } } })).rejects.toBeInstanceOf(PlanValidationError)
    expect(input.steps[0]?.execute).not.toHaveBeenCalled()
  })

  it('does not pretend a partial cleanup can restore already deleted manager data', async () => {
    const input = plan([
      step('assets', 'prefetch'),
      step('verify', 'verify'),
      step('cleanup', 'cleanup', { destructive: true, execute: vi.fn(async () => ({ ok: false, message: 'partial delete' })) })
    ])
    input.choices.cleanupOldEnv = true
    const outcome = await executePlan(input, { env: {}, snapshot })
    expect(outcome).toMatchObject({ ok: false, failedStep: 'cleanup', rolledBack: [] })
  })
})
