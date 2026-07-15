import type { AssetCacheEntry, AssetRequirement, ConservativePlanPreview, EnvironmentSnapshot, StepResult } from '../../types'
import type { ManagerAdapter, ManagerCommandRunner } from '../managers/adapter'
import type { DownloadRunner } from '../network/download-manager'
import type { DownloadProgressRenderer } from '../network/download-progress'
import type { ConservativeRuntime } from './conservative-execution'

import { existsSync, mkdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

import { PACKAGE_REGISTRY_ENV, PACKAGE_REGISTRY_URL, TOOLCHAIN_MATRIX } from '../../constants'
import { createFnmAdapter, createNvmAdapter, inspectManagedNode } from '../managers/adapter'
import { installFnmBinary, installLegacyNrm, installManagedNode, installPairPnpm, setManagerDefault } from '../managers/install'
import { installFixedRuntimeWrapper } from '../migration/wrappers'
import { readAssetCacheManifest, writeAssetCacheManifest } from '../network/cache'
import { evaluateAssetGate } from '../network/gate'
import { stagePackageAssets } from '../network/package-stage'
import { prefetchCurlAssets } from '../network/prefetch'
import { configureNrmSources, parseNrmList } from '../registry'
import { run } from '../run'
import { buildSnippet, upsertMarkerBlock } from '../shell'
import { createBackup, fileSha256, restoreBackup } from '../transaction/backup'

export interface ConservativeRuntimeOptions {
  snapshot: EnvironmentSnapshot
  preview: ConservativePlanPreview
  home: string
  cacheDir: string
  stageDir: string
  backupDir: string
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
  downloadRunner?: DownloadRunner
  progressRenderer?: DownloadProgressRenderer
}

function result(operation: () => void, label: string): Promise<StepResult> {
  try {
    operation()
    return Promise.resolve({ ok: true, message: label })
  }
  catch (error) {
    return Promise.resolve({ ok: false, message: error instanceof Error ? error.message : String(error) })
  }
}

function existingManagerPath(snapshot: EnvironmentSnapshot, manager: 'nvm' | 'fnm'): string | undefined {
  return snapshot.managers.find(item => item.name === manager && item.exists)?.path
}

function requiredEntry(entries: readonly AssetCacheEntry[], id: string): AssetCacheEntry {
  const entry = entries.find(item => item.assetId === id)
  if (!entry)
    throw new Error(`verified asset missing from cache: ${id}`)
  return entry
}

function shellConfig(preview: ConservativePlanPreview, snapshot: EnvironmentSnapshot): void {
  snapshot.shells.forEach((shell) => {
    if (shell.shell === 'unknown')
      return
    const shellType = shell.shell
    const tool = preview.manager === 'fnm' ? 'fnm' : 'nvm-auto-switch'
    shell.rcFiles.forEach(rcfile => upsertMarkerBlock(rcfile, tool, shellType))
    if (preview.nrmProvider === 'bun')
      shell.rcFiles.forEach(rcfile => upsertMarkerBlock(rcfile, 'nlab-global', shellType))
  })
}

function verifyShellSnippet(preview: ConservativePlanPreview, snapshot: EnvironmentSnapshot): void {
  snapshot.shells.forEach((shell) => {
    if (shell.shell === 'unknown')
      return
    const tool = preview.manager === 'fnm' ? 'fnm' : 'nvm-auto-switch'
    const expected = buildSnippet(tool, shell.shell)
    if (!shell.rcFiles.some(path => existsSync(path)))
      throw new Error(`shell config missing for ${shell.shell}`)
    if (!expected)
      throw new Error(`shell hook could not be generated for ${shell.shell}`)
  })
}

function verifyFreshShells(
  preview: ConservativePlanPreview,
  snapshot: EnvironmentSnapshot,
  env: Record<string, string | undefined>,
  runner: ManagerCommandRunner
): void {
  snapshot.shells.forEach((shell) => {
    if (shell.shell === 'unknown')
      return
    shell.rcFiles.forEach((rcfile) => {
      const expectedCommand = preview.manager
      const script = shell.shell === 'fish'
        ? 'source "$NLAB_RCFILE"; type -q "$NLAB_MANAGER"'
        : 'source "$NLAB_RCFILE"; command -v "$NLAB_MANAGER" >/dev/null'
      const args = shell.shell === 'fish' ? ['--no-config', '-c', script] : shell.shell === 'zsh' ? ['-df', '-c', script] : ['--noprofile', '--norc', '-c', script]
      const checked = runner(shell.shell, args, {
        allowFail: true,
        env: { ...env, NLAB_RCFILE: rcfile, NLAB_MANAGER: expectedCommand },
        timeout: 15_000
      })
      if (checked.exitCode !== 0)
        throw new Error(`fresh ${shell.shell} verification failed for ${rcfile}`)
    })
  })
}

// Composition root for stateful manager operations; focused helpers own parsing and validation.
// eslint-disable-next-line nlab/nested_complexity
export function createConservativeRuntime(options: ConservativeRuntimeOptions): ConservativeRuntime {
  const runner = options.runner ?? run
  const downloadRunner = options.downloadRunner ?? ((cmd, args, opts) => Promise.resolve(runner(cmd, args, opts)))
  let entries: AssetCacheEntry[] = []
  let adapter: ManagerAdapter | undefined
  let managerPath = existingManagerPath(options.snapshot, options.preview.manager)
  const backupPaths = options.snapshot.shells.flatMap(shell => shell.rcFiles)
  const observedHashes: Record<string, string | undefined> = {}

  const getAdapter = (): ManagerAdapter => {
    if (adapter)
      return adapter
    if (!managerPath)
      throw new Error(`${options.preview.manager} path is unavailable`)
    adapter = options.preview.manager === 'fnm' ? createFnmAdapter(managerPath, runner) : createNvmAdapter(managerPath, runner)
    return adapter
  }

  const verifyConsumers = (assets: readonly AssetRequirement[]): string[] => assets.flatMap((asset) => {
    if (asset.consumer === 'corepack') {
      const pair = options.preview.pairs.find(item => item.pnpm === asset.url.match(/pnpm-(\d+\.\d+\.\d+)/)?.[1] && item.pnpmProvider === 'corepack')
      if (!pair)
        return []
      mkdirSync(options.stageDir, { recursive: true, mode: 0o700 })
      const output = join(options.stageDir, `${asset.id}.tgz`)
      const packed = getAdapter().exec(pair.node, 'corepack', ['pack', `pnpm@${pair.pnpm}`, '--output', output], PACKAGE_REGISTRY_ENV)
      return packed.exitCode === 0 && existsSync(output) ? [asset.id] : []
    }
    if (asset.consumer === 'bun' && asset.packageSpec) {
      const bunPath = options.snapshot.tools.find(tool => tool.name === 'bun' && tool.exists)?.path
      if (!bunPath)
        return []
      const bunInstall = join(options.stageDir, asset.id, 'bun-install')
      const staged = runner(bunPath, ['add', '-g', asset.packageSpec, `--registry=${PACKAGE_REGISTRY_URL}`], {
        allowFail: true,
        env: { ...options.env, BUN_INSTALL: bunInstall },
        timeout: 300_000
      })
      return staged.exitCode === 0 && existsSync(join(bunInstall, 'bin', 'nrm')) ? [asset.id] : []
    }
    return []
  })

  const configureBunNrm = (): void => {
    const bunPath = options.snapshot.tools.find(tool => tool.name === 'bun' && tool.exists)?.path
    if (!bunPath)
      throw new Error('selected Bun nrm provider is unavailable')
    const install = runner(bunPath, ['add', '-g', 'nrm@1.3.1', `--registry=${PACKAGE_REGISTRY_URL}`], { allowFail: true, env: options.env, timeout: 300_000 })
    if (install.exitCode !== 0)
      throw new Error('Bun global nrm install failed')
    const bin = runner(bunPath, ['pm', 'bin', '-g'], { allowFail: true, env: options.env, timeout: 15_000 })
    const nrmLink = join(bin.stdout.trim(), 'nrm')
    if (bin.exitCode !== 0 || !existsSync(nrmLink))
      throw new Error('Bun global nrm binary is unavailable')
    const entry = realpathSync(nrmLink)
    const wrapperPath = join(options.home, '.local', 'share', 'nlab-node-env-init', 'bin', 'nrm')
    installFixedRuntimeWrapper(bunPath, entry, wrapperPath)
    const bunAdapter: ManagerAdapter = {
      name: 'fnm',
      exec: (_version, command, args = []) => runner(command === 'nrm' ? wrapperPath : command, args, { allowFail: true, env: options.env, timeout: 30_000 })
    }
    const list = bunAdapter.exec('', 'nrm', ['ls'])
    configureNrmSources({ adapter: bunAdapter, nodeVersion: '', state: list.exitCode === 0 ? parseNrmList(list.stdout) : { sources: {} }, firstInstall: false })
  }

  return {
    prefetch: async (assets) => {
      const curl = await prefetchCurlAssets(assets, options.cacheDir, options.env, readAssetCacheManifest(options.cacheDir), { runner: downloadRunner, renderer: options.progressRenderer })
      entries = curl.entries
      writeAssetCacheManifest(options.cacheDir, entries)
      const packages = stagePackageAssets(assets, options.stageDir, options.env, runner)
      const gate = evaluateAssetGate(assets, curl, packages, verifyConsumers(assets))
      return gate.state === 'blocked'
        ? { ok: false, message: `asset gate blocked: ${gate.failedAssetIds.join(', ')}` }
        : { ok: true, message: `asset gate ${gate.state}` }
    },
    backup: () => result(() => {
      createBackup(backupPaths, options.backupDir)
      backupPaths.forEach((path) => {
        observedHashes[path] = fileSha256(path)
      })
    }, options.backupDir),
    restoreBackup: () => result(() => {
      restoreBackup(options.backupDir, observedHashes)
    }, 'shell backup restored'),
    installManager: () => result(() => {
      const asset = requiredEntry(entries, options.preview.installManager ? 'fnm-1.39.0' : '')
      managerPath = installFnmBinary(asset, join(options.home, '.fnm', 'bin'), options.env, runner)
      adapter = createFnmAdapter(managerPath, runner)
    }, 'fnm installed'),
    installNode: version => result(() => {
      if (!managerPath)
        throw new Error('manager path unavailable before Node install')
      installManagedNode(options.preview.manager, managerPath, version, options.env, runner)
    }, `Node ${version} installed`),
    installPnpm: (node, pnpm, provider) => result(() => {
      installPairPnpm(getAdapter(), { node, pnpm, legacy: node.startsWith('14.') || node.startsWith('16.'), installed: true, pnpmProvider: provider })
    }, `pnpm ${pnpm} installed for Node ${node}`),
    configureDefault: version => result(() => {
      if (!managerPath)
        throw new Error('manager path unavailable before default configuration')
      setManagerDefault(options.preview.manager, managerPath, version, options.env, runner)
    }, `default ${version}`),
    configureNrm: provider => result(() => {
      if (provider === 'bun') {
        configureBunNrm()
        return
      }
      const selectedAdapter = getAdapter()
      TOOLCHAIN_MATRIX.forEach((pair) => {
        const existing = selectedAdapter.exec(pair.node, 'nrm', ['--version']).exitCode === 0
        if (!existing)
          installLegacyNrm(selectedAdapter, pair.node)
        const list = selectedAdapter.exec(pair.node, 'nrm', ['ls'])
        const state = list.exitCode === 0 ? parseNrmList(list.stdout) : { sources: {} }
        configureNrmSources({ adapter: selectedAdapter, nodeVersion: pair.node, state, firstInstall: !existing })
      })
    }, `nrm configured via ${provider}`),
    configureShell: () => result(() => {
      backupPaths.forEach((path) => {
        if (fileSha256(path) !== observedHashes[path])
          throw new Error(`concurrent modification detected before shell mutation: ${path}`)
      })
      try {
        shellConfig(options.preview, options.snapshot)
      }
      finally {
        backupPaths.forEach((path) => {
          observedHashes[path] = fileSha256(path)
        })
      }
    }, 'shell configured'),
    verify: () => result(() => {
      const selectedAdapter = getAdapter()
      options.preview.pairs.forEach((pair) => {
        const actual = inspectManagedNode(selectedAdapter, pair)
        if (!actual || actual.version !== pair.node || actual.pnpm?.version !== pair.pnpm)
          throw new Error(`toolchain verification failed for Node ${pair.node}/pnpm ${pair.pnpm}`)
      })
      verifyShellSnippet(options.preview, options.snapshot)
      verifyFreshShells(options.preview, options.snapshot, options.env, runner)
    }, 'fresh shell verification passed')
  }
}
