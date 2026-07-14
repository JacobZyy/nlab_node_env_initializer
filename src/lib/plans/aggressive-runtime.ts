import type { AggressivePlanPreview, AssetCacheEntry, EnvironmentSnapshot, StepResult } from '../../types'
import type { ManagerAdapter, ManagerCommandRunner } from '../managers/adapter'
import type { DownloadRunner } from '../network/download-manager'
import type { DownloadProgressRenderer } from '../network/download-progress'
import type { AssetGateResult } from '../network/gate'
import type { AggressiveRuntime } from './aggressive-execution'

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { TOOLCHAIN_MATRIX } from '../../constants'
import { createFnmAdapter, createNvmAdapter, createProtoAdapter, inspectManagedNode } from '../managers/adapter'
import { classifyCorepackState } from '../managers/inventory'
import { installProtoBinary, installProtoToolchains, writeProtoConfig } from '../managers/proto'
import { cleanupOldManagerPaths } from '../migration/cleanup'
import { discoverLegacyNodeInstalls } from '../migration/inventory'
import { installManagedCommand } from '../migration/wrappers'
import { readAssetCacheManifest, writeAssetCacheManifest } from '../network/cache'
import { evaluateAssetGate } from '../network/gate'
import { stagePackageAssets } from '../network/package-stage'
import { prefetchCurlAssets } from '../network/prefetch'
import { configureNrmSources, parseNrmList } from '../registry'
import { run } from '../run'
import { detachLegacyManagerConfig, upsertMarkerBlock } from '../shell'
import { createBackup, fileSha256, restoreBackup } from '../transaction/backup'

export interface AggressiveRuntimeOptions {
  snapshot: EnvironmentSnapshot
  preview: AggressivePlanPreview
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function assetGateResult(gate: AssetGateResult, protoConsumerFailure?: string): StepResult {
  if (gate.state !== 'blocked')
    return { ok: true, message: `asset gate ${gate.state}` }
  const cause = protoConsumerFailure ? `proto consumer verification failed: ${protoConsumerFailure}; ` : ''
  return { ok: false, message: `${cause}asset gate blocked: ${gate.failedAssetIds.join(', ')}` }
}

function requiredEntry(entries: readonly AssetCacheEntry[], id: string): AssetCacheEntry {
  const entry = entries.find(item => item.assetId === id)
  if (!entry)
    throw new Error(`verified asset missing from cache: ${id}`)
  return entry
}

function oldAdapters(snapshot: EnvironmentSnapshot, runner: ManagerCommandRunner): Map<'nvm' | 'fnm', ManagerAdapter> {
  const adapters = new Map<'nvm' | 'fnm', ManagerAdapter>()
  snapshot.managers.forEach((manager) => {
    if (!manager.exists || !manager.path)
      return
    if (manager.name === 'nvm')
      adapters.set('nvm', createNvmAdapter(manager.path, runner))
    if (manager.name === 'fnm')
      adapters.set('fnm', createFnmAdapter(manager.path, runner))
  })
  return adapters
}

function packageBinEntries(packageRoot: string, packageName: string): Array<{ name: string, entry: string }> {
  const metadataPath = join(packageRoot, packageName, 'package.json')
  if (!existsSync(metadataPath))
    throw new Error(`installed package metadata missing: ${packageName}`)
  const metadata = JSON.parse(readFileSync(metadataPath, 'utf8')) as { bin?: string | Record<string, string> }
  if (typeof metadata.bin === 'string')
    return [{ name: packageName.replace(/^@[^/]+\//, ''), entry: join(packageRoot, packageName, metadata.bin) }]
  return Object.entries(metadata.bin ?? {}).map(([name, entry]) => ({ name, entry: join(packageRoot, packageName, entry) }))
}

// Stateful migration composition root; all parsers and path guards remain isolated helpers.
// eslint-disable-next-line nlab/nested_complexity
export function createAggressiveRuntime(options: AggressiveRuntimeOptions): AggressiveRuntime {
  const runner = options.runner ?? run
  const downloadRunner = options.downloadRunner ?? ((cmd, args, opts) => Promise.resolve(runner(cmd, args, opts)))
  const adapters = oldAdapters(options.snapshot, runner)
  const modifiedCorepack: Array<{ adapter: ManagerAdapter, version: string }> = []
  const protoHome = join(options.home, '.proto')
  const protoBinaryPath = join(protoHome, 'bin', 'proto')
  const protoShimPath = join(protoHome, 'bin', 'proto-shim')
  const protoBinaryPaths = [protoBinaryPath, protoShimPath]
  const managedBinRoot = join(options.home, '.local', 'share', 'nlab-node-env-init', 'bin')
  const managedBinPaths = [...new Set(options.preview.manifest.packages.flatMap(pkg => pkg.bins.map(bin => join(managedBinRoot, bin))))]
  const nrmConfigPath = join(options.home, '.nrmrc')
  const migrationPaths = [...managedBinPaths, nrmConfigPath]
  const backupPaths = [...new Set([
    ...options.snapshot.shells.flatMap(shell => shell.rcFiles),
    join(protoHome, '.prototools'),
    ...protoBinaryPaths,
    ...migrationPaths,
    ...options.preview.references.filter(reference => reference.autoReplace).map(reference => reference.file)
  ])]
  const observedHashes: Record<string, string | undefined> = {}
  let backupRestored = false
  let entries: AssetCacheEntry[] = []
  const protoHomeExisted = existsSync(protoHome)
  let protoPath = join(protoHome, 'bin', 'proto')

  const activeCorepackTargets = (): Array<{ adapter: ManagerAdapter, version: string }> => {
    const candidates = [
      ...discoverLegacyNodeInstalls(options.home).map(install => ({ manager: install.manager, version: install.version })),
      ...options.snapshot.baselineNodes.filter(node => node.manager !== 'proto').map(node => ({ manager: node.manager as 'nvm' | 'fnm', version: node.version }))
    ]
    const unique = candidates.filter((candidate, index) => candidates.findIndex(item => item.manager === candidate.manager && item.version === candidate.version) === index)
    return unique.flatMap((candidate) => {
      const adapter = adapters.get(candidate.manager)
      if (!adapter)
        return []
      const path = (command: string): string | undefined => {
        const found = adapter.exec(candidate.version, 'which', [command])
        return found.exitCode === 0 ? found.stdout.trim().split('\n')[0] : undefined
      }
      const nodePath = path('node')
      if (!nodePath || classifyCorepackState(nodePath, path('corepack'), path('pnpm'), path('pnpx')) !== 'active')
        return []
      return [{ adapter, version: candidate.version }]
    })
  }

  const mutateFiles = (paths: readonly string[], operation: () => void): void => {
    paths.forEach((path) => {
      if (Object.hasOwn(observedHashes, path) && fileSha256(path) !== observedHashes[path])
        throw new Error(`concurrent modification detected before mutation: ${path}`)
    })
    try {
      operation()
    }
    finally {
      paths.forEach((path) => {
        observedHashes[path] = fileSha256(path)
      })
    }
  }
  const restoreOnce = (): void => {
    if (backupRestored)
      return
    restoreBackup(options.backupDir, observedHashes)
    backupRestored = true
  }

  const installGlobalWrappers = (runtimePath: string, packageRoot: string): void => {
    options.preview.manifest.packages.forEach((pkg) => {
      packageBinEntries(packageRoot, pkg.name).forEach((bin) => {
        installManagedCommand(runtimePath, bin.entry, join(managedBinRoot, bin.name))
      })
    })
  }

  const migrateProtoGlobals = (): void => {
    if (options.preview.manifest.packages.length === 0)
      return
    const specs = options.preview.manifest.packages.map(pkg => `${pkg.name}@${pkg.version}`)
    const env = { ...options.env, PROTO_HOME: join(options.home, '.proto'), PROTO_NODE_VERSION: options.preview.currentNode }
    const installed = runner(protoPath, ['exec', `node@${options.preview.currentNode}`, '--', 'npm', 'install', '-g', ...specs, '--registry=https://rcnpm.zhuanspirit.com/'], { allowFail: true, env, stream: true, timeout: 300_000 })
    if (installed.exitCode !== 0)
      throw new Error('proto global package migration failed')
    const adapter = createProtoAdapter(protoPath, runner)
    const nodePath = adapter.exec(options.preview.currentNode, 'which', ['node']).stdout.trim()
    const packageRoot = adapter.exec(options.preview.currentNode, 'npm', ['root', '-g']).stdout.trim()
    if (!nodePath || !packageRoot)
      throw new Error('proto global runtime paths are unavailable')
    installGlobalWrappers(nodePath, packageRoot)
  }

  const migrateBunGlobals = (): void => {
    const bunPath = options.snapshot.tools.find(tool => tool.name === 'bun' && tool.exists)?.path
    if (!bunPath)
      throw new Error('selected Bun global provider is unavailable')
    const specs = options.preview.manifest.packages.map(pkg => `${pkg.name}@${pkg.version}`)
    if (specs.length > 0) {
      const installed = runner(bunPath, ['add', '-g', ...specs], { allowFail: true, env: options.env, stream: true, timeout: 300_000 })
      if (installed.exitCode !== 0)
        throw new Error('Bun global package migration failed')
    }
    const binRoot = runner(bunPath, ['pm', 'bin', '-g'], { allowFail: true, env: options.env, timeout: 15_000 }).stdout.trim()
    options.preview.manifest.packages.forEach((pkg) => {
      pkg.bins.forEach((bin) => {
        const entry = join(binRoot, bin)
        if (!existsSync(entry))
          throw new Error(`Bun global bin missing after migration: ${bin}`)
        installManagedCommand(bunPath, entry, join(managedBinRoot, bin))
      })
    })
  }

  const configureMigratedNrm = (): void => {
    const wrapperPath = join(managedBinRoot, 'nrm')
    if (!existsSync(wrapperPath))
      throw new Error('managed nrm wrapper missing after migration')
    const adapter: ManagerAdapter = {
      name: 'proto',
      exec: (_version, command, args = []) => runner(command === 'nrm' ? wrapperPath : command, args, { allowFail: true, env: options.env, timeout: 30_000 })
    }
    const listed = adapter.exec('', 'nrm', ['ls'])
    configureNrmSources({
      adapter,
      nodeVersion: '',
      state: listed.exitCode === 0 ? parseNrmList(listed.stdout) : { sources: {} },
      firstInstall: !options.preview.nrmInitiallyPresent
    })
  }
  const globalMigrators: Record<'bun' | 'proto', () => void> = {
    bun: migrateBunGlobals,
    proto: migrateProtoGlobals
  }

  return {
    prefetch: async (assets) => {
      const curl = await prefetchCurlAssets(assets, options.cacheDir, options.env, readAssetCacheManifest(options.cacheDir), { runner: downloadRunner, renderer: options.progressRenderer })
      entries = curl.entries
      writeAssetCacheManifest(options.cacheDir, entries)
      const packages = stagePackageAssets(assets, options.stageDir, options.env, runner)
      const verifiedConsumers: string[] = []
      let protoConsumerFailure: string | undefined
      const protoConsumers = assets.filter(asset => asset.consumer === 'proto')
      if (protoConsumers.length > 0) {
        try {
          const verifyHome = join(options.stageDir, 'proto-verify')
          const verifyProto = installProtoBinary(requiredEntry(entries, 'proto-0.58.2'), verifyHome, options.env, runner)
          writeProtoConfig(verifyHome, false)
          installProtoToolchains({
            protoPath: verifyProto,
            protoHome: verifyHome,
            nodes: [...new Set([...TOOLCHAIN_MATRIX.map(pair => pair.node), options.preview.currentNode])],
            pnpmVersions: [...new Set(TOOLCHAIN_MATRIX.map(pair => pair.pnpm))],
            defaultNode: options.preview.currentNode,
            preserveDefault: false,
            env: options.env,
            runner
          })
          const globalSpecs = protoConsumers.flatMap(asset => asset.id.startsWith('global-') && asset.packageSpec ? [asset.packageSpec] : [])
          if (globalSpecs.length > 0) {
            const globalStage = join(options.stageDir, 'proto-global-verify')
            mkdirSync(globalStage, { recursive: true, mode: 0o700 })
            const staged = runner(verifyProto, ['exec', `node@${options.preview.currentNode}`, '--', 'npm', 'install', '--prefix', globalStage, '--ignore-scripts', ...globalSpecs, '--registry=https://rcnpm.zhuanspirit.com/'], {
              allowFail: true,
              env: { ...options.env, PROTO_HOME: verifyHome, PROTO_NODE_VERSION: options.preview.currentNode },
              stream: true,
              timeout: 300_000
            })
            if (staged.exitCode !== 0 || !existsSync(join(globalStage, 'node_modules')))
              throw new Error('proto global package staging failed')
          }
          verifiedConsumers.push(...protoConsumers.map(asset => asset.id))
        }
        catch (error) {
          protoConsumerFailure = errorMessage(error)
        }
      }
      const bunConsumers = assets.filter(asset => asset.consumer === 'bun')
      if (bunConsumers.length > 0) {
        const bunPath = options.snapshot.tools.find(tool => tool.name === 'bun' && tool.exists)?.path
        const bunStage = join(options.stageDir, 'bun-global-verify')
        mkdirSync(bunStage, { recursive: true, mode: 0o700 })
        const specs = bunConsumers.flatMap(asset => asset.packageSpec ? [asset.packageSpec] : [])
        if (bunPath && specs.length === bunConsumers.length) {
          const staged = runner(bunPath, ['add', '--cwd', bunStage, '--ignore-scripts', ...specs], { allowFail: true, env: options.env, stream: true, timeout: 300_000 })
          if (staged.exitCode === 0 && existsSync(join(bunStage, 'node_modules')))
            verifiedConsumers.push(...bunConsumers.map(asset => asset.id))
        }
      }
      const gate = evaluateAssetGate(assets, curl, packages, verifiedConsumers)
      return assetGateResult(gate, protoConsumerFailure)
    },
    backup: () => result(() => {
      createBackup(backupPaths, options.backupDir)
      writeFileSync(join(options.backupDir, 'migration-manifest.json'), `${JSON.stringify(options.preview.manifest, null, 2)}\n`, { mode: 0o600 })
      backupPaths.forEach((path) => {
        observedHashes[path] = fileSha256(path)
      })
    }, options.backupDir),
    restoreBackup: () => result(restoreOnce, 'backup restored'),
    detachCorepack: () => result(() => {
      activeCorepackTargets().forEach(({ adapter, version }) => {
        const disabled = adapter.exec(version, 'corepack', ['disable', 'pnpm', 'pnpx'])
        if (disabled.exitCode !== 0)
          throw new Error(`Corepack detach failed for Node ${version}`)
        modifiedCorepack.push({ adapter, version })
      })
    }, 'old Corepack detached'),
    restoreCorepack: () => result(() => {
      modifiedCorepack.toReversed().forEach(({ adapter, version }) => {
        if (adapter.exec(version, 'corepack', ['enable', 'pnpm', 'pnpx']).exitCode !== 0)
          throw new Error(`Corepack restore failed for Node ${version}`)
      })
    }, 'old Corepack restored'),
    detachManagers: () => result(() => {
      const rcfiles = [...new Set([
        ...options.snapshot.shells.flatMap(shell => shell.rcFiles),
        ...options.preview.references.filter(reference => reference.autoReplace && reference.kind === 'init').map(reference => reference.file)
      ])]
      mutateFiles(rcfiles, () => rcfiles.forEach(detachLegacyManagerConfig))
    }, 'old managers detached'),
    restoreManagers: () => result(restoreOnce, 'old manager shell restored'),
    installProto: () => result(() => {
      mutateFiles(protoBinaryPaths, () => {
        const existingProto = options.snapshot.managers.find(manager => manager.name === 'proto' && manager.exists && manager.version === 'proto 0.58.2')
        protoPath = existingProto?.path ?? installProtoBinary(requiredEntry(entries, 'proto-0.58.2'), protoHome, options.env, runner)
      })
    }, 'proto installed'),
    rollbackProto: () => result(() => {
      if (!protoHomeExisted) {
        rmSync(protoHome, { recursive: true, force: true })
        observedHashes[protoBinaryPath] = undefined
        observedHashes[protoShimPath] = undefined
        observedHashes[join(protoHome, '.prototools')] = undefined
      }
      else {
        restoreOnce()
      }
    }, 'proto installation rolled back'),
    configureProtoBootstrap: () => result(() => {
      const config = join(protoHome, '.prototools')
      mutateFiles([config], () => writeProtoConfig(protoHome, false))
    }, 'proto bootstrap configured'),
    installToolchains: () => result(() => {
      const config = join(protoHome, '.prototools')
      mutateFiles([config], () => {
        installProtoToolchains({
          protoPath,
          protoHome,
          nodes: [...new Set([...TOOLCHAIN_MATRIX.map(pair => pair.node), options.preview.currentNode])],
          pnpmVersions: [...new Set(TOOLCHAIN_MATRIX.map(pair => pair.pnpm))],
          defaultNode: options.preview.defaultNode,
          preserveDefault: options.preview.preserveDefault,
          env: options.env,
          runner
        })
      })
    }, 'proto toolchains installed'),
    migrateGlobals: provider => result(() => {
      mutateFiles(migrationPaths, () => {
        globalMigrators[provider]()
        configureMigratedNrm()
      })
    }, `global CLI migrated via ${provider}`),
    enableProto: () => result(() => {
      const config = join(protoHome, '.prototools')
      const rcfiles = options.snapshot.shells.flatMap(shell => shell.rcFiles)
      mutateFiles([config, ...rcfiles], () => {
        writeProtoConfig(protoHome, true)
        options.snapshot.shells.forEach((shell) => {
          if (shell.shell === 'unknown')
            return
          const shellType = shell.shell
          shell.rcFiles.forEach((rcfile) => {
            upsertMarkerBlock(rcfile, 'proto', shellType)
            upsertMarkerBlock(rcfile, 'nlab-global', shellType)
          })
        })
      })
    }, 'proto enabled'),
    verify: () => result(() => {
      const adapter = createProtoAdapter(protoPath, runner)
      TOOLCHAIN_MATRIX.forEach((pair) => {
        const actual = inspectManagedNode(adapter, pair)
        if (!actual || actual.version !== pair.node || actual.pnpm?.version !== pair.pnpm || actual.corepack === 'active')
          throw new Error(`proto verification failed for Node ${pair.node}/pnpm ${pair.pnpm}`)
      })
      options.snapshot.shells.forEach((shell) => {
        if (shell.shell === 'unknown')
          return
        shell.rcFiles.forEach((rcfile) => {
          const script = shell.shell === 'fish' ? 'source "$NLAB_RCFILE"; type -q proto' : 'source "$NLAB_RCFILE"; command -v proto >/dev/null'
          const args = shell.shell === 'fish' ? ['--no-config', '-c', script] : shell.shell === 'zsh' ? ['-df', '-c', script] : ['--noprofile', '--norc', '-c', script]
          if (runner(shell.shell, args, { allowFail: true, env: { ...options.env, NLAB_RCFILE: rcfile }, timeout: 15_000 }).exitCode !== 0)
            throw new Error(`fresh ${shell.shell} proto verification failed`)
        })
      })
    }, 'aggressive toolchain verified'),
    cleanup: async (paths) => {
      try {
        const cleanup = cleanupOldManagerPaths(paths, options.home)
        return cleanup.failed.length > 0
          ? { ok: false, message: `partial cleanup: ${JSON.stringify(cleanup)}` }
          : { ok: true, message: `old managers cleaned: ${cleanup.deleted.join(', ')}` }
      }
      catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) }
      }
    }
  }
}
