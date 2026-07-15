import type { GlobalPackageRecord, MigrationException, MigrationManifest } from '../../types'

import { STATE_SCHEMA_VERSION } from '../../constants'

const EXCLUDED_PACKAGES = new Set(['npm', 'corepack', 'pnpm', 'nrm'])
const EXACT_SEMVER_RE = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Z.-]+))?$/i

function classifyException(pkg: GlobalPackageRecord): MigrationException['reason'] | undefined {
  if (EXCLUDED_PACKAGES.has(pkg.name))
    return 'excluded'
  if (!EXACT_SEMVER_RE.test(pkg.version))
    return 'invalid-version'
  if (pkg.bins.length === 0)
    return 'no-bin'
  if (pkg.bins.some(bin => !/^[\w][\w.-]*$/.test(bin)))
    return 'invalid-bin'
  if (pkg.source !== 'registry')
    return 'unsupported-source'
  if (pkg.native)
    return 'native-addon'
  if (!pkg.engineCompatible)
    return 'engine-incompatible'
  return undefined
}

function selectUnambiguous(packages: readonly GlobalPackageRecord[], exceptions: MigrationException[]): GlobalPackageRecord[] {
  const grouped = new Map<string, GlobalPackageRecord[]>()
  packages.forEach(pkg => grouped.set(pkg.name, [...(grouped.get(pkg.name) ?? []), pkg]))
  return [...grouped.entries()].flatMap(([, records]) => {
    if (new Set(records.map(record => record.version)).size > 1) {
      records.forEach(pkg => exceptions.push({ package: pkg, reason: 'version-conflict' }))
      return []
    }
    const selected = records.find(record => record.manager === 'npm') ?? records[0]
    if (!selected)
      return []
    return [{
      ...selected,
      bins: [...new Set(records.flatMap(record => record.bins))].sort()
    }]
  }).sort((left, right) => left.name.localeCompare(right.name))
}

function findBinConflicts(packages: readonly GlobalPackageRecord[]): Record<string, string[]> {
  const owners = new Map<string, string[]>()
  packages.forEach(pkg => pkg.bins.forEach((bin) => {
    owners.set(bin, [...(owners.get(bin) ?? []), pkg.name])
  }))
  return Object.fromEntries([...owners.entries()].filter(([, names]) => new Set(names).size > 1).map(([bin, names]) => [bin, [...new Set(names)].sort()]))
}

// Composition boundary for independently classified package records.
// eslint-disable-next-line nlab/nested_complexity
export function buildMigrationManifest(records: readonly GlobalPackageRecord[]): MigrationManifest {
  const exceptions: MigrationException[] = []
  const candidates = records.filter((pkg) => {
    const reason = classifyException(pkg)
    if (reason)
      exceptions.push({ package: pkg, reason })
    return !reason
  })
  const packages = selectUnambiguous(candidates, exceptions)
  const binConflicts = findBinConflicts(packages)
  const conflictedPackages = new Set(Object.values(binConflicts).flat())
  const safePackages = packages.filter((pkg) => {
    if (!conflictedPackages.has(pkg.name))
      return true
    exceptions.push({ package: pkg, reason: 'bin-conflict' })
    return false
  })
  return {
    schemaVersion: STATE_SCHEMA_VERSION,
    packages: safePackages,
    exceptions,
    binConflicts
  }
}
