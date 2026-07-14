import { lstatSync, realpathSync, rmSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'

const ALLOWED_MANAGER_DIRS = new Set(['.nvm', '.fnm'])

export function validateCleanupPath(path: string, home: string): string {
  const expectedHome = realpathSync(home)
  const absolute = resolve(path)
  if (realpathSync(dirname(absolute)) !== expectedHome || !ALLOWED_MANAGER_DIRS.has(basename(absolute)))
    throw new Error(`cleanup path is outside the manager allowlist: ${path}`)
  const stat = lstatSync(absolute)
  if (stat.isSymbolicLink())
    throw new Error(`cleanup path must not be a symlink: ${path}`)
  const real = realpathSync(absolute)
  if (dirname(real) !== expectedHome || !ALLOWED_MANAGER_DIRS.has(basename(real)))
    throw new Error(`cleanup realpath escaped HOME: ${path}`)
  return real
}

export interface CleanupResult {
  deleted: string[]
  failed: Array<{ path: string, error: string }>
}

export function cleanupOldManagerPaths(paths: readonly string[], home: string): CleanupResult {
  const result: CleanupResult = { deleted: [], failed: [] }
  const validated: string[] = []
  paths.forEach((path) => {
    try {
      validated.push(validateCleanupPath(path, home))
    }
    catch (error) {
      result.failed.push({ path, error: error instanceof Error ? error.message : String(error) })
    }
  })
  if (result.failed.length > 0)
    return result
  validated.forEach((path) => {
    try {
      rmSync(path, { recursive: true })
      result.deleted.push(path)
    }
    catch (error) {
      result.failed.push({ path, error: error instanceof Error ? error.message : String(error) })
    }
  })
  return result
}
