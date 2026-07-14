import type { ConservativePlanPreview, EnvironmentSnapshot, ToolchainPair, UserChoices } from '../../types'

import { INITIAL_NODE_DEFAULT, TOOLCHAIN_MATRIX } from '../../constants'

export class ConservativePlanError extends Error {
  override name = 'ConservativePlanError'
}

function existingManagers(snapshot: EnvironmentSnapshot): Set<string> {
  return new Set(snapshot.managers.filter(manager => manager.exists).map(manager => manager.name))
}

function chooseManager(snapshot: EnvironmentSnapshot, choices: UserChoices): { manager: 'nvm' | 'fnm', installManager: boolean } {
  const managers = existingManagers(snapshot)
  if (managers.has('proto') || managers.has('vite-plus'))
    throw new ConservativePlanError('Vite+ or legacy proto detected; explicit aggressive-mode confirmation is required')

  const hasNvm = managers.has('nvm')
  const hasFnm = managers.has('fnm')
  if (hasNvm && hasFnm) {
    if (!choices.manager)
      throw new ConservativePlanError('nvm/fnm conflict requires an explicit manager choice')
    return { manager: choices.manager, installManager: false }
  }
  if (hasNvm)
    return { manager: 'nvm', installManager: false }
  if (hasFnm)
    return { manager: 'fnm', installManager: false }
  return { manager: 'fnm', installManager: true }
}

function chooseNrmProvider(snapshot: EnvironmentSnapshot, choices: UserChoices): 'bun' | 'node' {
  const hasBun = snapshot.tools.some(tool => tool.name === 'bun' && tool.exists)
  if (!hasBun)
    return 'node'
  if (!choices.nrmProvider)
    throw new ConservativePlanError('existing Bun requires an explicit nrm provider choice')
  return choices.nrmProvider
}

function managerDefault(snapshot: EnvironmentSnapshot, manager: 'nvm' | 'fnm'): string | undefined {
  return snapshot.managers.find(item => item.name === manager)?.defaultVersion
}

function validDefault(snapshot: EnvironmentSnapshot, manager: 'nvm' | 'fnm', version: string | undefined): version is string {
  if (!version)
    return false
  return snapshot.baselineNodes.some(node => node.manager === manager && node.version === version)
}

function pairPlans(snapshot: EnvironmentSnapshot, manager: 'nvm' | 'fnm', matrix: readonly ToolchainPair[]): ConservativePlanPreview['pairs'] {
  return matrix.map((pair) => {
    const installed = snapshot.baselineNodes.find(node => node.manager === manager && node.version === pair.node)
    return {
      ...pair,
      installed: Boolean(installed),
      pnpmProvider: installed?.corepack === 'active' ? 'corepack' : 'npm-global'
    }
  })
}

export function buildConservativePreview(
  snapshot: EnvironmentSnapshot,
  choices: UserChoices,
  matrix: readonly ToolchainPair[] = TOOLCHAIN_MATRIX
): ConservativePlanPreview {
  if (choices.mode !== 'conservative')
    throw new ConservativePlanError('conservative choices are required')
  const selected = chooseManager(snapshot, choices)
  const currentDefault = managerDefault(snapshot, selected.manager)
  const preserveDefault = validDefault(snapshot, selected.manager, currentDefault)
  return {
    ...selected,
    defaultNode: preserveDefault ? currentDefault : INITIAL_NODE_DEFAULT,
    preserveDefault,
    nrmProvider: chooseNrmProvider(snapshot, choices),
    pairs: pairPlans(snapshot, selected.manager, matrix)
  }
}
