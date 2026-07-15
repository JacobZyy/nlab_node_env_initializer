import type { ExecutionContext, ExecutionOutcome, ExecutionPlan, PlanPhase, PlanStep, StepResult } from '../../types'

import { PLAN_PHASE_ORDER } from '../../constants'
import { snapshotHash } from '../snapshot'

const PHASE_INDEX = new Map<PlanPhase, number>(PLAN_PHASE_ORDER.map((phase, index) => [phase, index]))

export class PlanValidationError extends Error {
  override name = 'PlanValidationError'
}

function phaseIndex(phase: PlanPhase): number {
  const index = PHASE_INDEX.get(phase)
  if (index === undefined)
    throw new PlanValidationError(`unknown plan phase: ${phase}`)
  return index
}

export function validateExecutionPlan(plan: ExecutionPlan): void {
  if (!plan.snapshotId)
    throw new PlanValidationError('snapshotId is required')
  if (plan.mode !== plan.choices.mode)
    throw new PlanValidationError('plan mode and choices mode do not match')
  if (plan.steps.length === 0)
    throw new PlanValidationError('plan must contain at least one step')
  const firstPhase = plan.mode === 'aggressive' ? 'backup' : 'prefetch'
  if (plan.steps[0]?.phase !== firstPhase)
    throw new PlanValidationError(`${plan.mode} plan must begin with ${firstPhase}`)

  const ids = new Set<string>()
  let verifiedPhaseSeen = false
  plan.steps.reduce((previousPhase, step) => {
    if (!step.id || ids.has(step.id))
      throw new PlanValidationError(`duplicate or empty step id: ${step.id}`)
    ids.add(step.id)
    if (step.destructive && step.phase !== 'cleanup')
      throw new PlanValidationError(`destructive step must be in cleanup: ${step.id}`)
    if (step.phase === 'verify')
      verifiedPhaseSeen = true
    if (step.phase === 'cleanup' && !verifiedPhaseSeen)
      throw new PlanValidationError(`cleanup requires an earlier verify step: ${step.id}`)
    if (step.phase === 'cleanup' && !plan.choices.cleanupOldEnv)
      throw new PlanValidationError(`cleanup requires explicit cleanupOldEnv authorization: ${step.id}`)

    const currentPhase = phaseIndex(step.phase)
    if (currentPhase < previousPhase)
      throw new PlanValidationError(`plan phase order regressed at ${step.id}`)
    return currentPhase
  }, phaseIndex('prefetch'))
}

async function rollbackSteps(steps: readonly PlanStep[], ctx: ExecutionContext): Promise<ExecutionOutcome['rolledBack']> {
  const rollbackCandidates = steps.filter(step => step.rollback).toReversed()
  const results = [] as ExecutionOutcome['rolledBack']
  // Sequential rollback is intentional: reverse mutation order is part of the transaction contract.
  // eslint-disable-next-line no-restricted-syntax
  for (const step of rollbackCandidates) {
    ctx.onRollbackStarted?.(step.id, step.description)
    try {
      const result = await step.rollback?.(ctx) ?? { ok: true }
      results.push({ id: step.id, result })
      ctx.onRollbackCompleted?.(step.id, result)
    }
    catch (error) {
      results.push({ id: step.id, result: { ok: false, message: error instanceof Error ? error.message : String(error) } })
      ctx.onRollbackCompleted?.(step.id, results.at(-1)!.result)
    }
  }
  return results
}

async function executeStep(step: PlanStep, ctx: ExecutionContext): Promise<StepResult> {
  const result = await step.execute(ctx)
  if (!result.ok)
    throw new Error(result.message ?? `step failed: ${step.id}`)
  return result
}

// Sequential transaction control intentionally centralizes phase and rollback branching.
// eslint-disable-next-line nlab/nested_complexity
export async function executePlan(plan: ExecutionPlan, ctx: ExecutionContext): Promise<ExecutionOutcome> {
  validateExecutionPlan(plan)
  if (snapshotHash(ctx.snapshot) !== plan.snapshotId)
    throw new PlanValidationError('environment snapshot drifted; diagnose and plan again')

  const completed: ExecutionOutcome['completed'] = []
  const completedSteps: PlanStep[] = []
  // Execution order is observable and must stay sequential.
  // eslint-disable-next-line no-restricted-syntax
  for (const step of plan.steps) {
    ctx.onStepStarted?.(step.id, step.description)
    try {
      const result = await executeStep(step, ctx)
      completed.push({ id: step.id, result })
      completedSteps.push(step)
      ctx.onStepCompleted?.(step.id, result)
    }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      ctx.onStepFailed?.(step.id, step.description, message)
      const rollbackCandidates = step.rollback ? [...completedSteps, step] : completedSteps
      return {
        ok: false,
        completed,
        rolledBack: step.phase === 'cleanup' ? [] : await rollbackSteps(rollbackCandidates, ctx),
        failedStep: step.id,
        error: message
      }
    }
  }

  return { ok: true, completed, rolledBack: [] }
}
