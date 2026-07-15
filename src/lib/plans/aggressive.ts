import type {
  AggressivePlanPreview,
  EnvironmentSnapshot,
  GlobalPackageRecord,
  LegacyReference,
  OldManagerCleanupTarget,
  UserChoices
} from '../../types'

import { isAbsolute, relative, resolve, sep } from 'node:path'
import { buildMigrationManifest } from '../migration/dedupe'
import { inspectNodeVersionSymlink } from '../migration/nvmrc'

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

function cleanupTargets(input: { snapshot: EnvironmentSnapshot, home: string }): OldManagerCleanupTarget[] {
  const targets: OldManagerCleanupTarget[] = input.snapshot.managers
    .filter(manager => manager.exists && (manager.name === 'nvm' || manager.name === 'fnm'))
    .flatMap((manager) => {
      const root = manager.path ? oldManagerRoot(manager.name as 'nvm' | 'fnm', manager.path, input.home) : undefined
      return root ? [{ manager: manager.name as 'nvm' | 'fnm', kinds: ['launcher'] as Array<'launcher' | 'data'>, path: root }] : []
    })
  const fnmExists = input.snapshot.managers.some(manager => manager.name === 'fnm' && manager.exists)
  const fnmDir = input.snapshot.environment?.fnmDir
  if (fnmExists && fnmDir) {
    targets.push({
      manager: 'fnm',
      kinds: ['data'],
      path: isAbsolute(fnmDir) ? resolve(fnmDir) : resolve(input.home, fnmDir)
    })
  }

  const merged = new Map<string, OldManagerCleanupTarget>()
  targets.forEach((target) => {
    const existing = merged.get(target.path)
    if (!existing) {
      merged.set(target.path, target)
      return
    }
    existing.kinds = [...new Set([...existing.kinds, ...target.kinds])]
  })
  return [...merged.values()].sort((left, right) => left.path.localeCompare(right.path))
}

// Migration preview intentionally converges inventory, cleanup, and legacy-path policy.

export function buildAggressivePreview(input: {
  snapshot: EnvironmentSnapshot
  choices: UserChoices
  home: string
  cwd: string
  packages: readonly GlobalPackageRecord[]
  references: LegacyReference[]
}): AggressivePlanPreview {
  if (input.choices.mode !== 'aggressive')
    throw new AggressivePlanError('aggressive choices are required')
  if (!input.snapshot.shells.some(shell => shell.shell !== 'unknown' && shell.rcFiles.length > 0))
    throw new AggressivePlanError('aggressive migration requires a supported zsh, bash, or fish shell')
  return {
    defaultPolicy: 'upstream',
    manifest: buildMigrationManifest(input.packages),
    references: input.references,
    cleanupTargets: cleanupTargets(input),
    projectDeclarationAction: inspectNodeVersionSymlink(input.cwd),
    pnpmHome: input.snapshot.environment?.pnpmHome,
    protoDetected: input.snapshot.managers.some(manager => manager.name === 'proto' && manager.exists)
  }
}
