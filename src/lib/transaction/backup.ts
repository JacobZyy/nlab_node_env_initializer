import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

import { atomicWriteFile } from './files'

interface BackupEntry {
  originalPath: string
  backupName?: string
  existed: boolean
  mode?: number
}

interface BackupManifest {
  schemaVersion: 1
  entries: BackupEntry[]
}

function readManifest(backupDir: string): BackupManifest {
  const value = JSON.parse(readFileSync(join(backupDir, 'manifest.json'), 'utf8')) as unknown
  if (typeof value !== 'object' || value === null || !('schemaVersion' in value) || !('entries' in value))
    throw new Error('invalid backup manifest')
  const manifest = value as BackupManifest
  if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.entries))
    throw new Error('unsupported backup manifest')
  return manifest
}

export function createBackup(paths: readonly string[], backupDir: string): BackupManifest {
  mkdirSync(backupDir, { recursive: true, mode: 0o700 })
  const entries = [...new Set(paths)].map((originalPath, index) => {
    if (!existsSync(originalPath))
      return { originalPath: resolve(originalPath), existed: false }
    const backupName = `${String(index)}-${basename(originalPath)}`
    copyFileSync(originalPath, join(backupDir, backupName))
    return { originalPath: resolve(originalPath), backupName, existed: true, mode: statSync(originalPath).mode & 0o777 }
  })
  const manifest = { schemaVersion: 1 as const, entries }
  atomicWriteFile(join(backupDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  return manifest
}

export function fileSha256(path: string): string | undefined {
  return existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : undefined
}

export function restoreBackup(backupDir: string, expectedCurrentHashes: Readonly<Record<string, string | undefined>> = {}): string[] {
  const manifest = readManifest(backupDir)
  return manifest.entries.map((entry) => {
    if (Object.hasOwn(expectedCurrentHashes, entry.originalPath) && fileSha256(entry.originalPath) !== expectedCurrentHashes[entry.originalPath])
      throw new Error(`concurrent modification detected; refusing to overwrite: ${entry.originalPath}`)
    if (!entry.existed) {
      rmSync(entry.originalPath, { force: true })
      return entry.originalPath
    }
    if (!entry.backupName)
      throw new Error(`missing backup name for: ${entry.originalPath}`)
    const source = join(backupDir, entry.backupName)
    if (!existsSync(source))
      throw new Error(`missing backup file: ${entry.backupName}`)
    copyFileSync(source, entry.originalPath)
    if (entry.mode !== undefined)
      chmodSync(entry.originalPath, entry.mode)
    return entry.originalPath
  })
}
