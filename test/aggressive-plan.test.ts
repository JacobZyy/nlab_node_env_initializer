import type { EnvironmentSnapshot, GlobalPackageRecord } from '../src/types'

import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { buildAggressivePreview } from '../src/lib/plans/aggressive'

function project(): string {
  const cwd = join(tmpdir(), `nlab-aggressive-plan-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  mkdirSync(cwd)
  return cwd
}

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

function pkg(manager: GlobalPackageRecord['manager'] = 'npm'): GlobalPackageRecord {
  return {
    name: 'typescript',
    version: '5.9.3',
    source: 'registry',
    manager,
    ...(manager === 'npm' ? { owner: 'nvm' as const } : {}),
    bins: ['tsc']
  }
}

function preview(input = snapshot(), packages: GlobalPackageRecord[] = [pkg()], cwd = project()) {
  return buildAggressivePreview({
    snapshot: input,
    choices: { mode: 'aggressive', cleanupOldEnv: true },
    home: '/home/u',
    cwd,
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

  it('uses upstream defaults and builds nrm plus ordinary package candidates', () => {
    expect(preview()).toMatchObject({
      defaultPolicy: 'upstream',
      cleanupTargets: [{ manager: 'nvm', kinds: ['launcher'], path: '/home/u/.nvm' }],
      manifest: {
        candidates: [
          expect.objectContaining({ name: 'nrm', spec: 'nrm', required: true }),
          expect.objectContaining({ name: 'typescript', spec: 'typescript@5.9.3' })
        ]
      }
    })
  })

  it('treats old nrm as required global with its exact observed version', () => {
    const result = preview(snapshot(), [pkg(), { ...pkg('bun'), name: 'nrm', version: '1.3.1', bins: ['nrm'] }])
    expect(result.manifest.candidates).toContainEqual(expect.objectContaining({ name: 'nrm', spec: 'nrm@1.3.1', required: true }))
  })

  it('reports ~/.proto without making it cleanup-eligible', () => {
    const input = snapshot()
    input.managers.push({ name: 'proto', exists: true })
    const result = preview(input)
    expect(result.protoDetected).toBe(true)
    expect(result.cleanupTargets.map(target => target.path)).not.toContain('/home/u/.proto')
  })

  it('collects HOME launchers and captured FNM data while ignoring Homebrew fnm', () => {
    const input = snapshot()
    input.managers = [
      { name: 'nvm', exists: true, path: '/home/u/.nvm' },
      { name: 'fnm', exists: true, path: '/home/u/.fnm/bin/fnm' },
      { name: 'fnm', exists: true, path: '/opt/homebrew/bin/fnm' }
    ]
    input.environment = { fnmDir: '/home/u/.local/share/fnm' }
    expect(preview(input).cleanupTargets).toEqual([
      { manager: 'fnm', kinds: ['launcher'], path: '/home/u/.fnm' },
      { manager: 'fnm', kinds: ['data'], path: '/home/u/.local/share/fnm' },
      { manager: 'nvm', kinds: ['launcher'], path: '/home/u/.nvm' }
    ])
  })

  it('keeps Bun provenance for success-driven cleanup', () => {
    const result = preview(snapshot(), [pkg('bun')])
    expect(result.manifest.candidates).toContainEqual(expect.objectContaining({
      name: 'typescript',
      origins: [expect.objectContaining({ provider: 'bun' })]
    }))
  })

  it('previews replacement of a regular .node-version and PNPM_HOME retention', () => {
    const cwd = project()
    writeFileSync(join(cwd, '.nvmrc'), '24.15.0\n')
    writeFileSync(join(cwd, '.node-version'), '24.15.0\n')
    const input = snapshot()
    input.environment = { pnpmHome: '/home/u/Library/pnpm' }
    expect(preview(input, [pkg()], cwd)).toMatchObject({
      projectDeclarationAction: 'replace-file',
      pnpmHome: '/home/u/Library/pnpm'
    })
  })
})
