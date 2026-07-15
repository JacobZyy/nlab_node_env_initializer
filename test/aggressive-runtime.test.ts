import type { ManagerCommandRunner } from '../src/lib/managers/adapter'
import type { AggressivePlanPreview, AggressiveRuntimeState, EnvironmentSnapshot, GlobalPackageMigrationCandidate } from '../src/types'

import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { createAggressiveRuntime } from '../src/lib/plans/aggressive-runtime'

function nrmCandidate(version?: string): GlobalPackageMigrationCandidate {
  return {
    name: 'nrm',
    spec: version ? `nrm@${version}` : 'nrm',
    ...(version ? { requestedVersion: version } : {}),
    required: true,
    origins: version ? [{ provider: 'bun', version, source: 'registry' }] : [],
    bins: ['nrm']
  }
}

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
    manifest: { schemaVersion: 1, candidates: [nrmCandidate()], notAttempted: [] },
    references: [],
    cleanupTargets: [{ manager: 'fnm', kinds: ['launcher'], path: join(home, '.fnm') }],
    projectDeclarationAction: 'no-nvmrc',
    protoDetected: true
  }
  const state: AggressiveRuntimeState = { globalPackageResults: [] }
  const runtimeOptions = {
    snapshot,
    preview,
    observedVersions: {},
    state,
    home,
    cwd,
    vitePlusHome,
    stageDir: join(home, 'stage'),
    backupDir: join(home, 'backup'),
    env: { HOME: home }
  }
  return { home, cwd, vitePlusHome, rcfile, original, snapshot, preview, state, runtimeOptions }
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

  it('replaces a regular .node-version with a relative link and restores bytes and mode', async () => {
    const input = fixture()
    writeFileSync(join(input.cwd, '.nvmrc'), '16.19.0\n')
    writeFileSync(join(input.cwd, '.node-version'), '24.15.0\n')
    chmodSync(join(input.cwd, '.node-version'), 0o644)
    input.preview.projectDeclarationAction = 'replace-file'
    const runtime = createAggressiveRuntime(input.runtimeOptions)
    const context = { env: {}, snapshot: input.snapshot }

    expect((await runtime.backup(context)).ok).toBe(true)
    expect((await runtime.configureProject(context)).ok).toBe(true)
    expect(lstatSync(join(input.cwd, '.node-version')).isSymbolicLink()).toBe(true)
    expect(readlinkSync(join(input.cwd, '.node-version'))).toBe('.nvmrc')
    expect((await runtime.restoreBackup(context)).ok).toBe(true)
    expect(lstatSync(join(input.cwd, '.node-version')).isFile()).toBe(true)
    expect(readFileSync(join(input.cwd, '.node-version'), 'utf8')).toBe('24.15.0\n')
    expect(lstatSync(join(input.cwd, '.node-version')).mode & 0o777).toBe(0o644)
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

  it('bootstraps only default Node and pnpm', async () => {
    const input = fixture()
    const bin = join(input.vitePlusHome, 'bin')
    mkdirSync(bin, { recursive: true })
    ;['vp', 'node', 'pnpm'].forEach(name => writeFileSync(join(bin, name), name))
    const runner: ManagerCommandRunner = vi.fn((cmd, args) => ({
      stdout: args[0] === '--version'
        ? basename(cmd) === 'node' ? 'v26.5.0\n' : basename(cmd) === 'pnpm' ? '10.12.4\n' : 'vite-plus/0.3.0\n'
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
      'bootstrap-vite-plus-defaults:安装 Vite+ default pnpm（vp install -g pnpm）',
      'bootstrap-vite-plus-defaults:验证 Vite+ default pnpm'
    ])
    expect(vi.mocked(runner).mock.calls.flatMap(call => call[1])).not.toContain('nrm')
  })

  it('installs nrm first, records every ordinary package, and continues after one failure', async () => {
    const input = fixture()
    input.preview.manifest.candidates = [
      nrmCandidate('1.3.1'),
      { name: 'broken', spec: 'broken@1.0.0', requestedVersion: '1.0.0', required: false, origins: [{ provider: 'npm', owner: 'fnm', version: '1.0.0', source: 'registry' }], bins: [] },
      { name: 'cowsay', spec: 'cowsay@1.6.0', requestedVersion: '1.6.0', required: false, origins: [{ provider: 'bun', version: '1.6.0', source: 'registry' }], bins: ['cowsay'] }
    ]
    const nrmList = '* taobao ---- https://registry.npmmirror.com/\n  zz ---- https://rcnpm.zhuanspirit.com/\n'
    const runner: ManagerCommandRunner = vi.fn((cmd, args) => {
      if (basename(cmd) === 'vp' && args[0] === 'install' && args[2] === 'broken@1.0.0')
        return { stdout: '', stderr: 'ERR_PNPM_FETCH_500 broken\n', exitCode: 1 }
      if (basename(cmd) === 'nrm' && args[0] === '--version')
        return { stdout: '1.3.1\n', stderr: '', exitCode: 0 }
      if (basename(cmd) === 'nrm' && args[0] === 'ls')
        return { stdout: nrmList, stderr: '', exitCode: 0 }
      return { stdout: '', stderr: '', exitCode: 0 }
    })
    const runtime = createAggressiveRuntime({ ...input.runtimeOptions, runner })
    const events: string[] = []

    const result = await runtime.migrateGlobals({
      env: {},
      snapshot: input.snapshot,
      onGlobalPackageResult: item => events.push(`${item.name}:${item.status}`)
    })

    expect(result).toMatchObject({ ok: true, message: expect.stringContaining('失败 1') })
    expect(events).toEqual(['nrm:installed', 'broken:failed', 'cowsay:installed'])
    expect(input.state.globalPackageResults).toEqual([
      expect.objectContaining({ name: 'nrm', status: 'installed', installedVersion: '1.3.1' }),
      expect.objectContaining({ name: 'broken', status: 'failed', error: expect.stringContaining('ERR_PNPM_FETCH_500') }),
      expect.objectContaining({ name: 'cowsay', status: 'installed', installedVersion: '1.6.0' })
    ])
    const installCalls = vi.mocked(runner).mock.calls.filter(call => basename(call[0]) === 'vp' && call[1][0] === 'install')
    expect(installCalls.map(call => call[1])).toEqual([
      ['install', '-g', 'nrm@1.3.1'],
      ['install', '-g', 'broken@1.0.0'],
      ['install', '-g', 'cowsay@1.6.0']
    ])
  })

  it('installs default nrm through the global-package channel and prefers zz on first install', async () => {
    const input = fixture()
    let current = 'npm'
    const runner: ManagerCommandRunner = vi.fn((cmd, args) => {
      if (basename(cmd) === 'nrm' && args[0] === '--version')
        return { stdout: '1.3.1\n', stderr: '', exitCode: 0 }
      if (basename(cmd) === 'nrm' && args[0] === 'ls') {
        return {
          stdout: `${current === 'npm' ? '*' : ' '} npm ---- https://registry.npmjs.org/\n${current === 'zz' ? '*' : ' '} zz ---- https://rcnpm.zhuanspirit.com/\n  taobao ---- https://registry.npmmirror.com/\n`,
          stderr: '',
          exitCode: 0
        }
      }
      if (basename(cmd) === 'nrm' && args[0] === 'use' && args[1] === 'zz')
        current = 'zz'
      return { stdout: '', stderr: '', exitCode: 0 }
    })
    const runtime = createAggressiveRuntime({ ...input.runtimeOptions, runner })

    expect(await runtime.migrateGlobals({ env: {}, snapshot: input.snapshot })).toMatchObject({ ok: true })
    expect(input.state.globalPackageResults).toEqual([
      expect.objectContaining({ name: 'nrm', spec: 'nrm', status: 'installed', installedVersion: '1.3.1' })
    ])
    expect(runner).toHaveBeenCalledWith(expect.stringMatching(/\/vp$/), ['install', '-g', 'nrm'], expect.anything())
    expect(runner).toHaveBeenCalledWith(expect.stringMatching(/\/nrm$/), ['use', 'zz'], expect.anything())
  })

  it('records nrm failure and blocks before ordinary package migration', async () => {
    const input = fixture()
    input.preview.manifest.candidates = [
      nrmCandidate('1.3.1'),
      { name: 'cowsay', spec: 'cowsay@1.6.0', requestedVersion: '1.6.0', required: false, origins: [], bins: ['cowsay'] }
    ]
    const runner: ManagerCommandRunner = vi.fn((_cmd, _args) => ({ stdout: '', stderr: 'ERR_PNPM_FETCH_500 nrm\n', exitCode: 1 }))
    const runtime = createAggressiveRuntime({ ...input.runtimeOptions, runner })

    expect(await runtime.migrateGlobals({ env: {}, snapshot: input.snapshot })).toMatchObject({ ok: false })
    expect(input.state.globalPackageResults).toEqual([expect.objectContaining({ name: 'nrm', status: 'failed' })])
    expect(vi.mocked(runner).mock.calls.some(call => call[1].includes('cowsay@1.6.0'))).toBe(false)
  })

  it('deletes only authorized manager roots and successful Bun package copies', async () => {
    const input = fixture()
    mkdirSync(join(input.home, '.fnm'), { recursive: true })
    writeFileSync(join(input.home, '.fnm', 'sentinel'), 'remove')
    input.snapshot.tools.push({ name: 'bun', exists: true, path: '/usr/local/bin/bun' })
    input.state.globalPackageResults.push({
      name: 'cowsay',
      spec: 'cowsay@1.6.0',
      required: false,
      origins: [{ provider: 'bun', version: '1.6.0', source: 'registry' }],
      status: 'installed',
      installedVersion: '1.6.0'
    }, {
      name: 'broken',
      spec: 'broken@1.0.0',
      required: false,
      origins: [{ provider: 'bun', version: '1.0.0', source: 'registry' }],
      status: 'failed',
      error: 'failed'
    })
    const runner: ManagerCommandRunner = vi.fn(() => ({ stdout: '', stderr: '', exitCode: 0 }))
    const runtime = createAggressiveRuntime({ ...input.runtimeOptions, runner })

    const result = await runtime.cleanup({ env: {}, snapshot: input.snapshot })
    expect(result.ok).toBe(true)
    expect(existsSync(join(input.home, '.fnm'))).toBe(false)
    expect(existsSync(join(input.home, '.proto'))).toBe(true)
    expect(runner).toHaveBeenCalledWith('/usr/local/bin/bun', ['remove', '--global', 'cowsay'], expect.anything())
    expect(runner).not.toHaveBeenCalledWith('/usr/local/bin/bun', ['remove', '--global', 'broken'], expect.anything())
    expect(input.state.cleanupResult).toMatchObject({ bunRemoved: ['cowsay'], bunFailed: [] })
  })

  it('continues cleanup and returns nonzero state for partial Bun failures', async () => {
    const input = fixture()
    mkdirSync(join(input.home, '.fnm'), { recursive: true })
    input.state.globalPackageResults.push({
      name: 'cowsay',
      spec: 'cowsay@1.6.0',
      required: false,
      origins: [{ provider: 'bun', version: '1.6.0', source: 'registry' }],
      status: 'installed'
    })
    const runtime = createAggressiveRuntime(input.runtimeOptions)
    const result = await runtime.cleanup({ env: {}, snapshot: input.snapshot })
    expect(result.ok).toBe(false)
    expect(existsSync(join(input.home, '.fnm'))).toBe(false)
    expect(result.message).toContain('cowsay')
    expect(input.state.cleanupResult?.bunFailed).toEqual([{ package: 'cowsay', error: '清理时找不到 Bun 命令' }])
  })
})
