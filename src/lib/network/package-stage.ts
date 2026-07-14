import type { AssetRequirement, PackageStageResult, RunOptions, RunResult } from '../../types'

import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import { PACKAGE_REGISTRY_URL } from '../../constants'
import { run } from '../run'

export type PackageStageRunner = (cmd: string, args: string[], opts: RunOptions) => RunResult

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function verifyPackageLock(path: string): { ok: boolean, packageCount: number, error?: string } {
  let value: unknown
  try {
    value = JSON.parse(readFileSync(path, 'utf8')) as unknown
  }
  catch {
    return { ok: false, packageCount: 0, error: 'missing or invalid package-lock.json' }
  }
  const root = isRecord(value) ? value : undefined
  const packages = isRecord(root?.packages) ? root.packages : undefined
  if (!packages)
    return { ok: false, packageCount: 0, error: 'package-lock packages map is missing' }

  const entries = Object.entries(packages).filter(([key]) => key !== '')
  const invalid = entries.find(([, pkg]) => {
    if (!isRecord(pkg))
      return true
    return pkg.link !== true && (typeof pkg.resolved !== 'string' || typeof pkg.integrity !== 'string')
  })
  if (invalid)
    return { ok: false, packageCount: entries.length, error: `package lacks resolved/integrity: ${invalid[0]}` }
  return { ok: true, packageCount: entries.length }
}

export function stagePackageAsset(
  asset: AssetRequirement,
  stageRoot: string,
  env: Record<string, string | undefined>,
  runner: PackageStageRunner = run
): PackageStageResult {
  const stageDir = join(stageRoot, asset.id)
  if (asset.consumer !== 'npm' || !asset.packageSpec)
    return { assetId: asset.id, ok: false, stageDir, packageCount: 0, error: 'asset is not an npm package requirement' }

  const existingLock = join(stageDir, 'package-lock.json')
  if (existsSync(existingLock) && existsSync(join(stageDir, 'node_modules'))) {
    const cached = verifyPackageLock(existingLock)
    if (cached.ok)
      return { assetId: asset.id, stageDir, ...cached }
  }
  rmSync(stageDir, { recursive: true, force: true })
  mkdirSync(stageDir, { recursive: true, mode: 0o700 })
  const result = runner('npm', [
    'install',
    '--prefix',
    stageDir,
    '--package-lock=true',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    `--registry=${PACKAGE_REGISTRY_URL}`,
    asset.packageSpec
  ], {
    allowFail: true,
    env: {
      ...env,
      npm_config_userconfig: join(stageDir, '.npmrc'),
      npm_config_cache: join(stageDir, '.npm-cache')
    },
    stream: true,
    timeout: 300_000
  })
  if (result.exitCode !== 0)
    return { assetId: asset.id, ok: false, stageDir, packageCount: 0, error: result.stderr.trim().split('\n').at(-1) || 'npm staged install failed' }

  const lockPath = join(stageDir, 'package-lock.json')
  if (!existsSync(lockPath))
    return { assetId: asset.id, ok: false, stageDir, packageCount: 0, error: 'staged install produced no package-lock.json' }
  return { assetId: asset.id, stageDir, ...verifyPackageLock(lockPath) }
}

export function stagePackageAssets(
  assets: readonly AssetRequirement[],
  stageRoot: string,
  env: Record<string, string | undefined>,
  runner: PackageStageRunner = run
): PackageStageResult[] {
  return assets.filter(asset => asset.consumer === 'npm').map(asset => stagePackageAsset(asset, stageRoot, env, runner))
}
