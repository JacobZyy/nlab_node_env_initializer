import type { NodeSnapshot, RunOptions, RunResult, ToolchainPair } from '../../types'

import { dirname } from 'node:path'

import { TOOLCHAIN_MATRIX } from '../../constants'
import { run } from '../run'
import { createBaselineNodeSnapshot } from './inventory'

export type ManagerCommandRunner = (cmd: string, args: string[], opts: RunOptions) => RunResult

export interface ManagerAdapter {
  name: 'nvm' | 'fnm' | 'proto'
  exec: (version: string, cmd: string, args?: string[]) => RunResult
}

function runOptions(env?: Record<string, string | undefined>): RunOptions {
  return { allowFail: true, env, timeout: 15_000 }
}

export function createFnmAdapter(
  fnmPath: string,
  runner: ManagerCommandRunner = run
): ManagerAdapter {
  return {
    name: 'fnm',
    exec: (version, cmd, args = []) => runner(fnmPath, ['exec', '--using', version, '--', cmd, ...args], runOptions())
  }
}

export function createNvmAdapter(
  nvmDir: string,
  runner: ManagerCommandRunner = run
): ManagerAdapter {
  const script = 'source "$NVM_DIR/nvm.sh" --no-use; nvm exec --silent "$NLAB_NODE_VERSION" "$@"'
  return {
    name: 'nvm',
    exec: (version, cmd, args = []) => runner('bash', ['-lc', script, 'nlab-nvm-exec', cmd, ...args], runOptions({
      NVM_DIR: nvmDir,
      NLAB_NODE_VERSION: version
    }))
  }
}

export function createProtoAdapter(
  protoPath: string,
  runner: ManagerCommandRunner = run
): ManagerAdapter {
  const pnpmByNode = new Map<string, string>(TOOLCHAIN_MATRIX.map(pair => [pair.node, pair.pnpm]))
  const protoHome = dirname(dirname(protoPath))
  return {
    name: 'proto',
    exec: (version, cmd, args = []) => {
      const pnpmVersion = pnpmByNode.get(version)
      const tools = [`node@${version}`, ...(pnpmVersion ? [`pnpm@${pnpmVersion}`] : [])]
      return runner(protoPath, ['exec', ...tools, '--', cmd, ...args], runOptions({
        PROTO_HOME: protoHome,
        PROTO_NODE_VERSION: version,
        PROTO_PNPM_VERSION: pnpmVersion
      }))
    }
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
