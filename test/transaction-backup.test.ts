import type { RunJournal } from '../src/types'
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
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
    const config = join(root, '.prototools')
    const backupDir = join(root, 'backup')
    expect(createBackup([config], backupDir).entries).toEqual([{ originalPath: config, existed: false }])
    writeFileSync(config, 'created during transaction')
    restoreBackup(backupDir)
    expect(existsSync(config)).toBe(false)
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
      completedStepIds: ['prefetch']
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
})
