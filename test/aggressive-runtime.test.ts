import type { ManagerCommandRunner } from '../src/lib/managers/adapter'
import type { AggressivePlanPreview, EnvironmentSnapshot } from '../src/types'

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { createAggressiveRuntime } from '../src/lib/plans/aggressive-runtime'

function fixture() {
  const home = join(tmpdir(), `nlab-aggressive-runtime-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  const cwd = join(home, 'project')
  const vitePlusHome = join(home, '.vite-plus')
  mkdirSync(cwd, { recursive: true })
  const rcfile = join(home, '.zshrc')
  const original = `${[
    'export PATH="$HOME/.fnm/bin:$PATH"',
    'eval "$(fnm env --use-on-cd --shell zsh)"',
    'export PROTO_HOME="$HOME/.proto"',
    'export PATH="$PROTO_HOME/shims:$PROTO_HOME/bin:$PATH"',
    '# user'
  ].join('\n')}\n`
  writeFileSync(rcfile, original)
  mkdirSync(join(home, '.proto'), { recursive: true })
  writeFileSync(join(home, '.proto', 'sentinel'), 'keep')
  const snapshot: EnvironmentSnapshot = {
    platform: { os: 'linux', arch: 'x64' },
    shells: [{ shell: 'zsh', rcFiles: [rcfile], managedHook: false }],
    pathEntries: [],
    managers: [
      { name: 'fnm', exists: true, path: join(home, '.fnm', 'bin', 'fnm') },
      { name: 'proto', exists: true }
    ],
    baselineNodes: [],
    tools: [],
    projectDeclarations: {},
    network: { state: 'ready', proxyUsed: false }
  }
  const preview: AggressivePlanPreview = {
    defaultPolicy: 'upstream',
    manifest: { schemaVersion: 1, packages: [], exceptions: [], binConflicts: {} },
    references: [],
    oldManagerPaths: [join(home, '.fnm')],
    bunGlobalCleanup: [],
    protoDetected: true
  }
  const runtimeOptions = {
    snapshot,
    preview,
    observedVersions: {},
    home,
    cwd,
    vitePlusHome,
    stageDir: join(home, 'stage'),
    backupDir: join(home, 'backup'),
    env: { HOME: home }
  }
  return { home, cwd, vitePlusHome, rcfile, original, snapshot, preview, runtimeOptions }
}

describe('aggressive Vite+ runtime safety boundary', () => {
  it('preserves proto configuration and makes the final Vite+ block authoritative', async () => {
    const input = fixture()
    const runtime = createAggressiveRuntime(input.runtimeOptions)
    const context = { env: {}, snapshot: input.snapshot }

    expect((await runtime.backup(context)).ok).toBe(true)
    expect((await runtime.cutoverShell(context)).ok).toBe(true)
    const content = readFileSync(input.rcfile, 'utf8')
    expect(content).not.toContain('fnm env')
    expect(content).toContain('export PROTO_HOME="$HOME/.proto"')
    expect(content).toContain('export PATH="$PROTO_HOME/shims:$PROTO_HOME/bin:$PATH"')
    expect(content).toContain('nlab-node-env-init vite-plus >>>')
    expect(content.lastIndexOf('nlab-node-env-init vite-plus >>>')).toBeGreaterThan(content.lastIndexOf('PROTO_HOME'))
    expect(readFileSync(join(input.home, '.proto', 'sentinel'), 'utf8')).toBe('keep')

    expect((await runtime.restoreBackup(context)).ok).toBe(true)
    expect(readFileSync(input.rcfile, 'utf8')).toBe(input.original)
  })

  it('narrowly migrates .nvmrc and removes the new file on backup restore', async () => {
    const input = fixture()
    writeFileSync(join(input.cwd, '.nvmrc'), 'v16.19.0\n')
    input.snapshot.projectDeclarations.nvmrc = 'v16.19.0'
    const runtime = createAggressiveRuntime(input.runtimeOptions)
    const context = { env: {}, snapshot: input.snapshot }

    expect((await runtime.backup(context)).ok).toBe(true)
    expect((await runtime.configureProject(context)).ok).toBe(true)
    expect(readFileSync(join(input.cwd, '.node-version'), 'utf8')).toBe('16.19.0\n')
    expect((await runtime.restoreBackup(context)).ok).toBe(true)
    expect(existsSync(join(input.cwd, '.node-version'))).toBe(false)
  })

  it('deletes only authorized nvm/fnm roots and verified Bun globals', async () => {
    const input = fixture()
    mkdirSync(join(input.home, '.fnm'), { recursive: true })
    writeFileSync(join(input.home, '.fnm', 'sentinel'), 'remove')
    input.snapshot.tools.push({ name: 'bun', exists: true, path: '/usr/local/bin/bun' })
    const runner: ManagerCommandRunner = vi.fn(() => ({ stdout: '', stderr: '', exitCode: 0 }))
    const runtime = createAggressiveRuntime({ ...input.runtimeOptions, runner })
    const context = { env: {}, snapshot: input.snapshot }

    const result = await runtime.cleanup([join(input.home, '.fnm')], ['eslint'], context)
    expect(result.ok).toBe(true)
    expect(existsSync(join(input.home, '.fnm'))).toBe(false)
    expect(existsSync(join(input.home, '.proto'))).toBe(true)
    expect(runner).toHaveBeenCalledWith('/usr/local/bin/bun', ['remove', '--global', 'eslint'], expect.anything())
  })

  it('continues cleanup and returns nonzero state for partial failures', async () => {
    const input = fixture()
    mkdirSync(join(input.home, '.fnm'), { recursive: true })
    const runtime = createAggressiveRuntime(input.runtimeOptions)
    const result = await runtime.cleanup([join(input.home, '.fnm')], ['eslint'], { env: {}, snapshot: input.snapshot })
    expect(result.ok).toBe(false)
    expect(existsSync(join(input.home, '.fnm'))).toBe(false)
    expect(result.message).toContain('Bun binary unavailable')
  })
})
