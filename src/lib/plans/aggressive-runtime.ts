import type {
  AggressiveObservedVersions,
  AggressivePlanPreview,
  EnvironmentSnapshot,
  StepResult
} from '../../types'
import type { ManagerAdapter, ManagerCommandRunner } from '../managers/adapter'
import type { VitePlusFixture } from '../managers/vite-plus'
import type { NrmSourceState } from '../registry'
import type { AggressiveRuntime } from './aggressive-execution'

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'

import { TOOLCHAIN_MATRIX } from '../../constants'
import {
  bootstrapVitePlusDefaults,
  inspectVitePlus,
  installVitePlusDefault,
  installVitePlusGlobals,
  prepareVitePlusToolchains,
  verifyVitePlusGlobalBins,
  verifyVitePlusToolchains
} from '../managers/vite-plus'
import { cleanupOldManagerPaths } from '../migration/cleanup'
import { migrateNvmrcToNodeVersion } from '../migration/nvmrc'
import { configureNrmSources, missingManagedSources, parseNrmList } from '../registry'
import { run } from '../run'
import { detachLegacyManagerConfig, removeMarkerBlock, upsertMarkerBlockLast } from '../shell'
import { createBackup, fileSha256, restoreBackup } from '../transaction/backup'

export interface AggressiveRuntimeOptions {
  snapshot: EnvironmentSnapshot
  preview: AggressivePlanPreview
  observedVersions: AggressiveObservedVersions
  home: string
  cwd: string
  vitePlusHome: string
  stageDir: string
  backupDir: string
  env: Record<string, string | undefined>
  runner?: ManagerCommandRunner
}

async function result(operation: () => void | Promise<void>, label: string): Promise<StepResult> {
  try {
    await operation()
    return { ok: true, message: label }
  }
  catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

function backupableChildren(path: string): string[] {
  if (!existsSync(path))
    return []
  return readdirSync(path).flatMap((name) => {
    const child = join(path, name)
    try {
      const stat = lstatSync(child)
      return stat.isFile() || stat.isSymbolicLink() ? [child] : []
    }
    catch {
      return []
    }
  })
}

function versionOutput(result: { exitCode: number, stdout: string, stderr: string }, operation: string): string {
  if (result.exitCode !== 0)
    throw new Error(`${operation} failed`)
  const version = /(?:^|\D)v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Z.-]+)?)(?=$|\D)/i.exec(`${result.stdout}\n${result.stderr}`)?.[1]
  if (!version)
    throw new Error(`${operation} returned no exact version`)
  return version
}

function freshShellArgs(shell: 'zsh' | 'bash' | 'fish', rcfile: string, command: string, expected: string): string[] {
  if (shell === 'fish') {
    const script = command === 'vp'
      ? 'source $argv[1]; if functions -q vp; vp --version; else; test (command -v -- vp) = $argv[3]; and vp --version; end'
      : 'source $argv[1]; test (command -v -- $argv[2]) = $argv[3]'
    return ['--no-config', '-c', script, rcfile, command, expected]
  }
  const script = command === 'vp'
    ? 'source "$1"; { test "$(command -v -- vp)" = "$3" || test "$(command -v -- vp)" = vp; } && vp --version'
    : 'source "$1"; test "$(command -v -- "$2")" = "$3"'
  return shell === 'zsh'
    ? ['-df', '-c', script, 'nlab', rcfile, command, expected]
    : ['--noprofile', '--norc', '-c', script, 'nlab', rcfile, command, expected]
}

// Stateful migration composition root; file mutation and verification remain ordered here.

export function createAggressiveRuntime(options: AggressiveRuntimeOptions): AggressiveRuntime {
  const runner = options.runner ?? run
  const vitePlusBinRoot = join(options.vitePlusHome, 'bin')
  const existingVitePlusBinPaths = backupableChildren(vitePlusBinRoot)
  const migratedBins = [...new Set(options.preview.manifest.packages.flatMap(pkg => pkg.bins))]
  const vitePlusShimPaths = ['vp', 'node', 'npm', 'npx', 'corepack', 'pnpm', 'pnpx', 'nrm', ...migratedBins]
    .map(name => join(vitePlusBinRoot, name))
  const vitePlusMutationPaths = [...new Set([
    join(options.vitePlusHome, 'config.json'),
    join(options.vitePlusHome, 'env'),
    join(options.vitePlusHome, 'env.fish'),
    join(options.vitePlusHome, 'current'),
    ...existingVitePlusBinPaths,
    ...vitePlusShimPaths
  ])]
  const nrmConfigPath = join(options.home, '.nrmrc')
  const projectNodeVersion = join(options.cwd, '.node-version')
  const shellPaths = [...new Set([
    ...options.snapshot.shells.flatMap(shell => shell.rcFiles),
    ...options.preview.references.filter(reference => reference.autoReplace && reference.kind === 'init').map(reference => reference.file)
  ])]
  const backupPaths = [...new Set([
    ...shellPaths,
    ...vitePlusMutationPaths,
    nrmConfigPath,
    projectNodeVersion,
    ...options.preview.references.filter(reference => reference.autoReplace).map(reference => reference.file)
  ])]
  const observedHashes: Record<string, string | undefined> = {}
  const canonicalVitePlusPath = join(vitePlusBinRoot, 'vp')
  const quarantinedVitePlusHome = join(options.backupDir, 'vite-plus-home-before-install')
  let backupRestored = false
  let installedVitePlus = false
  let quarantined = false
  let vitePlusPath = canonicalVitePlusPath
  let fixtures: VitePlusFixture[] | undefined

  const assertMutationPathsCurrent = (paths: readonly string[]): void => {
    paths.forEach((path) => {
      if (Object.hasOwn(observedHashes, path) && fileSha256(path) !== observedHashes[path])
        throw new Error(`concurrent modification detected before mutation: ${path}`)
    })
  }

  const observeMutationPaths = (paths: readonly string[]): void => {
    paths.forEach((path) => {
      observedHashes[path] = fileSha256(path)
    })
  }

  const mutateFiles = (paths: readonly string[], operation: () => void): void => {
    assertMutationPathsCurrent(paths)
    try {
      operation()
    }
    finally {
      observeMutationPaths(paths)
    }
  }

  const mutateFilesAsync = async (paths: readonly string[], operation: () => Promise<void>): Promise<void> => {
    assertMutationPathsCurrent(paths)
    try {
      await operation()
    }
    finally {
      observeMutationPaths(paths)
    }
  }

  const restoreOnce = (): void => {
    if (backupRestored)
      return
    restoreBackup(options.backupDir, observedHashes)
    backupRestored = true
  }

  const configureVitePlusNrm = (): void => {
    const nrmPath = join(vitePlusBinRoot, 'nrm')
    const adapter: ManagerAdapter = {
      name: 'fnm',
      exec: (_version, command, args = []) => runner(command === 'nrm' ? nrmPath : command, args, {
        allowFail: true,
        env: { ...options.env, PATH: [vitePlusBinRoot, options.env.PATH].filter(Boolean).join(':'), VP_HOME: options.vitePlusHome },
        timeout: 30_000
      })
    }
    const beforeResult = adapter.exec('', 'nrm', ['ls'])
    if (beforeResult.exitCode !== 0 && existsSync(nrmConfigPath))
      throw new Error('existing nrm configuration could not be read')
    const before: NrmSourceState = beforeResult.exitCode === 0 ? parseNrmList(beforeResult.stdout) : { sources: {} }
    configureNrmSources({ adapter, nodeVersion: '', state: before, firstInstall: !before.current })
    const afterResult = adapter.exec('', 'nrm', ['ls'])
    if (afterResult.exitCode !== 0)
      throw new Error('verify Vite+ nrm sources failed')
    const after = parseNrmList(afterResult.stdout)
    if (missingManagedSources(after).length > 0)
      throw new Error('Vite+ nrm managed sources are incomplete')
    if (before.current && after.current !== before.current)
      throw new Error(`Vite+ nrm changed existing current source ${before.current}`)
  }

  const verifyDefaultTools = (): void => {
    const bootstrapRoot = join(options.stageDir, 'vite-plus-bootstrap')
    const commands: Array<{ key: keyof AggressiveObservedVersions, path: string }> = [
      { key: 'vitePlus', path: vitePlusPath },
      { key: 'node', path: join(vitePlusBinRoot, 'node') },
      { key: 'pnpm', path: join(vitePlusBinRoot, 'pnpm') },
      { key: 'nrm', path: join(vitePlusBinRoot, 'nrm') }
    ]
    commands.forEach(({ key, path }) => {
      const actual = versionOutput(runner(path, ['--version'], {
        allowFail: true,
        cwd: bootstrapRoot,
        env: { ...options.env, PATH: [vitePlusBinRoot, options.env.PATH].filter(Boolean).join(':'), VP_HOME: options.vitePlusHome },
        timeout: 30_000
      }), `verify Vite+ ${key}`)
      if (actual !== options.observedVersions[key])
        throw new Error(`Vite+ ${key} changed from observed ${options.observedVersions[key] ?? 'unknown'} to ${actual}`)
    })
  }

  const verifyFreshShells = (): void => {
    const commands = ['vp', 'node', 'pnpm', 'nrm', ...migratedBins]
    options.snapshot.shells.forEach((shell) => {
      const shellName = shell.shell
      if (shellName === 'unknown')
        return
      shell.rcFiles.forEach(rcfile => commands.forEach((command) => {
        const expected = join(vitePlusBinRoot, command)
        const checked = runner(shellName, freshShellArgs(shellName, rcfile, command, expected), {
          allowFail: true,
          env: { ...options.env, VP_HOME: options.vitePlusHome },
          timeout: 15_000
        })
        if (checked.exitCode !== 0)
          throw new Error(`fresh ${shellName} failed Vite+ authority verification for ${command}: expected ${expected}`)
        if (command === 'vp') {
          const version = versionOutput(checked, `fresh ${shellName} Vite+`)
          if (version !== options.observedVersions.vitePlus)
            throw new Error(`fresh ${shellName} Vite+ version changed from ${options.observedVersions.vitePlus ?? 'unknown'} to ${version}`)
        }
      }))
    })
  }

  return {
    backup: () => result(() => {
      createBackup(backupPaths, options.backupDir)
      writeFileSync(join(options.backupDir, 'migration-manifest.json'), `${JSON.stringify(options.preview.manifest, null, 2)}\n`, { mode: 0o600 })
      backupPaths.forEach((path) => {
        observedHashes[path] = fileSha256(path)
      })
    }, options.backupDir),
    restoreBackup: () => result(restoreOnce, 'backup restored'),
    installVitePlus: ctx => result(async () => {
      ctx.onStepProgress?.('install-vite-plus', '检查 canonical Vite+ 是否可复用')
      const reused = inspectVitePlus({ path: canonicalVitePlusPath, vitePlusHome: options.vitePlusHome, env: options.env, runner })
      if (reused) {
        vitePlusPath = reused.path
        options.observedVersions.vitePlus = reused.version
        ctx.onStepProgress?.('install-vite-plus', `复用 Vite+ ${reused.version}，跳过 installer`)
        return
      }
      await mutateFilesAsync(vitePlusMutationPaths, async () => {
        if (existsSync(options.vitePlusHome)) {
          const stat = lstatSync(options.vitePlusHome)
          if (!stat.isDirectory() || stat.isSymbolicLink())
            throw new Error(`refusing to replace unsafe VP_HOME: ${options.vitePlusHome}`)
          rmSync(quarantinedVitePlusHome, { recursive: true, force: true })
          mkdirSync(options.backupDir, { recursive: true, mode: 0o700 })
          renameSync(options.vitePlusHome, quarantinedVitePlusHome)
          quarantined = true
        }
        installedVitePlus = true
        const installed = await installVitePlusDefault({
          vitePlusHome: options.vitePlusHome,
          installerRoot: join(options.stageDir, 'vite-plus-installer'),
          env: options.env,
          runner: options.runner,
          onProgress: message => ctx.onStepProgress?.('install-vite-plus', message)
        })
        vitePlusPath = installed.path
        options.observedVersions.vitePlus = installed.version
      })
    }, 'Vite+ ready with upstream version policy'),
    rollbackVitePlus: () => result(() => {
      if (!installedVitePlus)
        return
      rmSync(options.vitePlusHome, { recursive: true, force: true })
      if (quarantined) {
        renameSync(quarantinedVitePlusHome, options.vitePlusHome)
        quarantined = false
      }
      vitePlusMutationPaths.forEach((path) => {
        observedHashes[path] = fileSha256(path)
      })
      installedVitePlus = false
    }, 'Vite+ installation rolled back'),
    bootstrapDefaults: ctx => result(() => {
      mutateFiles([...vitePlusMutationPaths, nrmConfigPath], () => {
        const versions = bootstrapVitePlusDefaults({
          vitePlusPath,
          vitePlusHome: options.vitePlusHome,
          fixtureRoot: join(options.stageDir, 'vite-plus-bootstrap'),
          env: options.env,
          runner,
          onProgress: message => ctx.onStepProgress?.('bootstrap-vite-plus-defaults', message)
        })
        options.observedVersions.node = versions.node
        options.observedVersions.pnpm = versions.pnpm
        options.observedVersions.nrm = versions.nrm
        ctx.onStepProgress?.('bootstrap-vite-plus-defaults', '配置并验证 zz/taobao nrm source')
        configureVitePlusNrm()
      })
    }, 'Vite+ default Node, pnpm and nrm verified'),
    configureProject: () => result(() => {
      mutateFiles([projectNodeVersion], () => migrateNvmrcToNodeVersion(options.cwd))
    }, options.snapshot.projectDeclarations.nvmrc && !options.snapshot.projectDeclarations.nodeVersion ? '.nvmrc migrated' : 'project declaration unchanged'),
    installToolchains: () => result(() => {
      const vitePlusVersion = options.observedVersions.vitePlus
      if (!vitePlusVersion)
        throw new Error('Vite+ version was not observed before target installation')
      mutateFiles(vitePlusMutationPaths, () => {
        fixtures = prepareVitePlusToolchains({
          vitePlusHome: options.vitePlusHome,
          fixtureRoot: join(options.stageDir, 'vite-plus-runtime-fixtures'),
          matrix: TOOLCHAIN_MATRIX,
          vitePlusVersion,
          platform: options.snapshot.platform,
          env: options.env,
          runner
        })
      })
    }, 'five Vite+ Node/pnpm targets verified'),
    migrateGlobals: () => result(() => {
      const specs = options.preview.manifest.packages.map(pkg => `${pkg.name}@${pkg.version}`)
      const bootstrapRoot = join(options.stageDir, 'vite-plus-bootstrap')
      mutateFiles(vitePlusMutationPaths, () => {
        installVitePlusGlobals({ vitePlusPath, vitePlusHome: options.vitePlusHome, specs, cwd: bootstrapRoot, env: options.env, runner })
        verifyVitePlusGlobalBins({ vitePlusHome: options.vitePlusHome, bins: migratedBins, cwd: bootstrapRoot, env: options.env, runner })
      })
    }, 'global CLI migrated and verified via Vite+'),
    cutoverShell: () => result(() => {
      mutateFiles(shellPaths, () => {
        shellPaths.forEach(detachLegacyManagerConfig)
        options.snapshot.shells.forEach((shell) => {
          const shellName = shell.shell
          if (shellName === 'unknown')
            return
          shell.rcFiles.forEach((rcfile) => {
            removeMarkerBlock(rcfile, 'nlab-global')
            upsertMarkerBlockLast(rcfile, 'vite-plus', shellName)
          })
        })
      })
    }, 'Vite+ shell authority enabled; proto configuration preserved'),
    restoreShell: () => result(() => {}, 'shell restoration delegated to transaction backup'),
    verify: () => result(() => {
      if (!fixtures)
        throw new Error('Vite+ target toolchains were not prepared')
      verifyDefaultTools()
      verifyVitePlusToolchains({
        vitePlusHome: options.vitePlusHome,
        fixtures,
        platform: options.snapshot.platform,
        env: options.env,
        runner
      })
      verifyVitePlusGlobalBins({ vitePlusHome: options.vitePlusHome, bins: migratedBins, cwd: join(options.stageDir, 'vite-plus-bootstrap'), env: options.env, runner })
      verifyFreshShells()
    }, 'aggressive Vite+ toolchain and fresh shell verified'),
    cleanup: async (paths, bunPackages) => {
      const managers = cleanupOldManagerPaths(paths, options.home)
      const bunRemoved: string[] = []
      const bunFailed: Array<{ package: string, error: string }> = []
      const bunPath = options.snapshot.tools.find(tool => tool.name === 'bun' && tool.exists)?.path
      bunPackages.forEach((packageName) => {
        if (!bunPath) {
          bunFailed.push({ package: packageName, error: 'Bun binary unavailable during cleanup' })
          return
        }
        const removed = runner(bunPath, ['remove', '--global', packageName], { allowFail: true, env: options.env, stream: true, timeout: 120_000 })
        if (removed.exitCode === 0)
          bunRemoved.push(packageName)
        else
          bunFailed.push({ package: packageName, error: 'bun remove --global failed' })
      })
      const failures = managers.failed.length + bunFailed.length
      const message = `manager deleted=${managers.deleted.join(', ') || 'none'}; Bun removed=${bunRemoved.join(', ') || 'none'}${failures > 0 ? `; failed=${JSON.stringify({ managers: managers.failed, bun: bunFailed })}` : ''}`
      return failures > 0 ? { ok: false, message } : { ok: true, message }
    }
  }
}
