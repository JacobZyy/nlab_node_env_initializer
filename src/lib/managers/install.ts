import type { AssetCacheEntry, RunOptions, RunResult, ToolchainPairPlan } from '../../types'
import type { ManagerAdapter, ManagerCommandRunner } from './adapter'

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import {
  LEGACY_NRM_VERSION,
  NODE_MIRROR_BASE_URL,
  PACKAGE_REGISTRY_ENV,
  PACKAGE_REGISTRY_URL
} from '../../constants'
import { run } from '../run'

function commandOptions(env: Record<string, string | undefined> = {}): RunOptions {
  return { allowFail: true, env, timeout: 300_000 }
}

function requireSuccess(result: RunResult, operation: string): void {
  if (result.exitCode !== 0)
    throw new Error(`${operation} failed: ${result.stderr.trim().split('\n').at(-1) ?? `exit ${String(result.exitCode)}`}`)
}

export function installFnmBinary(
  asset: AssetCacheEntry,
  installDir: string,
  env: Record<string, string | undefined>,
  runner: ManagerCommandRunner = run
): string {
  mkdirSync(installDir, { recursive: true, mode: 0o700 })
  requireSuccess(runner('unzip', ['-o', asset.path, '-d', installDir], commandOptions(env)), 'unpack fnm')
  const fnmPath = join(installDir, 'fnm')
  requireSuccess(runner(fnmPath, ['--version'], commandOptions(env)), 'verify fnm')
  return fnmPath
}

export function installManagedNode(
  manager: 'nvm' | 'fnm',
  managerPath: string,
  version: string,
  env: Record<string, string | undefined>,
  runner: ManagerCommandRunner = run
): void {
  if (manager === 'fnm') {
    requireSuccess(runner(managerPath, ['install', version], commandOptions({
      ...env,
      FNM_NODE_DIST_MIRROR: NODE_MIRROR_BASE_URL
    })), `install Node ${version}`)
    return
  }
  const script = 'source "$NVM_DIR/nvm.sh" --no-use; nvm install "$NLAB_NODE_VERSION"'
  requireSuccess(runner('bash', ['-lc', script], commandOptions({
    ...env,
    NVM_DIR: managerPath,
    NLAB_NODE_VERSION: version,
    NVM_NODEJS_ORG_MIRROR: NODE_MIRROR_BASE_URL.replace(/\/$/, '')
  })), `install Node ${version}`)
}

export function installPairPnpm(
  adapter: ManagerAdapter,
  pair: ToolchainPairPlan
): void {
  if (pair.pnpmProvider === 'corepack') {
    const installHelp = adapter.exec(pair.node, 'corepack', ['install', '--help'], PACKAGE_REGISTRY_ENV)
    const args = installHelp.exitCode === 0
      ? ['install', '-g', `pnpm@${pair.pnpm}`]
      : adapter.exec(pair.node, 'corepack', ['prepare', '--help'], PACKAGE_REGISTRY_ENV).exitCode === 0
        ? ['prepare', `pnpm@${pair.pnpm}`, '--activate']
        : undefined
    if (!args)
      throw new Error(`Corepack pnpm ${pair.pnpm} failed: no supported install command`)
    const result = adapter.exec(pair.node, 'corepack', args, PACKAGE_REGISTRY_ENV)
    requireSuccess(result, `Corepack pnpm ${pair.pnpm}`)
    return
  }
  const result = adapter.exec(pair.node, 'npm', [
    'install',
    '-g',
    `pnpm@${pair.pnpm}`,
    `--registry=${PACKAGE_REGISTRY_URL}`
  ])
  requireSuccess(result, `npm global pnpm ${pair.pnpm}`)
}

export function setManagerDefault(
  manager: 'nvm' | 'fnm',
  managerPath: string,
  version: string,
  env: Record<string, string | undefined>,
  runner: ManagerCommandRunner = run
): void {
  if (manager === 'fnm') {
    requireSuccess(runner(managerPath, ['default', version], commandOptions(env)), `set fnm default ${version}`)
    return
  }
  const script = 'source "$NVM_DIR/nvm.sh" --no-use; nvm alias default "$NLAB_NODE_VERSION"'
  requireSuccess(runner('bash', ['-lc', script], commandOptions({ ...env, NVM_DIR: managerPath, NLAB_NODE_VERSION: version })), `set nvm default ${version}`)
}

export function installLegacyNrm(adapter: ManagerAdapter, nodeVersion: string): void {
  requireSuccess(adapter.exec(nodeVersion, 'npm', [
    'install',
    '-g',
    `nrm@${LEGACY_NRM_VERSION}`,
    `--registry=${PACKAGE_REGISTRY_URL}`
  ]), `install nrm ${LEGACY_NRM_VERSION}`)
}
