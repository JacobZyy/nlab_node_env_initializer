import type { EnvironmentSnapshot } from '../src/types'

import { describe, expect, it } from 'vitest'

import { validateNonInteractiveChoices } from '../src/lib/cli-options'

const baseOptions = { cleanupOldEnv: false, keepOldEnv: false, yes: false, nonInteractive: true, verbose: false }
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

describe('root CLI non-interactive choices', () => {
  it('never lets --yes select a mode', () => {
    expect(() => validateNonInteractiveChoices({ ...baseOptions, yes: true }, snapshot, false)).toThrow('--mode')
  })

  it('requires explicit conflict/provider choices', () => {
    const conflict = { ...snapshot, managers: [{ name: 'nvm' as const, exists: true }, { name: 'fnm' as const, exists: true }] }
    expect(() => validateNonInteractiveChoices({ ...baseOptions, mode: 'conservative' }, conflict, false)).toThrow('--manager')
    expect(() => validateNonInteractiveChoices({ ...baseOptions, mode: 'aggressive', keepOldEnv: true }, snapshot, true)).toThrow('--global-provider')
  })

  it('requires independent aggressive cleanup disposition', () => {
    expect(() => validateNonInteractiveChoices({ ...baseOptions, mode: 'aggressive', globalProvider: 'vite-plus' }, snapshot, false)).toThrow('--cleanup-old-env or --keep-old-env')
    expect(validateNonInteractiveChoices({ ...baseOptions, mode: 'aggressive', globalProvider: 'vite-plus', keepOldEnv: true }, snapshot, false)).toMatchObject({ mode: 'aggressive', globalProvider: 'vite-plus', cleanupOldEnv: false })
  })
})
