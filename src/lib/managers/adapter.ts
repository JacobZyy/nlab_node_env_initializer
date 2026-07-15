import type { NodeSnapshot, RunOptions, RunResult, ToolchainPair } from '../../types'

import { TOOLCHAIN_MATRIX } from '../../constants'
import { run } from '../run'
import { createBaselineNodeSnapshot } from './inventory'

export type ManagerCommandRunner = (cmd: string, args: string[], opts: RunOptions) => RunResult

export interface ManagerAdapter {
  name: 'nvm' | 'fnm'
  exec: (version: string, cmd: string, args?: string[], env?: Readonly<Record<string, string | undefined>>) => RunResult
}

function runOptions(env?: Readonly<Record<string, string | undefined>>): RunOptions {
  return { allowFail: true, env: env ? { ...env } : undefined, timeout: 15_000 }
}

export function createFnmAdapter(
  fnmPath: string,
  runner: ManagerCommandRunner = run
): ManagerAdapter {
  return {
    name: 'fnm',
    exec: (version, cmd, args = [], env) => runner(fnmPath, ['exec', '--using', version, '--', cmd, ...args], runOptions(env))
  }
}

export function createNvmAdapter(
  nvmDir: string,
  runner: ManagerCommandRunner = run
): ManagerAdapter {
  const script = 'source "$NVM_DIR/nvm.sh" --no-use; nvm exec --silent "$NLAB_NODE_VERSION" "$@"'
  return {
    name: 'nvm',
    exec: (version, cmd, args = [], env) => runner('bash', ['-lc', script, 'nlab-nvm-exec', cmd, ...args], runOptions({
      ...env,
      NVM_DIR: nvmDir,
      NLAB_NODE_VERSION: version
    }))
  }
}

function firstLine(result: RunResult): string | undefined {
  if (result.exitCode !== 0)
    return undefined
  return result.stdout.trim().split('\n')[0] || undefined
}

function commandPath(adapter: ManagerAdapter, version: string, command: string): string | undefined {
  return firstLine(adapter.exec(version, 'which', [command]))
}

function commandVersion(adapter: ManagerAdapter, version: string, command: string): string | undefined {
  return firstLine(adapter.exec(version, command, ['--version']))?.replace(/^v/, '')
}

export function inspectManagedNode(adapter: ManagerAdapter, pair: ToolchainPair): NodeSnapshot | undefined {
  const nodePath = commandPath(adapter, pair.node, 'node')
  if (!nodePath)
    return undefined
  return createBaselineNodeSnapshot({
    version: commandVersion(adapter, pair.node, 'node') ?? pair.node,
    nodePath,
    corepackPath: commandPath(adapter, pair.node, 'corepack'),
    pnpmPath: commandPath(adapter, pair.node, 'pnpm'),
    pnpxPath: commandPath(adapter, pair.node, 'pnpx'),
    pnpmVersion: commandVersion(adapter, pair.node, 'pnpm'),
    manager: adapter.name
  })
}

export function inspectBaselineNodes(
  adapter: ManagerAdapter,
  matrix: readonly ToolchainPair[] = TOOLCHAIN_MATRIX
): NodeSnapshot[] {
  return matrix.map(pair => inspectManagedNode(adapter, pair)).filter((node): node is NodeSnapshot => Boolean(node))
}
