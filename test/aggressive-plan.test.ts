import type { EnvironmentSnapshot, GlobalPackageRecord } from '../src/types'

import { describe, expect, it } from 'vitest'

import { buildAggressivePreview } from '../src/lib/plans/aggressive'

function snapshot(): EnvironmentSnapshot {
  return {
    platform: { os: 'darwin', arch: 'arm64' },
    shells: [{ shell: 'zsh', rcFiles: ['/home/u/.zshrc'], managedHook: false }],
    pathEntries: [],
    managers: [{ name: 'nvm', exists: true, path: '/home/u/.nvm' }],
    baselineNodes: [],
    tools: [],
    projectDeclarations: {},
    network: { state: 'ready', proxyUsed: true }
  }
}

function pkg(manager: GlobalPackageRecord['manager'] = 'nvm'): GlobalPackageRecord {
  return { name: 'typescript', version: '5.9.3', source: 'registry', manager, bins: ['tsc'], native: false, engineCompatible: true }
}

function preview(input = snapshot(), packages: GlobalPackageRecord[] = [pkg()]) {
  return buildAggressivePreview({
    snapshot: input,
    choices: { mode: 'aggressive', cleanupOldEnv: true },
    home: '/home/u',
    packages,
    references: []
  })
}

describe('aggressive plan', () => {
  it('rejects cleanup plans that cannot verify a supported fresh shell', () => {
    const input = snapshot()
    input.shells = [{ shell: 'unknown', rcFiles: [], managedHook: false }]
    expect(() => preview(input)).toThrow('supported zsh, bash, or fish')
  })

  it('uses upstream defaults and one Vite+ migration manifest', () => {
    expect(preview()).toMatchObject({
      defaultPolicy: 'upstream',
      oldManagerPaths: ['/home/u/.nvm'],
      manifest: { packages: [expect.objectContaining({ name: 'typescript', version: '5.9.3' })] }
    })
  })

  it('keeps nrm outside generic global migration', () => {
    const result = preview(snapshot(), [pkg(), { ...pkg('bun'), name: 'nrm', bins: ['nrm'] }])
    expect(result.manifest.packages.map(item => item.name)).toEqual(['typescript'])
    expect(result.bunGlobalCleanup).toEqual(['nrm'])
  })

  it('reports ~/.proto without making it cleanup-eligible', () => {
    const input = snapshot()
    input.managers.push({ name: 'proto', exists: true })
    const result = preview(input)
    expect(result.protoDetected).toBe(true)
    expect(result.oldManagerPaths).not.toContain('/home/u/.proto')
  })

  it('normalizes only HOME nvm/fnm roots', () => {
    const input = snapshot()
    input.managers = [
      { name: 'nvm', exists: true, path: '/home/u/.nvm' },
      { name: 'fnm', exists: true, path: '/home/u/.fnm/bin/fnm' },
      { name: 'fnm', exists: true, path: '/opt/homebrew/bin/fnm' }
    ]
    expect(preview(input).oldManagerPaths).toEqual(['/home/u/.nvm', '/home/u/.fnm'])
  })

  it('migrates Bun globals to Vite+ and records only verified cleanup candidates', () => {
    const input = snapshot()
    input.tools.push({ name: 'bun', exists: true })
    const result = preview(input, [pkg('bun')])
    expect(result.manifest.packages).toEqual([expect.objectContaining({ manager: 'bun' })])
    expect(result.bunGlobalCleanup).toEqual(['typescript'])
  })

  it('does not clean a Bun record that was individually excluded', () => {
    const input = snapshot()
    const result = preview(input, [pkg('npm'), pkg('bun'), { ...pkg('bun'), name: 'native-cli', native: true, bins: ['native-cli'] }])
    expect(result.bunGlobalCleanup).toEqual(['typescript'])
    expect(result.manifest.exceptions).toContainEqual(expect.objectContaining({ reason: 'native-addon' }))
  })
})
