import type { RunJournal } from '../src/types'
import { chmodSync, existsSync, mkdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { createBackup, fileSha256, restoreBackup } from '../src/lib/transaction/backup'
import { readRunJournal, writeRunJournal } from '../src/lib/transaction/journal'

function tempRoot(name: string): string {
  const root = join(tmpdir(), `nlab-${name}-${String(process.pid)}-${String(Date.now())}`)
  mkdirSync(root)
  return root
}

describe('backup and restore', () => {
  it('restores the exact original paths', () => {
    const root = tempRoot('backup')
    const rc = join(root, '.zshrc')
    writeFileSync(rc, 'before\n')
    chmodSync(rc, 0o640)
    const backupDir = join(root, 'backups', 'run')
    expect(createBackup([rc], backupDir).entries).toHaveLength(1)
    writeFileSync(rc, 'after\n')
    expect(restoreBackup(backupDir)).toEqual([rc])
    expect(readFileSync(rc, 'utf8')).toBe('before\n')
    expect(statSync(rc).mode & 0o777).toBe(0o640)
  })

  it('removes files that did not exist before the transaction', () => {
    const root = tempRoot('backup-new-file')
    const config = join(root, '.new-config')
    const backupDir = join(root, 'backup')
    expect(createBackup([config], backupDir).entries).toEqual([{ originalPath: config, existed: false }])
    writeFileSync(config, 'created during transaction')
    restoreBackup(backupDir)
    expect(existsSync(config)).toBe(false)
  })

  it('restores symlink identity and target without dereferencing it', () => {
    const root = tempRoot('backup-symlink')
    const link = join(root, 'node')
    const backupDir = join(root, 'backup')
    symlinkSync('old-runtime', link)
    const originalHash = fileSha256(link)
    createBackup([link], backupDir)
    rmSync(link)
    symlinkSync('new-runtime', link)
    expect(fileSha256(link)).not.toBe(originalHash)
    restoreBackup(backupDir, { [link]: fileSha256(link) })
    expect(readlinkSync(link)).toBe('old-runtime')
    expect(fileSha256(link)).toBe(originalHash)
  })

  it('refuses to overwrite a concurrent user edit during rollback', () => {
    const root = tempRoot('backup-concurrent')
    const rc = join(root, '.zshrc')
    writeFileSync(rc, 'before\n')
    const backupDir = join(root, 'backup')
    createBackup([rc], backupDir)
    writeFileSync(rc, 'our mutation\n')
    const expected = fileSha256(rc)
    writeFileSync(rc, 'user concurrent edit\n')
    expect(() => restoreBackup(backupDir, { [rc]: expected })).toThrow('concurrent modification')
    expect(readFileSync(rc, 'utf8')).toBe('user concurrent edit\n')
  })

  it('fails visibly if a backup manifest is invalid', () => {
    const root = tempRoot('bad-backup')
    writeFileSync(join(root, 'manifest.json'), '{}')
    expect(() => restoreBackup(root)).toThrow('backup manifest')
  })
})

describe('run journal', () => {
  it('round-trips versioned state through atomic writes', () => {
    const root = tempRoot('journal')
    const path = join(root, 'runs', 'run.json')
    const journal: RunJournal = {
      schemaVersion: 1,
      runId: 'run',
      snapshotId: 'snapshot',
      mode: 'aggressive',
      status: 'executing',
      completedStepIds: ['prefetch'],
      globalPackageResults: [{
        name: 'cowsay',
        spec: 'cowsay@1.6.0',
        required: false,
        origins: [{ provider: 'bun', version: '1.6.0', source: 'registry' }],
        status: 'installed',
        installedVersion: '1.6.0'
      }],
      cleanupResult: {
        managerDeleted: [{ manager: 'fnm', kinds: ['data'], path: '/home/u/.local/share/fnm' }],
        managerFailed: [],
        bunRemoved: ['cowsay'],
        bunFailed: []
      }
    }
    writeRunJournal(path, journal)
    expect(readRunJournal(path)).toEqual(journal)
  })

  it('rejects unsupported schema versions', () => {
    const root = tempRoot('bad-journal')
    const path = join(root, 'run.json')
    writeFileSync(path, JSON.stringify({ schemaVersion: 2, runId: 'run', completedStepIds: [] }))
    expect(() => readRunJournal(path)).toThrow('invalid run journal')
  })

  it('rejects malformed mode, status, and completed step ids', () => {
    const root = tempRoot('bad-journal-fields')
    const path = join(root, 'run.json')
    writeFileSync(path, JSON.stringify({ schemaVersion: 1, runId: 'run', snapshotId: 'snapshot', mode: 'other', status: 'done', completedStepIds: [1] }))
    expect(() => readRunJournal(path)).toThrow('invalid run journal')
  })

  it('rejects malformed global package results', () => {
    const root = tempRoot('bad-journal-packages')
    const path = join(root, 'run.json')
    writeFileSync(path, JSON.stringify({
      schemaVersion: 1,
      runId: 'run',
      snapshotId: 'snapshot',
      mode: 'aggressive',
      status: 'executing',
      completedStepIds: [],
      globalPackageResults: [{ name: 'cowsay', status: 'maybe' }]
    }))
    expect(() => readRunJournal(path)).toThrow('invalid run journal')
  })

  it('rejects malformed package origins and cleanup results', () => {
    const root = tempRoot('bad-journal-cleanup')
    const path = join(root, 'run.json')
    const base = {
      schemaVersion: 1,
      runId: 'run',
      snapshotId: 'snapshot',
      mode: 'aggressive',
      status: 'executing',
      completedStepIds: []
    }
    writeFileSync(path, JSON.stringify({
      ...base,
      globalPackageResults: [{ name: 'cowsay', required: false, origins: [{}], status: 'installed' }]
    }))
    expect(() => readRunJournal(path)).toThrow('invalid run journal')
    writeFileSync(path, JSON.stringify({
      ...base,
      cleanupResult: { managerDeleted: [{ manager: 'fnm', kinds: ['data'], path: 1 }], managerFailed: [], bunRemoved: [], bunFailed: [] }
    }))
    expect(() => readRunJournal(path)).toThrow('invalid run journal')
  })
})
