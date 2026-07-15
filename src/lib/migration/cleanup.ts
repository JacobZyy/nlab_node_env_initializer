import type { OldManagerCleanupTarget } from '../../types'

import { existsSync, lstatSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

const ALLOWED_MANAGER_DIRS = new Set(['.nvm', '.fnm'])

function isInsideHome(path: string, home: string): boolean {
  const child = relative(home, path)
  return child !== '' && !isAbsolute(child) && child !== '..' && !child.startsWith(`..${sep}`)
}

function assertPathChainHasNoSymlink(path: string, home: string): void {
  const child = relative(home, path)
  let cursor = home
  child.split(sep).filter(Boolean).forEach((part) => {
    cursor = join(cursor, part)
    if (lstatSync(cursor).isSymbolicLink())
      throw new Error(`cleanup path must not contain a symlink: ${path}`)
  })
}

function validateLauncherPath(path: string, lexicalHome: string, realHome: string): string {
  if (dirname(path) !== lexicalHome || !ALLOWED_MANAGER_DIRS.has(basename(path)))
    throw new Error(`cleanup path is outside the manager allowlist: ${path}`)
  assertPathChainHasNoSymlink(path, lexicalHome)
  const real = realpathSync(path)
  if (dirname(real) !== realHome || !ALLOWED_MANAGER_DIRS.has(basename(real)))
    throw new Error(`cleanup realpath escaped HOME: ${path}`)
  return real
}

function validDirectory(path: string): boolean {
  if (!existsSync(path))
    return false
  const stat = lstatSync(path)
  return stat.isDirectory() && !stat.isSymbolicLink()
}

function validateFnmDataStructure(path: string): void {
  const nodeVersions = join(path, 'node-versions')
  if (!validDirectory(nodeVersions))
    throw new Error(`cleanup FNM data root has no node-versions directory: ${path}`)
  const aliases = join(path, 'aliases')
  const hasAliases = validDirectory(aliases)
  const hasNodeInstall = readdirSync(nodeVersions, { withFileTypes: true }).some(entry => entry.isDirectory() && !entry.isSymbolicLink())
  if (!hasAliases && !hasNodeInstall)
    throw new Error(`cleanup FNM data root has no known FNM structure: ${path}`)
}

function validateDataPath(path: string, lexicalHome: string, realHome: string, expectedFnmDir: string | undefined): string {
  const expected = expectedFnmDir && (isAbsolute(expectedFnmDir) ? resolve(expectedFnmDir) : resolve(lexicalHome, expectedFnmDir))
  if (!expected || resolve(path) !== expected)
    throw new Error(`cleanup FNM data root differs from snapshot: ${path}`)
  if (!isInsideHome(path, lexicalHome) || basename(path) !== 'fnm')
    throw new Error(`cleanup FNM data root is outside HOME: ${path}`)
  assertPathChainHasNoSymlink(path, lexicalHome)
  const real = realpathSync(path)
  if (!isInsideHome(real, realHome) || basename(real) !== 'fnm')
    throw new Error(`cleanup FNM data realpath escaped HOME: ${path}`)
  validateFnmDataStructure(real)
  return real
}

// Cleanup validation intentionally keeps all path-safety decisions at one boundary.
// eslint-disable-next-line nlab/nested_complexity
export function validateCleanupTarget(target: OldManagerCleanupTarget, home: string, expectedFnmDir?: string): string {
  const lexicalHome = resolve(home)
  const realHome = realpathSync(home)
  const absolute = resolve(target.path)
  if (target.kinds.length === 0)
    throw new Error(`cleanup target has no kind: ${target.path}`)
  if (target.kinds.includes('launcher'))
    return validateLauncherPath(absolute, lexicalHome, realHome)
  if (target.manager !== 'fnm' || !target.kinds.includes('data'))
    throw new Error(`unsupported cleanup target: ${target.path}`)
  return validateDataPath(absolute, lexicalHome, realHome, expectedFnmDir)
}

export interface CleanupResult {
  deleted: OldManagerCleanupTarget[]
  failed: Array<{ target: OldManagerCleanupTarget, error: string }>
}

// eslint-disable-next-line nlab/nested_complexity
export function cleanupOldManagerPaths(
  targets: readonly OldManagerCleanupTarget[],
  home: string,
  expectedFnmDir?: string
): CleanupResult {
  const result: CleanupResult = { deleted: [], failed: [] }
  // eslint-disable-next-line nlab/nested_complexity
  targets.forEach((target) => {
    try {
      const validated = validateCleanupTarget(target, home, expectedFnmDir)
      rmSync(validated, { recursive: true })
      result.deleted.push({ ...target, kinds: [...target.kinds], path: validated })
    }
    catch (error) {
      result.failed.push({ target, error: error instanceof Error ? error.message : String(error) })
    }
  })
  return result
}
