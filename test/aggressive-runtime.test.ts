import type { ManagerCommandRunner } from '../src/lib/managers/adapter'
import type { AggressivePlanPreview, EnvironmentSnapshot } from '../src/types'

import { chmodSync, existsSync, mkdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { buildAggressiveExecutionPlan } from '../src/lib/plans/aggressive-execution'
import { createAggressiveRuntime } from '../src/lib/plans/aggressive-runtime'
import { run } from '../src/lib/run'
import { executePlan } from '../src/lib/transaction/plan'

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
    managers: [{ name: 'proto', exists: true, path: join(home, '.proto', 'bin', 'proto') }],
    baselineNodes: [],
    tools: [],
    projectDeclarations: {},
    network: { state: 'ready', proxyUsed: false }
  }
  const preview: AggressivePlanPreview = {
    vitePlusVersion: '0.2.4',
    currentNode: '26.5.0',
    defaultNode: '26.5.0',
    preserveDefault: false,
    globalProvider: 'vite-plus',
    nrmInitiallyPresent: false,
    manifest: { schemaVersion: 1, packages: [], exceptions: [], binConflicts: {} },
    references: [],
    oldManagerPaths: [],
    legacyProtoPaths: [join(home, '.proto')]
  }
  const runtimeOptions = {
    snapshot,
    preview,
    home,
    cwd,
    vitePlusHome,
    cacheDir: join(home, 'cache'),
    stageDir: join(home, 'stage'),
    backupDir: join(home, 'backup'),
    env: { HOME: home }
  }
  return { home, cwd, vitePlusHome, rcfile, original, snapshot, preview, runtimeOptions }
}

describe('aggressive Vite+ runtime safety boundary', () => {
  it('detaches legacy proto PATH but always preserves .proto data', async () => {
    const input = fixture()
    const runtime = createAggressiveRuntime(input.runtimeOptions)
    const context = { env: {}, snapshot: input.snapshot }

    expect((await runtime.backup(context)).ok).toBe(true)
    expect((await runtime.detachManagers(context)).ok).toBe(true)
    expect(readFileSync(input.rcfile, 'utf8')).toBe('# user\n')
    expect(readFileSync(join(input.home, '.proto', 'sentinel'), 'utf8')).toBe('keep')

    expect((await runtime.restoreManagers(context)).ok).toBe(true)
    expect(readFileSync(input.rcfile, 'utf8')).toBe(input.original)
    expect(existsSync(join(input.home, '.proto'))).toBe(true)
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

  it('writes only the Vite+ authority block for the Vite+ provider', async () => {
    const input = fixture()
    const runtime = createAggressiveRuntime(input.runtimeOptions)
    const context = { env: {}, snapshot: input.snapshot }

    expect((await runtime.backup(context)).ok).toBe(true)
    expect((await runtime.detachManagers(context)).ok).toBe(true)
    expect((await runtime.enableVitePlus(context)).ok).toBe(true)
    const content = readFileSync(input.rcfile, 'utf8')
    expect(content).toContain('nlab-node-env-init vite-plus >>>')
    expect(content).toContain('$VP_HOME/env')
    expect(content).not.toContain('nlab-node-env-init proto >>>')
    expect(content).not.toContain('nlab-node-env-init nlab-global >>>')
  })

  it('accepts the Vite+ shell function while keeping node and pnpm on exact shims', async () => {
    const input = fixture()
    input.snapshot.shells = [{ shell: 'bash', rcFiles: [input.rcfile], managedHook: false }]
    const bin = join(input.vitePlusHome, 'bin')
    mkdirSync(bin, { recursive: true })
    ;['node', 'pnpm', 'vp'].forEach((name) => {
      const path = join(bin, name)
      writeFileSync(path, name === 'vp' ? '#!/bin/sh\nprintf "vite-plus/0.2.4\\n"\n' : '#!/bin/sh\nexit 0\n')
      chmodSync(path, 0o755)
    })
    writeFileSync(join(input.vitePlusHome, 'env'), [
      'export PATH="$VP_HOME/bin:$PATH"',
      'vp() { "$VP_HOME/bin/vp" "$@"; }'
    ].join('\n'))
    const runner: ManagerCommandRunner = (cmd, args, options) => {
      if (cmd === 'bash')
        return run(cmd, args, options)
      if ((basename(cmd) === 'node' || basename(cmd) === 'pnpm') && options.cwd) {
        const node = readFileSync(join(options.cwd, '.node-version'), 'utf8').trim()
        const manifest = JSON.parse(readFileSync(join(options.cwd, 'package.json'), 'utf8')) as {
          packageManager?: string
          devEngines?: { packageManager?: { version?: string } }
        }
        const pnpm = manifest.packageManager?.replace('pnpm@', '') ?? manifest.devEngines?.packageManager?.version ?? '11.13.0'
        return { stdout: `${basename(cmd) === 'node' ? `v${node}` : pnpm}\n`, stderr: '', exitCode: 0 }
      }
      return { stdout: '', stderr: '', exitCode: 0 }
    }
    const runtime = createAggressiveRuntime({ ...input.runtimeOptions, runner })
    const context = { env: {}, snapshot: input.snapshot }

    expect((await runtime.installToolchains(context)).ok).toBe(true)
    expect((await runtime.enableVitePlus(context)).ok).toBe(true)
    expect(await runtime.verify(context)).toEqual({ ok: true, message: 'aggressive Vite+ toolchain verified' })
  })

  it('restores shell bytes when Vite+ installation cannot find a verified asset', async () => {
    const input = fixture()
    const choices = { mode: 'aggressive' as const, globalProvider: 'vite-plus' as const, cleanupOldEnv: false }
    const runtime = createAggressiveRuntime(input.runtimeOptions)
    const plan = buildAggressiveExecutionPlan({ snapshot: input.snapshot, choices, preview: input.preview, assets: [], runtime })
    const outcome = await executePlan(plan, { env: {}, snapshot: input.snapshot })

    expect(outcome).toMatchObject({ ok: false, failedStep: 'install-vite-plus' })
    expect(readFileSync(input.rcfile, 'utf8')).toBe(input.original)
    expect(existsSync(input.vitePlusHome)).toBe(false)
    expect(existsSync(join(input.home, '.proto', 'sentinel'))).toBe(true)
  })

  it('restores existing Vite+ symlinks and removes newly created shims on rollback', async () => {
    const input = fixture()
    const bin = join(input.vitePlusHome, 'bin')
    mkdirSync(bin, { recursive: true })
    symlinkSync('old-current', join(input.vitePlusHome, 'current'))
    symlinkSync('../old-current/bin/vp', join(bin, 'vp'))
    symlinkSync('../old-runtime/bin/node', join(bin, 'node'))
    const runner: ManagerCommandRunner = (cmd, args, options) => {
      if (cmd === join(bin, 'vp') && args[0] === 'install' && args[1] === '-g') {
        rmSync(join(bin, 'node'))
        symlinkSync('../new-runtime/bin/node', join(bin, 'node'))
        symlinkSync('../new-runtime/bin/pnpm', join(bin, 'pnpm'))
        symlinkSync('../new-runtime/bin/pnpx', join(bin, 'pnpx'))
      }
      if ((basename(cmd) === 'node' || basename(cmd) === 'pnpm') && options.cwd) {
        const node = readFileSync(join(options.cwd, '.node-version'), 'utf8').trim()
        const manifest = JSON.parse(readFileSync(join(options.cwd, 'package.json'), 'utf8')) as {
          packageManager?: string
          devEngines?: { packageManager?: { version?: string } }
        }
        const pnpm = manifest.packageManager?.replace('pnpm@', '') ?? manifest.devEngines?.packageManager?.version ?? '11.13.0'
        return { stdout: `${basename(cmd) === 'node' ? `v${node}` : pnpm}\n`, stderr: '', exitCode: 0 }
      }
      return { stdout: '', stderr: '', exitCode: 0 }
    }
    const runtime = createAggressiveRuntime({ ...input.runtimeOptions, runner })
    const context = { env: {}, snapshot: input.snapshot }

    expect((await runtime.backup(context)).ok).toBe(true)
    expect((await runtime.installToolchains(context)).ok).toBe(true)
    expect(readlinkSync(join(bin, 'node'))).toBe('../new-runtime/bin/node')
    expect((await runtime.rollbackVitePlus(context)).ok).toBe(true)
    expect(readlinkSync(join(input.vitePlusHome, 'current'))).toBe('old-current')
    expect(readlinkSync(join(bin, 'vp'))).toBe('../old-current/bin/vp')
    expect(readlinkSync(join(bin, 'node'))).toBe('../old-runtime/bin/node')
    expect(existsSync(join(bin, 'pnpm'))).toBe(false)
    expect(existsSync(join(bin, 'pnpx'))).toBe(false)
  })
})
