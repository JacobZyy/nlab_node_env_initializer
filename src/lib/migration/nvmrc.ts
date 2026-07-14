import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { atomicWriteFile } from '../transaction/files'

export function normalizeNvmrcDeclaration(content: string): string | undefined {
  const value = content.trim()
  if (!value || value.includes('\n') || value.includes('\r'))
    return undefined
  if (/^v?\d+(?:\.\d+){0,2}$/.test(value))
    return value.replace(/^v/, '')
  if (/^(?:node|stable|lts|lts\/\*)$/.test(value))
    return value
  return undefined
}

/** Copy only a safe Node declaration; never invokes the broad `vp migrate` command. */
export function migrateNvmrcToNodeVersion(cwd: string): boolean {
  const source = join(cwd, '.nvmrc')
  const destination = join(cwd, '.node-version')
  if (!existsSync(source) || existsSync(destination))
    return false
  const declaration = normalizeNvmrcDeclaration(readFileSync(source, 'utf8'))
  if (!declaration)
    throw new Error(`unsupported .nvmrc declaration; refusing automatic migration: ${source}`)
  atomicWriteFile(destination, `${declaration}\n`)
  return true
}
