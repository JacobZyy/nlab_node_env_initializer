import type { GlobalPackageRecord, MigrationException, MigrationManifest } from '../../types'

import { STATE_SCHEMA_VERSION } from '../../constants'

const EXCLUDED_PACKAGES = new Set(['npm', 'corepack', 'pnpm'])
const EXACT_SEMVER_RE = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Z.-]+))?$/i

function semverParts(version: string): { core: number[], prerelease?: string } | undefined {
  const match = EXACT_SEMVER_RE.exec(version)
  if (!match)
    return undefined
  const [coreText] = version.split('-', 1)
  if (!coreText)
    return undefined
  return { core: coreText.split('.').map(Number), prerelease: match[1] }
}

function compareSemver(left: string, right: string): number {
  const a = semverParts(left)
  const b = semverParts(right)
  if (!a || !b)
    return 0
  const coreComparison = a.core.reduce((result, value, index) => result || value - (b.core[index] ?? 0), 0)
  if (coreComparison)
    return coreComparison
  if (!a.prerelease && b.prerelease)
    return 1
  if (a.prerelease && !b.prerelease)
    return -1
  return (a.prerelease ?? '').localeCompare(b.prerelease ?? '', undefined, { numeric: true })
}

function classifyException(pkg: GlobalPackageRecord): MigrationException['reason'] | undefined {
  if (EXCLUDED_PACKAGES.has(pkg.name))
    return 'excluded'
  if (!semverParts(pkg.version))
    return 'invalid-version'
  if (pkg.source !== 'registry')
    return 'unsupported-source'
  if (pkg.native)
    return 'native-addon'
  if (!pkg.engineCompatible)
    return 'engine-incompatible'
  return undefined
}

function selectHighest(packages: readonly GlobalPackageRecord[]): GlobalPackageRecord[] {
  const selected = new Map<string, GlobalPackageRecord>()
  packages.forEach((pkg) => {
    const current = selected.get(pkg.name)
    if (!current || compareSemver(pkg.version, current.version) > 0)
      selected.set(pkg.name, pkg)
  })
  return [...selected.values()].sort((left, right) => left.name.localeCompare(right.name))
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
  const packages = selectHighest(candidates)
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
