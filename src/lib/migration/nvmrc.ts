import type { ProjectDeclarationAction } from '../../types'

import { existsSync, lstatSync, readlinkSync, renameSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'

const NODE_VERSION_LINK_TARGET = '.nvmrc'

export function inspectNodeVersionSymlink(cwd: string): ProjectDeclarationAction {
  const source = join(cwd, '.nvmrc')
  const destination = join(cwd, '.node-version')
  if (!existsSync(source))
    return 'no-nvmrc'
  try {
    const stat = lstatSync(destination)
    if (stat.isSymbolicLink())
      return readlinkSync(destination) === NODE_VERSION_LINK_TARGET ? 'keep-symlink' : 'replace-symlink'
    if (stat.isFile())
      return 'replace-file'
    throw new Error(`project .node-version is not a file or symlink: ${destination}`)
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return 'create-symlink'
    throw error
  }
}

/** Keep .nvmrc authoritative; .node-version is always one relative symlink. */
export function ensureNodeVersionSymlink(cwd: string): ProjectDeclarationAction {
  const action = inspectNodeVersionSymlink(cwd)
  if (action === 'no-nvmrc' || action === 'keep-symlink')
    return action

  const destination = join(cwd, '.node-version')
  const temporary = `${destination}.tmp-${String(process.pid)}-${String(Date.now())}`
  try {
    symlinkSync(NODE_VERSION_LINK_TARGET, temporary)
    renameSync(temporary, destination)
  }
  finally {
    rmSync(temporary, { force: true })
  }
  return action
}
