import type { RunJournal } from '../../types'

import { readFileSync } from 'node:fs'

import { STATE_SCHEMA_VERSION } from '../../constants'
import { atomicWriteFile } from './files'

export function writeRunJournal(path: string, journal: RunJournal): void {
  if (journal.schemaVersion !== STATE_SCHEMA_VERSION)
    throw new Error(`unsupported journal schemaVersion: ${String(journal.schemaVersion)}`)
  atomicWriteFile(path, `${JSON.stringify(journal, null, 2)}\n`)
}

export function readRunJournal(path: string): RunJournal {
  const value = JSON.parse(readFileSync(path, 'utf8')) as unknown
  if (typeof value !== 'object' || value === null)
    throw new Error('invalid run journal')
  const journal = value as RunJournal
  const statuses: RunJournal['status'][] = ['planned', 'executing', 'verified', 'rollback-required', 'rolled-back', 'partial', 'complete']
  if (journal.schemaVersion !== STATE_SCHEMA_VERSION
    || typeof journal.runId !== 'string'
    || typeof journal.snapshotId !== 'string'
    || (journal.mode !== 'conservative' && journal.mode !== 'aggressive')
    || !statuses.includes(journal.status)
    || !Array.isArray(journal.completedStepIds)
    || !journal.completedStepIds.every(id => typeof id === 'string')) {
    throw new Error('invalid run journal')
  }
  return journal
}
