import type {
  GlobalPackageMigrationCandidate,
  GlobalPackageMigrationResult,
  GlobalPackageOrigin,
  GlobalPackageRecord,
  MigrationManifest
} from '../../types'

import { STATE_SCHEMA_VERSION } from '../../constants'

const NODE_PROVIDED_PACKAGES = new Set(['npm', 'corepack', 'pnpm'])
const PACKAGE_NAME_RE = /^(?:@[a-z0-9][\w.~-]*\/)?[a-z0-9][\w.~-]*$/i
const EXACT_SEMVER_RE = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Z-]+(?:\.[0-9A-Z-]+)*)?(?:\+[0-9A-Z-]+(?:\.[0-9A-Z-]+)*)?$/i

function origin(record: GlobalPackageRecord): GlobalPackageOrigin {
  const owner = record.owner ?? (record.manager === 'nvm' || record.manager === 'fnm' ? record.manager : undefined)
  return {
    provider: record.manager,
    ...(owner ? { owner } : {}),
    version: record.version,
    source: record.source
  }
}

function origins(records: readonly GlobalPackageRecord[]): GlobalPackageOrigin[] {
  const seen = new Set<string>()
  return records.flatMap((record) => {
    const value = origin(record)
    const key = `${value.provider}\0${value.owner ?? ''}\0${value.version}\0${value.source}`
    if (seen.has(key))
      return []
    seen.add(key)
    return [value]
  })
}

function bins(records: readonly GlobalPackageRecord[]): string[] {
  return [...new Set(records.flatMap(record => record.bins))].sort()
}

function notAttempted(
  name: string,
  records: readonly GlobalPackageRecord[],
  reason: GlobalPackageMigrationResult['reason'],
  spec?: string
): GlobalPackageMigrationResult {
  return {
    name,
    ...(spec ? { spec } : {}),
    required: name === 'nrm',
    origins: origins(records),
    status: 'not-attempted',
    reason
  }
}

function selectVersion(records: readonly GlobalPackageRecord[]): string {
  const npmVersion = records.find(record => record.manager === 'npm')?.version
  return npmVersion ?? [...new Set(records.map(record => record.version))].sort((left, right) => left.localeCompare(right))[0]!
}

function candidate(name: string, records: readonly GlobalPackageRecord[]): GlobalPackageMigrationCandidate {
  const version = records[0]!.version
  return {
    name,
    spec: `${name}@${version}`,
    requestedVersion: version,
    required: name === 'nrm',
    origins: origins(records),
    bins: bins(records)
  }
}

/** Build install attempts without guessing runtime compatibility. */
// eslint-disable-next-line nlab/nested_complexity
export function buildMigrationManifest(records: readonly GlobalPackageRecord[]): MigrationManifest {
  const candidates: GlobalPackageMigrationCandidate[] = []
  const unresolved: GlobalPackageMigrationResult[] = []
  const grouped = new Map<string, GlobalPackageRecord[]>()

  records.forEach((record) => {
    if (NODE_PROVIDED_PACKAGES.has(record.name))
      return
    grouped.set(record.name, [...(grouped.get(record.name) ?? []), record])
  })

  grouped.forEach((packageRecords, name) => {
    const reconstructable = packageRecords.filter(record => PACKAGE_NAME_RE.test(record.name) && EXACT_SEMVER_RE.test(record.version))
    const invalid = packageRecords.filter(record => !reconstructable.includes(record))
    if (invalid.length > 0)
      unresolved.push(notAttempted(name, invalid, 'unreconstructable-spec'))
    if (reconstructable.length === 0)
      return

    const selectedVersion = selectVersion(reconstructable)
    const selected = reconstructable.filter(record => record.version === selectedVersion)
    candidates.push(candidate(name, selected))

    const otherVersions = new Map<string, GlobalPackageRecord[]>()
    reconstructable.filter(record => record.version !== selectedVersion).forEach((record) => {
      otherVersions.set(record.version, [...(otherVersions.get(record.version) ?? []), record])
    })
    otherVersions.forEach((versionRecords, version) => {
      unresolved.push(notAttempted(name, versionRecords, 'version-not-selected', `${name}@${version}`))
    })
  })

  if (!grouped.has('nrm')) {
    candidates.push({ name: 'nrm', spec: 'nrm', required: true, origins: [], bins: ['nrm'] })
  }

  return {
    schemaVersion: STATE_SCHEMA_VERSION,
    candidates: candidates.sort((left, right) => Number(right.required) - Number(left.required) || left.name.localeCompare(right.name)),
    notAttempted: unresolved.sort((left, right) => left.name.localeCompare(right.name) || (left.spec ?? '').localeCompare(right.spec ?? ''))
  }
}
