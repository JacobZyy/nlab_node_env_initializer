import type { CorepackState, NodeSnapshot, ToolchainPair } from '../../types'

import { dirname, resolve } from 'node:path'

import { TOOLCHAIN_MATRIX } from '../../constants'

const VERSION_LINE_RE = /(?:^|\s)v?(\d+\.\d+\.\d+)(?:\s|$)/

export function parseManagerVersions(output: string): string[] {
  return [...new Set(output.split('\n').map((line) => {
    const match = VERSION_LINE_RE.exec(line)
    return match?.[1]
  }).filter((version): version is string => Boolean(version)))]
}

export function selectBaselineVersions(
  versions: readonly string[],
  matrix: readonly ToolchainPair[] = TOOLCHAIN_MATRIX
): string[] {
  const installed = new Set(versions)
  return matrix.map(pair => pair.node).filter(version => installed.has(version))
}

export function classifyCorepackState(
  nodePath: string,
  corepackPath: string | undefined,
  pnpmPath: string | undefined,
  pnpxPath?: string
): CorepackState {
  if (!corepackPath)
    return 'missing'
  if (!pnpmPath || !pnpxPath)
    return 'installed-disabled'

  const nodeBinDir = dirname(resolve(nodePath))
  const resolvedPnpm = resolve(pnpmPath)
  const resolvedPnpx = resolve(pnpxPath)
  return dirname(resolvedPnpm) === nodeBinDir && dirname(resolvedPnpx) === nodeBinDir ? 'active' : 'installed-disabled'
}

export function createBaselineNodeSnapshot(input: {
  version: string
  nodePath: string
  pnpmPath?: string
  pnpxPath?: string
  pnpmVersion?: string
  corepackPath?: string
  manager: 'nvm' | 'fnm' | 'proto'
}): NodeSnapshot {
  return {
    version: input.version,
    path: input.nodePath,
    manager: input.manager,
    corepack: classifyCorepackState(input.nodePath, input.corepackPath, input.pnpmPath, input.pnpxPath),
    pnpm: input.pnpmPath
      ? { name: 'pnpm', exists: true, path: input.pnpmPath, version: input.pnpmVersion, source: input.manager }
      : { name: 'pnpm', exists: false }
  }
}
