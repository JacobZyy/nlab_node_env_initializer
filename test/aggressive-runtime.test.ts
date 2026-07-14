import type { ManagerCommandRunner } from '../src/lib/managers/adapter'
import type { AggressivePlanPreview, EnvironmentSnapshot } from '../src/types'

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { buildAggressiveExecutionPlan } from '../src/lib/plans/aggressive-execution'
import { createAggressiveRuntime } from '../src/lib/plans/aggressive-runtime'
import { executePlan } from '../src/lib/transaction/plan'

const noopRenderer = { handle: () => {}, stop: () => {} }

function fixture() {
  const home = join(tmpdir(), `nlab-aggressive-runtime-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  mkdirSync(home)
  const rcfile = join(home, '.zshrc')
  const original = 'export PATH="$HOME/.fnm/bin:$PATH"\neval "$(fnm env --use-on-cd --shell zsh)"\n# user\n'
  writeFileSync(rcfile, original)
  const snapshot: EnvironmentSnapshot = {
    platform: { os: 'linux', arch: 'x64' },
    shells: [{ shell: 'zsh', rcFiles: [rcfile], managedHook: false }],
    pathEntries: [],
    managers: [],
    baselineNodes: [],
    tools: [],
    projectDeclarations: {},
    network: { state: 'ready', proxyUsed: false }
  }
  const preview: AggressivePlanPreview = {
    protoVersion: '0.58.2',
    currentNode: '26.5.0',
    defaultNode: '26.5.0',
    preserveDefault: false,
    globalProvider: 'proto',
    nrmInitiallyPresent: false,
    manifest: { schemaVersion: 1, packages: [], exceptions: [], binConflicts: {} },
    references: [],
    oldManagerPaths: []
  }
  return { home, rcfile, original, snapshot, preview }
}

describe('aggressive runtime rollback', () => {
  it('backs up both existing proto binaries', async () => {
    const input = fixture()
    const protoBin = join(input.home, '.proto', 'bin')
    mkdirSync(protoBin, { recursive: true })
    writeFileSync(join(protoBin, 'proto'), 'old proto')
    writeFileSync(join(protoBin, 'proto-shim'), 'old proto-shim')
    const backupDir = join(input.home, 'backup')
    const runtime = createAggressiveRuntime({
      ...input,
      cacheDir: join(input.home, 'cache'),
      stageDir: join(input.home, 'stage'),
      backupDir,
      env: { HOME: input.home }
    })

    const backup = await runtime.backup({ env: {}, snapshot: input.snapshot })
    const manifest = readFileSync(join(backupDir, 'manifest.json'), 'utf8')

    expect(backup.ok).toBe(true)
    expect(manifest).toContain(join(protoBin, 'proto'))
    expect(manifest).toContain(join(protoBin, 'proto-shim'))
  })

  it('restores detached shell bytes when proto installation fails', async () => {
    const input = fixture()
    const choices = { mode: 'aggressive' as const, globalProvider: 'proto' as const, cleanupOldEnv: false }
    const runtime = createAggressiveRuntime({
      ...input,
      cacheDir: join(input.home, 'cache'),
      stageDir: join(input.home, 'stage'),
      backupDir: join(input.home, 'backup'),
      env: { HOME: input.home }
    })
    const plan = buildAggressiveExecutionPlan({ snapshot: input.snapshot, choices, preview: input.preview, assets: [], runtime })
    const outcome = await executePlan(plan, { env: {}, snapshot: input.snapshot })
    expect(outcome).toMatchObject({ ok: false, failedStep: 'install-proto' })
    expect(readFileSync(input.rcfile, 'utf8')).toBe(input.original)
    expect(existsSync(join(input.home, '.proto', '.prototools'))).toBe(false)
  })

  it('runs the locked proto transaction through consumer staging and exact pair verification', async () => {
    const input = fixture()
    input.snapshot.shells = []
    input.preview.nrmInitiallyPresent = false
    input.preview.manifest.packages = [{ name: 'nrm', version: '1.3.1', source: 'registry', manager: 'nvm', bins: ['nrm'], native: false, engineCompatible: true }]
    const archive = 'fixture proto archive'
    const digest = createHash('sha256').update(archive).digest('hex')
    const pnpmByNode: Record<string, string> = { '14.21.3': '7.4.1', '16.19.0': '7.4.1', '20.11.0': '9.7.0', '22.21.0': '10.12.4', '24.15.0': '10.12.4' }
    // eslint-disable-next-line complexity
    const runner: ManagerCommandRunner = vi.fn((cmd, args, options) => {
      if (cmd === 'curl') {
        const output = args[args.indexOf('--output') + 1]!
        writeFileSync(output, archive)
      }
      if (cmd === 'tar') {
        const destination = args[args.indexOf('-C') + 1]!
        mkdirSync(destination, { recursive: true })
        writeFileSync(join(destination, 'proto'), 'fixture')
        writeFileSync(join(destination, 'proto-shim'), 'fixture')
      }
      if (args[0] === 'pin' && options.env?.PROTO_HOME) {
        const config = join(options.env.PROTO_HOME, '.prototools')
        writeFileSync(config, `${readFileSync(config, 'utf8')}node = "${args.at(-1)}"\n`)
      }
      const commandIndex = args.indexOf('--')
      const command = commandIndex >= 0 ? args.slice(commandIndex + 1).join(' ') : ''
      const node = options.env?.PROTO_NODE_VERSION ?? '24.15.0'
      const nodePath = join(input.home, 'proto-runtime', node, 'bin', 'node')
      if (command === 'which node') {
        mkdirSync(join(input.home, 'proto-runtime', node, 'bin'), { recursive: true })
        writeFileSync(nodePath, 'runtime')
        return { stdout: `${nodePath}\n`, stderr: '', exitCode: 0 }
      }
      if (command === 'which pnpm')
        return { stdout: `/proto/${node}/bin/pnpm\n`, stderr: '', exitCode: 0 }
      if (command === 'which pnpx')
        return { stdout: `/proto/${node}/bin/pnpx\n`, stderr: '', exitCode: 0 }
      if (command === 'which corepack')
        return { stdout: '', stderr: '', exitCode: 1 }
      if (command === 'node --version')
        return { stdout: `v${node}\n`, stderr: '', exitCode: 0 }
      if (command === 'pnpm --version')
        return { stdout: `${pnpmByNode[node] ?? '10.12.4'}\n`, stderr: '', exitCode: 0 }
      if (command.startsWith('npm install --prefix')) {
        const prefix = args[args.indexOf('--prefix') + 1]!
        mkdirSync(join(prefix, 'node_modules'), { recursive: true })
      }
      if (command.startsWith('npm install -g')) {
        const packageRoot = join(input.home, 'proto-globals')
        mkdirSync(join(packageRoot, 'nrm'), { recursive: true })
        writeFileSync(join(packageRoot, 'nrm', 'package.json'), JSON.stringify({ name: 'nrm', bin: { nrm: 'index.js' } }))
        writeFileSync(join(packageRoot, 'nrm', 'index.js'), '#!/usr/bin/env node\n')
      }
      if (command === 'npm root -g')
        return { stdout: `${join(input.home, 'proto-globals')}\n`, stderr: '', exitCode: 0 }
      if (cmd.endsWith('/nrm') && args.join(' ') === 'ls')
        return { stdout: '', stderr: '', exitCode: 0 }
      return { stdout: '', stderr: '', exitCode: 0 }
    })
    const assets = [
      { id: 'proto-0.58.2', required: true, consumer: 'curl' as const, source: 'official-artifact' as const, url: 'https://fixture.invalid/proto.tar.xz', integrity: { algorithm: 'sha256' as const, value: digest } },
      { id: 'proto-node-plugin-0.17.9', required: true, consumer: 'proto' as const, source: 'official-plugin' as const, url: 'https://fixture.invalid/plugin' },
      { id: 'global-nrm-1.3.1', required: true, consumer: 'proto' as const, source: 'package-registry' as const, url: 'https://fixture.invalid/nrm', packageSpec: 'nrm@1.3.1' }
    ]
    const choices = { mode: 'aggressive' as const, globalProvider: 'proto' as const, cleanupOldEnv: false }
    const runtime = createAggressiveRuntime({
      ...input,
      cacheDir: join(input.home, 'cache'),
      stageDir: join(input.home, 'stage'),
      backupDir: join(input.home, 'backup'),
      env: { HOME: input.home },
      runner,
      progressRenderer: noopRenderer
    })
    const plan = buildAggressiveExecutionPlan({ snapshot: input.snapshot, choices, preview: input.preview, assets, runtime })
    const outcome = await executePlan(plan, { env: {}, snapshot: input.snapshot })
    expect(outcome.ok).toBe(true)
    expect(readFileSync(join(input.home, '.proto', '.prototools'), 'utf8')).toContain('auto-install = true')
    expect(existsSync(join(input.home, '.local', 'share', 'nlab-node-env-init', 'bin', 'nrm'))).toBe(true)
    expect(runner).toHaveBeenCalledWith(expect.stringContaining('/proto'), ['pin', '--to', 'global', 'node', '26.5.0'], expect.anything())
    expect(runner).toHaveBeenCalledWith(
      expect.stringContaining('/proto'),
      ['exec', 'node@26.5.0', '--', 'npm', 'install', '--prefix', join(input.home, 'stage', 'proto-global-verify'), '--ignore-scripts', 'nrm@1.3.1', '--registry=https://rcnpm.zhuanspirit.com/'],
      expect.objectContaining({ stream: true })
    )
    expect(runner).toHaveBeenCalledWith(
      expect.stringContaining('/proto'),
      ['exec', 'node@26.5.0', '--', 'npm', 'install', '-g', 'nrm@1.3.1', '--registry=https://rcnpm.zhuanspirit.com/'],
      expect.objectContaining({ stream: true })
    )
  })

  it('restores managed wrappers and nrm config after migration rollback', async () => {
    const input = fixture()
    input.snapshot.shells = []
    input.preview.manifest.packages = [{ name: 'nrm', version: '1.3.1', source: 'registry', manager: 'nvm', bins: ['nrm'], native: false, engineCompatible: true }]
    const packageRoot = join(input.home, 'proto-globals')
    const nodePath = join(input.home, 'proto-runtime', 'bin', 'node')
    const nrmConfigPath = join(input.home, '.nrmrc')
    const managedNrmPath = join(input.home, '.local', 'share', 'nlab-node-env-init', 'bin', 'nrm')
    mkdirSync(join(packageRoot, 'nrm'), { recursive: true })
    mkdirSync(join(input.home, 'proto-runtime', 'bin'), { recursive: true })
    writeFileSync(nodePath, 'runtime')
    writeFileSync(join(packageRoot, 'nrm', 'package.json'), JSON.stringify({ name: 'nrm', bin: { nrm: 'index.js' } }))
    writeFileSync(join(packageRoot, 'nrm', 'index.js'), '#!/usr/bin/env node\n')
    writeFileSync(nrmConfigPath, 'original nrm config\n')
    const runner: ManagerCommandRunner = vi.fn((cmd, args) => {
      const commandIndex = args.indexOf('--')
      const command = commandIndex >= 0 ? args.slice(commandIndex + 1).join(' ') : ''
      if (command === 'which node')
        return { stdout: `${nodePath}\n`, stderr: '', exitCode: 0 }
      if (command === 'npm root -g')
        return { stdout: `${packageRoot}\n`, stderr: '', exitCode: 0 }
      if (cmd === managedNrmPath && args[0] !== 'ls')
        writeFileSync(nrmConfigPath, `changed by nrm ${args.join(' ')}\n`)
      return { stdout: '', stderr: '', exitCode: 0 }
    })
    const backupDir = join(input.home, 'backup')
    const runtime = createAggressiveRuntime({
      ...input,
      cacheDir: join(input.home, 'cache'),
      stageDir: join(input.home, 'stage'),
      backupDir,
      env: { HOME: input.home },
      runner
    })
    const context = { env: {}, snapshot: input.snapshot }

    expect((await runtime.backup(context)).ok).toBe(true)
    expect((await runtime.migrateGlobals('proto', context)).ok).toBe(true)
    expect(existsSync(managedNrmPath)).toBe(true)
    expect(readFileSync(nrmConfigPath, 'utf8')).not.toBe('original nrm config\n')

    expect((await runtime.restoreBackup(context)).ok).toBe(true)
    expect(existsSync(managedNrmPath)).toBe(false)
    expect(readFileSync(nrmConfigPath, 'utf8')).toBe('original nrm config\n')
  })

  it('still rejects an external proto config change before enable', async () => {
    const input = fixture()
    const runtime = createAggressiveRuntime({
      ...input,
      cacheDir: join(input.home, 'cache'),
      stageDir: join(input.home, 'stage'),
      backupDir: join(input.home, 'backup'),
      env: { HOME: input.home }
    })
    const context = { env: {}, snapshot: input.snapshot }
    const configPath = join(input.home, '.proto', '.prototools')

    expect((await runtime.backup(context)).ok).toBe(true)
    expect((await runtime.configureProtoBootstrap(context)).ok).toBe(true)
    writeFileSync(configPath, 'external change\n')

    const enabled = await runtime.enableProto(context)

    expect(enabled.ok).toBe(false)
    expect(enabled.message).toBe(`concurrent modification detected before mutation: ${configPath}`)
    expect(readFileSync(configPath, 'utf8')).toBe('external change\n')
  })

  it('reports the underlying proto consumer verification failure', async () => {
    const input = fixture()
    const archive = 'fixture proto archive'
    const digest = createHash('sha256').update(archive).digest('hex')
    const runner: ManagerCommandRunner = vi.fn((cmd, args) => {
      if (cmd === 'curl') {
        const output = args[args.indexOf('--output') + 1]!
        writeFileSync(output, archive)
        return { stdout: '', stderr: '', exitCode: 0 }
      }
      if (cmd === 'tar')
        return { stdout: '', stderr: 'invalid archive', exitCode: 1 }
      return { stdout: '', stderr: '', exitCode: 0 }
    })
    const assets = [
      { id: 'proto-0.58.2', required: true, consumer: 'curl' as const, source: 'official-artifact' as const, url: 'https://fixture.invalid/proto.tar.xz', integrity: { algorithm: 'sha256' as const, value: digest } },
      { id: 'proto-node-plugin-0.17.9', required: true, consumer: 'proto' as const, source: 'official-plugin' as const, url: 'https://fixture.invalid/plugin' }
    ]
    const choices = { mode: 'aggressive' as const, globalProvider: 'proto' as const, cleanupOldEnv: false }
    const runtime = createAggressiveRuntime({
      ...input,
      cacheDir: join(input.home, 'cache'),
      stageDir: join(input.home, 'stage'),
      backupDir: join(input.home, 'backup'),
      env: { HOME: input.home },
      runner,
      progressRenderer: noopRenderer
    })
    const plan = buildAggressiveExecutionPlan({ snapshot: input.snapshot, choices, preview: input.preview, assets, runtime })

    const outcome = await executePlan(plan, { env: {}, snapshot: input.snapshot })

    expect(outcome).toMatchObject({ ok: false, failedStep: 'prefetch-assets' })
    expect(outcome.error).toContain('proto consumer verification failed: unpack proto failed')
  })
})
