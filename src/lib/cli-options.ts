import type { EnvironmentSnapshot, SetupMode, UserChoices } from '../types'

export class CliUsageError extends Error {
  override name = 'CliUsageError'
}

export interface RootCliOptions {
  mode?: string
  manager?: string
  nrmProvider?: string
  globalProvider?: string
  cleanupOldEnv: boolean
  keepOldEnv: boolean
  yes: boolean
  proxy?: string
  nonInteractive: boolean
  verbose: boolean
}

function enumValue<T extends string>(value: string | undefined, allowed: readonly T[], name: string): T | undefined {
  if (value === undefined)
    return undefined
  if (!allowed.includes(value as T))
    throw new CliUsageError(`${name} must be one of: ${allowed.join(', ')}`)
  return value as T
}

export function validateNonInteractiveChoices(
  options: RootCliOptions,
  snapshot: EnvironmentSnapshot,
  hasValidBunGlobals: boolean
): UserChoices {
  const mode = enumValue(options.mode, ['conservative', 'aggressive'] as const, '--mode')
  if (!mode)
    throw new CliUsageError('non-interactive execution requires --mode')
  const manager = enumValue(options.manager, ['nvm', 'fnm'] as const, '--manager')
  const nrmProvider = enumValue(options.nrmProvider, ['bun', 'node'] as const, '--nrm-provider')
  const globalProvider = enumValue(options.globalProvider, ['bun', 'vite-plus'] as const, '--global-provider')
  if (options.cleanupOldEnv && options.keepOldEnv)
    throw new CliUsageError('--cleanup-old-env and --keep-old-env are mutually exclusive')

  if (mode === 'conservative') {
    const managers = snapshot.managers.filter(item => item.exists && (item.name === 'nvm' || item.name === 'fnm'))
    if (managers.length > 1 && !manager)
      throw new CliUsageError('nvm/fnm conflict requires --manager')
    const hasBun = snapshot.tools.some(tool => tool.name === 'bun' && tool.exists)
    if (hasBun && !nrmProvider)
      throw new CliUsageError('existing Bun requires --nrm-provider')
    return { mode, manager, nrmProvider, cleanupOldEnv: false }
  }

  if (hasValidBunGlobals && !globalProvider)
    throw new CliUsageError('valid Bun globals require --global-provider')
  if (!options.cleanupOldEnv && !options.keepOldEnv)
    throw new CliUsageError('aggressive non-interactive execution requires --cleanup-old-env or --keep-old-env')
  return { mode, globalProvider: globalProvider ?? 'vite-plus', cleanupOldEnv: options.cleanupOldEnv }
}

export function parseMode(value: string | undefined): SetupMode | undefined {
  return enumValue(value, ['conservative', 'aggressive'] as const, '--mode')
}
