import type {
  AggressivePlanPreview,
  EnvironmentSnapshot,
  GlobalPackageRecord,
  LegacyReference,
  UserChoices
} from '../../types'

import { existsSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { LEGACY_NRM_VERSION, VITE_PLUS_VERSION } from '../../constants'
import { buildMigrationManifest } from '../migration/dedupe'

export class AggressivePlanError extends Error {
  override name = 'AggressivePlanError'
}

function exactVersion(value: string): boolean {
  return /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(value)
}

function selectGlobalProvider(
  snapshot: EnvironmentSnapshot,
  choices: UserChoices,
  records: readonly GlobalPackageRecord[]
): 'bun' | 'vite-plus' {
  const bunUsable = snapshot.tools.some(tool => tool.name === 'bun' && tool.exists)
    && records.some(record => record.manager === 'bun')
  if (!bunUsable)
    return 'vite-plus'
  if (!choices.globalProvider)
    throw new AggressivePlanError('valid Bun globals require an explicit global provider choice')
  return choices.globalProvider
}

function vitePlusDefault(snapshot: EnvironmentSnapshot): string | undefined {
  return snapshot.managers.find(manager => manager.name === 'vite-plus' && manager.exists)?.defaultVersion
}

function oldManagerRoot(name: 'nvm' | 'fnm', path: string, home: string): string | undefined {
  const root = resolve(home, `.${name}`)
  const relativePath = relative(root, resolve(path))
  const insideRoot = relativePath === ''
    || (!isAbsolute(relativePath) && relativePath !== '..' && !relativePath.startsWith(`..${sep}`))
  return insideRoot ? root : undefined
}

function legacyProtoPaths(snapshot: EnvironmentSnapshot, home: string): string[] {
  const path = resolve(home, '.proto')
  return existsSync(path) || snapshot.managers.some(manager => manager.name === 'proto' && manager.exists) ? [path] : []
}

// Migration preview intentionally converges provider, inventory, cleanup, and legacy-path policy.
// eslint-disable-next-line nlab/nested_complexity
export function buildAggressivePreview(input: {
  snapshot: EnvironmentSnapshot
  choices: UserChoices
  home: string
  currentNode: string
  packages: readonly GlobalPackageRecord[]
  references: LegacyReference[]
}): AggressivePlanPreview {
  if (input.choices.mode !== 'aggressive')
    throw new AggressivePlanError('aggressive choices are required')
  if (!exactVersion(input.currentNode))
    throw new AggressivePlanError('Current Node must be resolved to an exact version')

  const existingDefault = vitePlusDefault(input.snapshot)
  const preserveDefault = Boolean(existingDefault && exactVersion(existingDefault))
  const nrmPackageInitiallyPresent = input.packages.some(pkg => pkg.name === 'nrm')
  const nrmInitiallyPresent = nrmPackageInitiallyPresent || input.snapshot.tools.some(tool => tool.name === 'nrm' && tool.exists)
  const migrationRecords = nrmPackageInitiallyPresent
    ? input.packages
    : [...input.packages, { name: 'nrm', version: LEGACY_NRM_VERSION, source: 'registry' as const, manager: 'nvm' as const, bins: ['nrm'], native: false, engineCompatible: true }]
  return {
    vitePlusVersion: VITE_PLUS_VERSION,
    currentNode: input.currentNode,
    defaultNode: preserveDefault && existingDefault ? existingDefault : input.currentNode,
    preserveDefault,
    globalProvider: selectGlobalProvider(input.snapshot, input.choices, input.packages),
    nrmInitiallyPresent,
    manifest: buildMigrationManifest(migrationRecords),
    references: input.references,
    oldManagerPaths: input.snapshot.managers
      .filter(manager => manager.exists && (manager.name === 'nvm' || manager.name === 'fnm'))
      .flatMap((manager) => {
        const root = manager.path ? oldManagerRoot(manager.name as 'nvm' | 'fnm', manager.path, input.home) : undefined
        return root ? [root] : []
      }),
    legacyProtoPaths: legacyProtoPaths(input.snapshot, input.home)
  }
}
