import type {
  AggressivePlanPreview,
  EnvironmentSnapshot,
  GlobalPackageRecord,
  LegacyReference,
  UserChoices
} from '../../types'

import { isAbsolute, relative, resolve, sep } from 'node:path'
import { buildMigrationManifest } from '../migration/dedupe'

export class AggressivePlanError extends Error {
  override name = 'AggressivePlanError'
}

function oldManagerRoot(name: 'nvm' | 'fnm', path: string, home: string): string | undefined {
  const root = resolve(home, `.${name}`)
  const relativePath = relative(root, resolve(path))
  const insideRoot = relativePath === ''
    || (!isAbsolute(relativePath) && relativePath !== '..' && !relativePath.startsWith(`..${sep}`))
  return insideRoot ? root : undefined
}

// Migration preview intentionally converges inventory, cleanup, and legacy-path policy.
// eslint-disable-next-line nlab/nested_complexity
export function buildAggressivePreview(input: {
  snapshot: EnvironmentSnapshot
  choices: UserChoices
  home: string
  packages: readonly GlobalPackageRecord[]
  references: LegacyReference[]
}): AggressivePlanPreview {
  if (input.choices.mode !== 'aggressive')
    throw new AggressivePlanError('aggressive choices are required')
  if (!input.snapshot.shells.some(shell => shell.shell !== 'unknown' && shell.rcFiles.length > 0))
    throw new AggressivePlanError('aggressive migration requires a supported zsh, bash, or fish shell')
  const manifest = buildMigrationManifest(input.packages)
  const migrated = new Set(manifest.packages.map(pkg => `${pkg.name}\0${pkg.version}`))
  const excluded = new Set(manifest.exceptions.map(item => item.package))
  return {
    defaultPolicy: 'upstream',
    manifest,
    references: input.references,
    oldManagerPaths: [...new Set(input.snapshot.managers
      .filter(manager => manager.exists && (manager.name === 'nvm' || manager.name === 'fnm'))
      .flatMap((manager) => {
        const root = manager.path ? oldManagerRoot(manager.name as 'nvm' | 'fnm', manager.path, input.home) : undefined
        return root ? [root] : []
      }))],
    bunGlobalCleanup: [...new Set(input.packages
      .filter(pkg => pkg.manager === 'bun' && (
        (!excluded.has(pkg) && migrated.has(`${pkg.name}\0${pkg.version}`))
        || (pkg.name === 'nrm' && pkg.bins.includes('nrm'))
      ))
      .map(pkg => pkg.name))].sort(),
    protoDetected: input.snapshot.managers.some(manager => manager.name === 'proto' && manager.exists)
  }
}
