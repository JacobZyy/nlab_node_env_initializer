import type { CommandResult, FailureEntry } from '../types'
import { defineCommand } from 'citty'
import { consola } from 'consola'
import pc from 'picocolors'
import { bun } from './bun'
import { corepack } from './corepack'
import { fnm } from './fnm'
import { nrm } from './nrm'

interface AllArgs {
  yes: boolean
  registry?: string
  verbose: boolean
}

async function runStep(name: string, run: (ctx: { args: AllArgs }) => Promise<CommandResult | undefined>, args: AllArgs): Promise<CommandResult> {
  consola.info(pc.cyan(`\n=== ${name} ===`))
  const result = await run({ args })
  return (result ?? { ok: true, completed: [], failures: [] }) as CommandResult
}

export const all = defineCommand({
  meta: {
    name: 'all',
    description: 'Run bun → fnm → corepack → nrm in dependency order',
  },
  args: {
    yes: { type: 'boolean', alias: ['y'], default: false, description: 'Skip prompts' },
    registry: { type: 'string', description: 'Override download mirror' },
    verbose: { type: 'boolean', alias: ['v'], default: false },
  },
  async run({ args }): Promise<CommandResult> {
    const allArgs: AllArgs = {
      yes: args.yes,
      registry: args.registry || undefined,
      verbose: args.verbose,
    }
    const allCompleted: string[] = []
    const allFailures: FailureEntry[] = []

    const steps: [string, (ctx: { args: AllArgs }) => Promise<CommandResult | undefined>][] = [
      ['bun', bun.run as (ctx: { args: AllArgs }) => Promise<CommandResult | undefined>],
      ['fnm', fnm.run as (ctx: { args: AllArgs }) => Promise<CommandResult | undefined>],
      ['corepack', corepack.run as (ctx: { args: AllArgs }) => Promise<CommandResult | undefined>],
      ['nrm', nrm.run as (ctx: { args: AllArgs }) => Promise<CommandResult | undefined>],
    ]

    for (const [name, run] of steps) {
      const result = await runStep(name, run, allArgs)
      allCompleted.push(...(result.completed ?? []).map(s => `${name}: ${s}`))
      allFailures.push(...(result.failures ?? []))

      const hasCritical = (result.failures ?? []).some(f => f.critical)
      if (hasCritical) {
        consola.error(pc.red(`Critical failure at ${name}, aborting all`))
        return { ok: false, completed: allCompleted, failures: allFailures }
      }
    }

    consola.success(pc.green('all tools processed'))
    return { ok: true, completed: allCompleted, failures: allFailures }
  },
})
