import type { RunJournal } from '../../types'

import { readFileSync } from 'node:fs'

import { STATE_SCHEMA_VERSION } from '../../constants'
import { atomicWriteFile } from './files'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function optionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string'
}

function validOrigin(value: unknown): boolean {
  if (!isRecord(value))
    return false
  return ['npm', 'nvm', 'fnm', 'bun'].includes(String(value.provider))
    && (value.owner === undefined || value.owner === 'nvm' || value.owner === 'fnm')
    && typeof value.version === 'string'
    && ['registry', 'git', 'file', 'workspace', 'link', 'unknown'].includes(String(value.source))
}

function validGlobalPackageResults(value: unknown): boolean {
  if (value === undefined)
    return true
  if (!Array.isArray(value))
    return false
  return value.every(item => isRecord(item)
    && typeof item.name === 'string'
    && optionalString(item.spec)
    && typeof item.required === 'boolean'
    && Array.isArray(item.origins)
    && item.origins.every(validOrigin)
    && (item.status === 'installed' || item.status === 'failed' || item.status === 'not-attempted')
    && optionalString(item.installedVersion)
    && optionalString(item.error)
    && (item.reason === undefined || item.reason === 'unreconstructable-spec' || item.reason === 'version-not-selected'))
}

function validCleanupTarget(value: unknown): boolean {
  return isRecord(value)
    && (value.manager === 'nvm' || value.manager === 'fnm')
    && Array.isArray(value.kinds)
    && value.kinds.length > 0
    && value.kinds.every(kind => kind === 'launcher' || kind === 'data')
    && typeof value.path === 'string'
}

function validCleanupResult(value: unknown): boolean {
  if (value === undefined)
    return true
  if (!isRecord(value)
    || !Array.isArray(value.managerDeleted)
    || !Array.isArray(value.managerFailed)
    || !Array.isArray(value.bunRemoved)
    || !Array.isArray(value.bunFailed)) {
    return false
  }
  return value.managerDeleted.every(validCleanupTarget)
    && value.managerFailed.every(item => isRecord(item) && validCleanupTarget(item.target) && typeof item.error === 'string')
    && value.bunRemoved.every(item => typeof item === 'string')
    && value.bunFailed.every(item => isRecord(item) && typeof item.package === 'string' && typeof item.error === 'string')
}

function validJournalIdentity(value: Record<string, unknown>): boolean {
  return value.schemaVersion === STATE_SCHEMA_VERSION
    && typeof value.runId === 'string'
    && typeof value.snapshotId === 'string'
    && (value.mode === 'conservative' || value.mode === 'aggressive')
}

function validJournalProgress(value: Record<string, unknown>): boolean {
  const statuses = new Set<string>(['planned', 'executing', 'verified', 'rollback-required', 'rolled-back', 'partial', 'complete'])
  return typeof value.status === 'string'
    && statuses.has(value.status)
    && Array.isArray(value.completedStepIds)
    && value.completedStepIds.every(id => typeof id === 'string')
}

// All persisted optional projections are validated at this single decoder boundary.
// eslint-disable-next-line nlab/nested_complexity
function isRunJournal(value: unknown): value is RunJournal {
  return isRecord(value)
    && validJournalIdentity(value)
    && validJournalProgress(value)
    && validGlobalPackageResults(value.globalPackageResults)
    && validCleanupResult(value.cleanupResult)
}

export function writeRunJournal(path: string, journal: RunJournal): void {
  if (journal.schemaVersion !== STATE_SCHEMA_VERSION)
    throw new Error(`unsupported journal schemaVersion: ${String(journal.schemaVersion)}`)
  atomicWriteFile(path, `${JSON.stringify(journal, null, 2)}\n`)
}

// eslint-disable-next-line nlab/nested_complexity
export function readRunJournal(path: string): RunJournal {
  const value = JSON.parse(readFileSync(path, 'utf8')) as unknown
  if (!isRunJournal(value))
    throw new Error('invalid run journal')
  return value
}
