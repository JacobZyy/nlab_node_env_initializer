import type { ManagerCommandRunner } from '../src/lib/managers/adapter'
import type { AggressivePlanPreview, EnvironmentSnapshot } from '../src/types'

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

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

  it('reports canonical Vite+ reuse without running the installer', async () => {
    const input = fixture()
    const bin = join(input.vitePlusHome, 'bin')
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(bin, 'vp'), 'vp')
    const runner: ManagerCommandRunner = vi.fn((_cmd, args) => ({
      stdout: args[0] === '--version' ? 'vite-plus/0.3.0\n' : 'help\n',
      stderr: '',
      exitCode: 0
    }))
    const runtime = createAggressiveRuntime({ ...input.runtimeOptions, runner })
    const progress: string[] = []

    const result = await runtime.installVitePlus({
      env: {},
      snapshot: input.snapshot,
      onStepProgress: (id, message) => progress.push(`${id}:${message}`)
    })

    expect(result.ok).toBe(true)
    expect(progress).toEqual([
      'install-vite-plus:检查 canonical Vite+ 是否可复用',
      'install-vite-plus:复用 Vite+ 0.3.0，跳过 installer'
    ])
    expect(runner).not.toHaveBeenCalledWith('curl', expect.anything(), expect.anything())
  })

  it('reports Vite+ default setup and nrm source stages', async () => {
    const input = fixture()
    const bin = join(input.vitePlusHome, 'bin')
    mkdirSync(bin, { recursive: true })
    ;['vp', 'node', 'pnpm', 'nrm'].forEach(name => writeFileSync(join(bin, name), name))
    const nrmList = '* taobao ---- https://registry.npmmirror.com/\n  zz ---- https://rcnpm.zhuanspirit.com/\n'
    const runner: ManagerCommandRunner = vi.fn((cmd, args) => ({
      stdout: args[0] === '--version'
        ? basename(cmd) === 'node'
          ? 'v26.5.0\n'
          : basename(cmd) === 'pnpm'
            ? '10.12.4\n'
            : basename(cmd) === 'nrm'
              ? '1.3.1\n'
              : 'vite-plus/0.3.0\n'
        : basename(cmd) === 'nrm' && args[0] === 'ls'
          ? nrmList
          : '',
      stderr: '',
      exitCode: 0
    }))
    const runtime = createAggressiveRuntime({ ...input.runtimeOptions, runner })
    const progress: string[] = []

    const result = await runtime.bootstrapDefaults({
      env: {},
      snapshot: input.snapshot,
      onStepProgress: (id, message) => progress.push(`${id}:${message}`)
    })

    expect(result.ok).toBe(true)
    expect(progress).toEqual([
      'bootstrap-vite-plus-defaults:设置 Vite+ default Node（vp env setup --env-only）',
      'bootstrap-vite-plus-defaults:验证 Vite+ default Node',
      'bootstrap-vite-plus-defaults:安装 Vite+ default pnpm 与 nrm（vp install -g pnpm nrm）',
      'bootstrap-vite-plus-defaults:验证 Vite+ default pnpm 与 nrm',
      'bootstrap-vite-plus-defaults:配置并验证 zz/taobao nrm source'
    ])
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
