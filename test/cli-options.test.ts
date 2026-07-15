import type { EnvironmentSnapshot } from '../src/types'

import { describe, expect, it } from 'vitest'

import { validateNonInteractiveChoices } from '../src/lib/cli-options'

const baseOptions = { cleanupOldEnv: false, yes: false, nonInteractive: true, verbose: false }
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
    expect(() => validateNonInteractiveChoices({ ...baseOptions, yes: true }, snapshot)).toThrow('--mode')
  })

  it('requires explicit conservative conflict choices', () => {
    const conflict = { ...snapshot, managers: [{ name: 'nvm' as const, exists: true }, { name: 'fnm' as const, exists: true }] }
    expect(() => validateNonInteractiveChoices({ ...baseOptions, mode: 'conservative' }, conflict)).toThrow('--manager')
  })

  it('requires cleanup authorization for aggressive mode', () => {
    expect(() => validateNonInteractiveChoices({ ...baseOptions, mode: 'aggressive', yes: true }, snapshot)).toThrow('--cleanup-old-env')
    expect(validateNonInteractiveChoices({ ...baseOptions, mode: 'aggressive', cleanupOldEnv: true }, snapshot)).toEqual({ mode: 'aggressive', cleanupOldEnv: true })
  })
})
