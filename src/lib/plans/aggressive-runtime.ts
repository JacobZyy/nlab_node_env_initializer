import type {
  AggressiveObservedVersions,
  AggressivePlanPreview,
  AggressiveRuntimeState,
  EnvironmentSnapshot,
  ExecutionContext,
  GlobalPackageMigrationCandidate,
  GlobalPackageMigrationResult,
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
  installVitePlusGlobal,
  prepareVitePlusToolchains,
  verifyVitePlusToolchains
} from '../managers/vite-plus'
import { cleanupOldManagerPaths } from '../migration/cleanup'
import { ensureNodeVersionSymlink } from '../migration/nvmrc'
import { configureNrmSources, missingManagedSources, parseNrmList } from '../registry'
import { run } from '../run'
import { detachLegacyManagerConfig, removeMarkerBlock, upsertMarkerBlockLast } from '../shell'
import { createBackup, fileSha256, restoreBackup } from '../transaction/backup'

export interface AggressiveRuntimeOptions {
  snapshot: EnvironmentSnapshot
  preview: AggressivePlanPreview
  observedVersions: AggressiveObservedVersions
  state: AggressiveRuntimeState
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

function projectActionMessage(action: AggressivePlanPreview['projectDeclarationAction']): string {
  if (action === 'no-nvmrc')
    return '项目没有 .nvmrc，未修改 .node-version'
  if (action === 'keep-symlink')
    return '.node-version 已指向 .nvmrc，保持不变'
  if (action === 'create-symlink')
    return '已创建 .node-version 相对软链'
  return '已把现有 .node-version 替换为 .nvmrc 相对软链'
}

// Stateful migration composition root; file mutation and verification remain ordered here.
// eslint-disable-next-line nlab/nested_complexity
export function createAggressiveRuntime(options: AggressiveRuntimeOptions): AggressiveRuntime {
  const runner = options.runner ?? run
  const vitePlusBinRoot = join(options.vitePlusHome, 'bin')
  const existingVitePlusBinPaths = backupableChildren(vitePlusBinRoot)
  const candidateBins = [...new Set(options.preview.manifest.candidates.flatMap(pkg => pkg.bins))]
    .filter(bin => /^\w[\w.-]*$/.test(bin))
  const vitePlusShimPaths = ['vp', 'node', 'npm', 'npx', 'corepack', 'pnpm', 'pnpx', 'nrm', ...candidateBins]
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

  const recordPackageResult = (ctx: ExecutionContext, packageResult: GlobalPackageMigrationResult): void => {
    options.state.globalPackageResults.push(packageResult)
    ctx.onGlobalPackageResult?.(packageResult)
  }

  const packageResult = (
    candidate: GlobalPackageMigrationCandidate,
    status: 'installed' | 'failed',
    detail: { installedVersion?: string, error?: string } = {}
  ): GlobalPackageMigrationResult => ({
    name: candidate.name,
    spec: candidate.spec,
    required: candidate.required,
    origins: candidate.origins,
    status,
    ...detail
  })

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

  const configureVitePlusNrm = (firstInstall: boolean): void => {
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
    const sourceState = firstInstall ? { sources: before.sources } : before
    configureNrmSources({ adapter, nodeVersion: '', state: sourceState, firstInstall })
    const afterResult = adapter.exec('', 'nrm', ['ls'])
    if (afterResult.exitCode !== 0)
      throw new Error('verify Vite+ nrm sources failed')
    const after = parseNrmList(afterResult.stdout)
    if (missingManagedSources(after).length > 0)
      throw new Error('Vite+ nrm managed sources are incomplete')
    if (!firstInstall && before.current && after.current !== before.current)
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
    ;['npm', 'corepack'].forEach((command) => {
      versionOutput(runner(join(vitePlusBinRoot, command), ['--version'], {
        allowFail: true,
        cwd: bootstrapRoot,
        env: { ...options.env, PATH: [vitePlusBinRoot, options.env.PATH].filter(Boolean).join(':'), VP_HOME: options.vitePlusHome },
        timeout: 30_000
      }), `verify Vite+ ${command}`)
    })
  }

  const verifyFreshShells = (): void => {
    const commands = ['vp', 'node', 'npm', 'corepack', 'pnpm', 'nrm']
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
      mutateFiles(vitePlusMutationPaths, () => {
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
      })
    }, 'Vite+ default Node and pnpm verified'),
    configureProject: () => result(() => {
      mutateFiles([projectNodeVersion], () => ensureNodeVersionSymlink(options.cwd))
    }, projectActionMessage(options.preview.projectDeclarationAction)),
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
    migrateGlobals: async (ctx) => {
      const bootstrapRoot = join(options.stageDir, 'vite-plus-bootstrap')
      const nrmCandidate = options.preview.manifest.candidates.find(candidate => candidate.name === 'nrm' && candidate.required)
      try {
        if (!nrmCandidate)
          throw new Error('旧 nrm 存在但没有可重建的精确安装规格')
        // eslint-disable-next-line nlab/nested_complexity
        mutateFiles([...vitePlusMutationPaths, nrmConfigPath], () => {
          try {
            ctx.onStepProgress?.('migrate-global-cli', `安装必需全局包 ${nrmCandidate.spec}`)
            const firstInstall = nrmCandidate.origins.length === 0 && !existsSync(nrmConfigPath)
            const installed = installVitePlusGlobal({
              vitePlusPath,
              vitePlusHome: options.vitePlusHome,
              spec: nrmCandidate.spec,
              cwd: bootstrapRoot,
              env: options.env,
              runner
            })
            if (!installed.ok)
              throw new Error(installed.error ?? `安装 Vite+ 全局包 ${nrmCandidate.spec} 失败`)
            const actual = versionOutput(runner(join(vitePlusBinRoot, 'nrm'), ['--version'], {
              allowFail: true,
              cwd: bootstrapRoot,
              env: { ...options.env, PATH: [vitePlusBinRoot, options.env.PATH].filter(Boolean).join(':'), VP_HOME: options.vitePlusHome },
              timeout: 30_000
            }), 'verify Vite+ nrm')
            options.observedVersions.nrm = actual
            if (nrmCandidate.requestedVersion && actual !== nrmCandidate.requestedVersion)
              throw new Error(`Vite+ nrm version mismatch: expected ${nrmCandidate.requestedVersion}, got ${actual}`)
            ctx.onStepProgress?.('migrate-global-cli', '配置并验证 zz/taobao nrm source')
            configureVitePlusNrm(firstInstall)
            recordPackageResult(ctx, packageResult(nrmCandidate, 'installed', { installedVersion: actual }))
          }
          catch (error) {
            recordPackageResult(ctx, packageResult(nrmCandidate, 'failed', { error: error instanceof Error ? error.message : String(error) }))
            throw error
          }

          options.preview.manifest.candidates.filter(candidate => candidate.name !== 'nrm').forEach((candidate) => {
            ctx.onStepProgress?.('migrate-global-cli', `尝试迁移 ${candidate.spec}`)
            const installed = installVitePlusGlobal({
              vitePlusPath,
              vitePlusHome: options.vitePlusHome,
              spec: candidate.spec,
              cwd: bootstrapRoot,
              env: options.env,
              runner
            })
            recordPackageResult(ctx, installed.ok
              ? packageResult(candidate, 'installed', { installedVersion: candidate.requestedVersion })
              : packageResult(candidate, 'failed', { error: installed.error ?? `安装 Vite+ 全局包 ${candidate.spec} 失败` }))
          })
        })
        const attempted = options.state.globalPackageResults.filter(item => item.status !== 'not-attempted')
        const installed = attempted.filter(item => item.status === 'installed').length
        const failed = attempted.filter(item => item.status === 'failed').length
        const notAttempted = options.state.globalPackageResults.filter(item => item.status === 'not-attempted').length
        return { ok: true, message: `全局包安装成功 ${String(installed)}，失败 ${String(failed)}，未尝试 ${String(notAttempted)}` }
      }
      catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) }
      }
    },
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
      verifyFreshShells()
    }, 'Vite+ 基础工具链和全新 shell 验证通过'),
    cleanup: async () => {
      const managers = cleanupOldManagerPaths(options.preview.cleanupTargets, options.home, options.snapshot.environment?.fnmDir)
      const bunRemoved: string[] = []
      const bunFailed: Array<{ package: string, error: string }> = []
      const bunPath = options.snapshot.tools.find(tool => tool.name === 'bun' && tool.exists)?.path
      const bunPackages = [...new Set(options.state.globalPackageResults
        .filter(item => item.status === 'installed' && item.origins.some(origin => origin.provider === 'bun'))
        .map(item => item.name))].sort()
      bunPackages.forEach((packageName) => {
        if (!bunPath) {
          bunFailed.push({ package: packageName, error: '清理时找不到 Bun 命令' })
          return
        }
        const removed = runner(bunPath, ['remove', '--global', packageName], { allowFail: true, env: options.env, stream: true, timeout: 120_000 })
        if (removed.exitCode === 0)
          bunRemoved.push(packageName)
        else
          bunFailed.push({ package: packageName, error: 'bun remove --global 执行失败' })
      })
      options.state.cleanupResult = {
        managerDeleted: managers.deleted,
        managerFailed: managers.failed,
        bunRemoved,
        bunFailed
      }
      const failures = managers.failed.length + bunFailed.length
      const managerPaths = managers.deleted.map(target => target.path).join(', ') || '无'
      const failureTargets = [...managers.failed.map(item => item.target.path), ...bunFailed.map(item => item.package)].join(', ')
      const message = `已删除旧 manager：${managerPaths}；已删除 Bun 副本：${bunRemoved.join(', ') || '无'}${failures > 0 ? `；失败：${failureTargets}` : ''}`
      return failures > 0 ? { ok: false, message } : { ok: true, message }
    }
  }
}
