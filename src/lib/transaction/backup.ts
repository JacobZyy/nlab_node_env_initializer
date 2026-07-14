import type { Stats } from 'node:fs'

import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, lstatSync, mkdirSync, readFileSync, readlinkSync, rmSync, symlinkSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

import { atomicWriteFile } from './files'

interface BackupEntry {
  originalPath: string
  backupName?: string
  existed: boolean
  kind?: 'file' | 'symlink'
  linkTarget?: string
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
    let stat: Stats
    try {
      stat = lstatSync(originalPath)
    }
    catch {
      return { originalPath: resolve(originalPath), existed: false }
    }
    if (stat.isSymbolicLink()) {
      return {
        originalPath: resolve(originalPath),
        existed: true,
        kind: 'symlink' as const,
        linkTarget: readlinkSync(originalPath)
      }
    }
    if (!stat.isFile())
      throw new Error(`backup path is not a file or symlink: ${originalPath}`)
    const backupName = `${String(index)}-${basename(originalPath)}`
    copyFileSync(originalPath, join(backupDir, backupName))
    return { originalPath: resolve(originalPath), backupName, existed: true, kind: 'file' as const, mode: stat.mode & 0o777 }
  })
  const manifest = { schemaVersion: 1 as const, entries }
  atomicWriteFile(join(backupDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  return manifest
}

export function fileSha256(path: string): string | undefined {
  try {
    const stat = lstatSync(path)
    const content = stat.isSymbolicLink() ? `symlink\0${readlinkSync(path)}` : readFileSync(path)
    return createHash('sha256').update(content).digest('hex')
  }
  catch {
    return undefined
  }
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
    if (entry.kind === 'symlink') {
      if (entry.linkTarget === undefined)
        throw new Error(`missing backup symlink target for: ${entry.originalPath}`)
      rmSync(entry.originalPath, { force: true })
      mkdirSync(dirname(entry.originalPath), { recursive: true, mode: 0o700 })
      symlinkSync(entry.linkTarget, entry.originalPath)
      return entry.originalPath
    }
    if (!entry.backupName)
      throw new Error(`missing backup name for: ${entry.originalPath}`)
    const source = join(backupDir, entry.backupName)
    try {
      lstatSync(source)
    }
    catch {
      throw new Error(`missing backup file: ${entry.backupName}`)
    }
    rmSync(entry.originalPath, { force: true })
    mkdirSync(dirname(entry.originalPath), { recursive: true, mode: 0o700 })
    copyFileSync(source, entry.originalPath)
    if (entry.mode !== undefined)
      chmodSync(entry.originalPath, entry.mode)
    return entry.originalPath
  })
}
