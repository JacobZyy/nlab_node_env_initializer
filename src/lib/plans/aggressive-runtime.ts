import type { AggressivePlanPreview, AssetCacheEntry, EnvironmentSnapshot, StepResult } from '../../types'
import type { ManagerAdapter, ManagerCommandRunner } from '../managers/adapter'
import type { VitePlusFixture } from '../managers/vite-plus'
import type { DownloadRunner } from '../network/download-manager'
import type { DownloadProgressRenderer } from '../network/download-progress'
import type { AssetGateResult } from '../network/gate'
import type { AggressiveRuntime } from './aggressive-execution'

import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { TOOLCHAIN_MATRIX, VITE_PLUS_VERSION } from '../../constants'
import { createFnmAdapter, createNvmAdapter } from '../managers/adapter'
import { classifyCorepackState } from '../managers/inventory'
import {
  installVitePlus,
  installVitePlusGlobals,
  prepareVitePlusToolchains,
  verifyVitePlusToolchains,
  vitePlusCliAssetId
} from '../managers/vite-plus'
import { cleanupOldManagerPaths } from '../migration/cleanup'
import { discoverLegacyNodeInstalls } from '../migration/inventory'
import { migrateNvmrcToNodeVersion } from '../migration/nvmrc'
import { installManagedCommand } from '../migration/wrappers'
import { readAssetCacheManifest, writeAssetCacheManifest } from '../network/cache'
import { evaluateAssetGate } from '../network/gate'
import { stagePackageAssets } from '../network/package-stage'
import { prefetchCurlAssets } from '../network/prefetch'
import { configureNrmSources, parseNrmList } from '../registry'
import { run } from '../run'
import { detachLegacyManagerConfig, removeMarkerBlock, upsertMarkerBlock } from '../shell'
import { createBackup, fileSha256, restoreBackup } from '../transaction/backup'

export interface AggressiveRuntimeOptions {
  snapshot: EnvironmentSnapshot
  preview: AggressivePlanPreview
  home: string
  cwd: string
  vitePlusHome: string
  cacheDir: string
  stageDir: string
  backupDir: string
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
  downloadRunner?: DownloadRunner
  progressRenderer?: DownloadProgressRenderer
}

interface PreparedToolchains {
  fixtures: VitePlusFixture[]
  latestFixture: VitePlusFixture
  latestPnpm: string
}

interface SymlinkState {
  existed: boolean
  target?: string
}

function symlinkState(path: string): SymlinkState {
  try {
    const stat = lstatSync(path)
    return stat.isSymbolicLink() ? { existed: true, target: readlinkSync(path) } : { existed: true }
  }
  catch {
    return { existed: false }
  }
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

function assetGateResult(gate: AssetGateResult, vitePlusConsumerFailure?: string): StepResult {
  if (gate.state !== 'blocked')
    return { ok: true, message: `asset gate ${gate.state}` }
  const cause = vitePlusConsumerFailure ? `Vite+ consumer verification failed: ${vitePlusConsumerFailure}; ` : ''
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

// Stateful migration composition root; parsers and path guards remain isolated helpers.
// eslint-disable-next-line nlab/nested_complexity
export function createAggressiveRuntime(options: AggressiveRuntimeOptions): AggressiveRuntime {
  const runner = options.runner ?? run
  const downloadRunner = options.downloadRunner ?? ((cmd, args, opts) => Promise.resolve(runner(cmd, args, opts)))
  const adapters = oldAdapters(options.snapshot, runner)
  const modifiedCorepack: Array<{ adapter: ManagerAdapter, version: string }> = []
  const vitePlusBinary = join(options.vitePlusHome, VITE_PLUS_VERSION, 'bin', 'vp')
  const currentLink = join(options.vitePlusHome, 'current')
  const vitePlusBinRoot = join(options.vitePlusHome, 'bin')
  const vpEntryLink = join(vitePlusBinRoot, 'vp')
  const currentLinkBefore = symlinkState(currentLink)
  const vpEntryLinkBefore = symlinkState(vpEntryLink)
  const existingVitePlusBinPaths = existsSync(vitePlusBinRoot)
    ? readdirSync(vitePlusBinRoot).map(name => join(vitePlusBinRoot, name))
    : []
  const vitePlusGlobalBinPaths = options.preview.manifest.packages.flatMap(pkg => pkg.bins.map(bin => join(vitePlusBinRoot, bin)))
  const vitePlusShimPaths = ['node', 'npm', 'npx', 'corepack', 'pnpm', 'pnpx'].map(name => join(vitePlusBinRoot, name))
  const vitePlusBinPaths = [...new Set([...existingVitePlusBinPaths, ...vitePlusShimPaths, ...vitePlusGlobalBinPaths, vpEntryLink])]
  const vitePlusConfigPaths = [
    join(options.vitePlusHome, 'config.json'),
    join(options.vitePlusHome, 'env'),
    join(options.vitePlusHome, 'env.fish'),
    join(options.vitePlusHome, VITE_PLUS_VERSION, 'package.json'),
    vitePlusBinary,
    currentLink
  ]
  const vitePlusMutationPaths = [...new Set([...vitePlusConfigPaths, ...vitePlusBinPaths])]
  const managedBinRoot = join(options.home, '.local', 'share', 'nlab-node-env-init', 'bin')
  const managedBinPaths = [...new Set(options.preview.manifest.packages.flatMap(pkg => pkg.bins.map(bin => join(managedBinRoot, bin))))]
  const nrmConfigPath = join(options.home, '.nrmrc')
  const projectNodeVersion = join(options.cwd, '.node-version')
  const migrationPaths = [...managedBinPaths, nrmConfigPath]
  const backupPaths = [...new Set([
    ...options.snapshot.shells.flatMap(shell => shell.rcFiles),
    ...vitePlusMutationPaths,
    projectNodeVersion,
    ...migrationPaths,
    ...options.preview.references.filter(reference => reference.autoReplace).map(reference => reference.file)
  ])]
  const observedHashes: Record<string, string | undefined> = {}
  const vitePlusHomeExisted = existsSync(options.vitePlusHome)
  let backupRestored = false
  let entries: AssetCacheEntry[] = []
  let vitePlusPath = join(options.vitePlusHome, 'bin', 'vp')
  let prepared: PreparedToolchains | undefined

  const platform = options.snapshot.platform
  const nativeAssetId = vitePlusCliAssetId(platform)
  const x64AssetId = vitePlusCliAssetId({ os: 'darwin', arch: 'x64' })

  const activeCorepackTargets = (): Array<{ adapter: ManagerAdapter, version: string }> => {
    const candidates = [
      ...discoverLegacyNodeInstalls(options.home)
        .filter(install => install.manager === 'nvm' || install.manager === 'fnm')
        .map(install => ({ manager: install.manager as 'nvm' | 'fnm', version: install.version })),
      ...options.snapshot.baselineNodes
        .filter(node => node.manager === 'nvm' || node.manager === 'fnm')
        .map(node => ({ manager: node.manager as 'nvm' | 'fnm', version: node.version }))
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

  const installBunWrappers = (runtimePath: string, packageRoot: string): void => {
    options.preview.manifest.packages.forEach((pkg) => {
      packageBinEntries(packageRoot, pkg.name).forEach((bin) => {
        installManagedCommand(runtimePath, bin.entry, join(managedBinRoot, bin.name))
      })
    })
  }

  const migrateVitePlusGlobals = (): void => {
    const specs = options.preview.manifest.packages.map(pkg => `${pkg.name}@${pkg.version}`)
    installVitePlusGlobals({
      vitePlusPath,
      vitePlusHome: options.vitePlusHome,
      specs,
      currentNode: options.preview.currentNode,
      env: options.env,
      runner
    })
    options.preview.manifest.packages.flatMap(pkg => pkg.bins).forEach((bin) => {
      if (!existsSync(join(options.vitePlusHome, 'bin', bin)))
        throw new Error(`Vite+ global bin missing after migration: ${bin}`)
    })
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
    const packageRoot = join(options.home, '.bun', 'install', 'global', 'node_modules')
    if (!binRoot || !existsSync(packageRoot))
      throw new Error('Bun global paths are unavailable')
    installBunWrappers(bunPath, packageRoot)
  }

  const configureMigratedNrm = (provider: 'bun' | 'vite-plus'): void => {
    const commandPath = provider === 'vite-plus' ? join(options.vitePlusHome, 'bin', 'nrm') : join(managedBinRoot, 'nrm')
    if (!existsSync(commandPath))
      throw new Error('managed nrm command missing after migration')
    const adapter: ManagerAdapter = {
      name: 'fnm',
      exec: (_version, command, args = []) => runner(command === 'nrm' ? commandPath : command, args, { allowFail: true, env: options.env, timeout: 30_000 })
    }
    const listed = adapter.exec('', 'nrm', ['ls'])
    configureNrmSources({
      adapter,
      nodeVersion: '',
      state: listed.exitCode === 0 ? parseNrmList(listed.stdout) : { sources: {} },
      firstInstall: !options.preview.nrmInitiallyPresent
    })
  }

  const globalMigrators: Record<'bun' | 'vite-plus', () => void> = {
    'bun': migrateBunGlobals,
    'vite-plus': migrateVitePlusGlobals
  }

  return {
    prefetch: async (assets) => {
      const curl = await prefetchCurlAssets(assets, options.cacheDir, options.env, readAssetCacheManifest(options.cacheDir), { runner: downloadRunner, renderer: options.progressRenderer })
      entries = curl.entries
      writeAssetCacheManifest(options.cacheDir, entries)
      const packages = stagePackageAssets(assets, options.stageDir, options.env, runner)
      const verifiedConsumers: string[] = []
      let vitePlusConsumerFailure: string | undefined
      const vitePlusConsumers = assets.filter(asset => asset.consumer === 'vite-plus')
      if (vitePlusConsumers.length > 0) {
        try {
          const verifyHome = join(options.stageDir, 'vite-plus-verify')
          rmSync(verifyHome, { recursive: true, force: true })
          const verifyVitePlus = installVitePlus({
            asset: requiredEntry(entries, nativeAssetId),
            vitePlusHome: verifyHome,
            env: options.env,
            runner
          })
          prepareVitePlusToolchains({
            vitePlusPath: verifyVitePlus,
            vitePlusHome: verifyHome,
            fixtureRoot: join(options.stageDir, 'vite-plus-verify-fixtures'),
            matrix: TOOLCHAIN_MATRIX,
            currentNode: options.preview.currentNode,
            defaultNode: options.preview.currentNode,
            preserveDefault: false,
            platform,
            x64Asset: platform.os === 'darwin' && platform.arch === 'arm64' ? requiredEntry(entries, x64AssetId) : undefined,
            env: options.env,
            runner
          })
          const globalSpecs = vitePlusConsumers.flatMap(asset => asset.id.startsWith('global-') && asset.packageSpec ? [asset.packageSpec] : [])
          installVitePlusGlobals({
            vitePlusPath: verifyVitePlus,
            vitePlusHome: verifyHome,
            specs: globalSpecs,
            currentNode: options.preview.currentNode,
            env: options.env,
            runner
          })
          verifiedConsumers.push(...vitePlusConsumers.map(asset => asset.id))
        }
        catch (error) {
          vitePlusConsumerFailure = errorMessage(error)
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
      return assetGateResult(gate, vitePlusConsumerFailure)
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
    }, 'old managers detached; legacy .proto retained'),
    restoreManagers: () => result(restoreOnce, 'old manager shell restored'),
    installVitePlus: () => result(() => {
      if ((currentLinkBefore.existed && !currentLinkBefore.target) || (vpEntryLinkBefore.existed && !vpEntryLinkBefore.target))
        throw new Error('refusing to replace non-symlink Vite+ current/bin entry')
      mutateFiles(vitePlusMutationPaths, () => {
        vitePlusPath = installVitePlus({
          asset: requiredEntry(entries, nativeAssetId),
          vitePlusHome: options.vitePlusHome,
          env: options.env,
          runner
        })
      })
    }, `Vite+ ${VITE_PLUS_VERSION} installed`),
    rollbackVitePlus: () => result(() => {
      if (!vitePlusHomeExisted) {
        rmSync(options.vitePlusHome, { recursive: true, force: true })
        vitePlusMutationPaths.forEach((path) => {
          observedHashes[path] = undefined
        })
      }
      else {
        restoreOnce()
      }
    }, 'Vite+ installation rolled back'),
    configureProject: () => result(() => {
      mutateFiles([projectNodeVersion], () => migrateNvmrcToNodeVersion(options.cwd))
    }, options.snapshot.projectDeclarations.nvmrc && !options.snapshot.projectDeclarations.nodeVersion ? '.nvmrc migrated' : 'project declaration unchanged'),
    installToolchains: () => result(() => {
      mutateFiles(vitePlusBinPaths, () => {
        prepared = prepareVitePlusToolchains({
          vitePlusPath,
          vitePlusHome: options.vitePlusHome,
          fixtureRoot: join(options.stageDir, 'vite-plus-runtime-fixtures'),
          matrix: TOOLCHAIN_MATRIX,
          currentNode: options.preview.currentNode,
          defaultNode: options.preview.defaultNode,
          preserveDefault: options.preview.preserveDefault,
          platform,
          x64Asset: platform.os === 'darwin' && platform.arch === 'arm64' ? requiredEntry(entries, x64AssetId) : undefined,
          env: options.env,
          runner
        })
      })
    }, 'Vite+ Node/pnpm fixtures prepared'),
    migrateGlobals: provider => result(() => {
      const paths = provider === 'vite-plus' ? [...migrationPaths, ...vitePlusBinPaths] : migrationPaths
      mutateFiles(paths, () => {
        globalMigrators[provider]()
        configureMigratedNrm(provider)
      })
    }, `global CLI migrated via ${provider}`),
    enableVitePlus: () => result(() => {
      const rcfiles = options.snapshot.shells.flatMap(shell => shell.rcFiles)
      mutateFiles(rcfiles, () => {
        options.snapshot.shells.forEach((shell) => {
          if (shell.shell === 'unknown')
            return
          const shellType = shell.shell
          shell.rcFiles.forEach((rcfile) => {
            upsertMarkerBlock(rcfile, 'vite-plus', shellType)
            if (options.preview.globalProvider === 'bun')
              upsertMarkerBlock(rcfile, 'nlab-global', shellType)
            else
              removeMarkerBlock(rcfile, 'nlab-global')
          })
        })
      })
    }, 'Vite+ enabled'),
    verify: () => result(() => {
      if (!prepared)
        throw new Error('Vite+ toolchains were not prepared')
      verifyVitePlusToolchains({
        vitePlusHome: options.vitePlusHome,
        fixtures: prepared.fixtures,
        latestFixture: prepared.latestFixture,
        latestPnpm: prepared.latestPnpm,
        platform,
        env: options.env,
        runner
      })
      options.snapshot.shells.forEach((shell) => {
        if (shell.shell === 'unknown')
          return
        shell.rcFiles.forEach((rcfile) => {
          const script = shell.shell === 'fish'
            ? 'source "$NLAB_RCFILE"; vp --version >/dev/null 2>&1; and test (command -v node) = "$VP_HOME/bin/node"; and test (command -v pnpm) = "$VP_HOME/bin/pnpm"; set verify_status $status; if test $verify_status -ne 0; printf "observed vp=%s vp-version=%s node=%s pnpm=%s\\n" (command -v vp) (vp --version 2>&1 | head -n 1) (command -v node) (command -v pnpm) >&2; end; exit $verify_status'
            : 'source "$NLAB_RCFILE"; vp --version >/dev/null 2>&1 && test "$(command -v node)" = "$VP_HOME/bin/node" && test "$(command -v pnpm)" = "$VP_HOME/bin/pnpm"; verify_status=$?; if [ "$verify_status" -ne 0 ]; then printf "observed vp=%s vp-version=%s node=%s pnpm=%s\\n" "$(command -v vp)" "$(vp --version 2>&1 | head -n 1)" "$(command -v node)" "$(command -v pnpm)" >&2; fi; exit "$verify_status"'
          const args = shell.shell === 'fish' ? ['--no-config', '-c', script] : shell.shell === 'zsh' ? ['-df', '-c', script] : ['--noprofile', '--norc', '-c', script]
          const verification = runner(shell.shell, args, {
            allowFail: true,
            env: { ...options.env, NLAB_RCFILE: rcfile, VP_HOME: options.vitePlusHome },
            timeout: 15_000
          })
          if (verification.exitCode !== 0) {
            const detail = `${verification.stderr}\n${verification.stdout}`.trim().replace(/\s+/g, ' ')
            throw new Error(`fresh ${shell.shell} Vite+ verification failed${detail ? `: ${detail}` : ''}`)
          }
        })
      })
    }, 'aggressive Vite+ toolchain verified'),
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
