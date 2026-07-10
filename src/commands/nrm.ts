import type { CliContext, CommandResult } from '../types'
import { defineCommand } from 'citty'
import { consola } from 'consola'
import pc from 'picocolors'
import { BUN_ACCEPTABLE_METHODS } from '../constants'
import { confirmOrYes } from '../lib/confirm'
import { detectTool } from '../lib/detect'
import { FailureList } from '../lib/failure'
import { installNrm } from '../lib/install'
import { uninstallTool } from '../lib/uninstall'

export const nrm = defineCommand({
  meta: {
    name: 'nrm',
    description: 'Install nrm via bun -g and set npmmirror as default registry',
  },
  args: {
    yes: { type: 'boolean', alias: ['y'], default: false, description: 'Skip prompts' },
    registry: { type: 'string', description: 'Override download mirror' },
    verbose: { type: 'boolean', alias: ['v'], default: false },
    force: { type: 'boolean', default: false, description: 'Skip existence check, force reinstall' },
  },
  async run({ args }): Promise<CommandResult> {
    const ctx: CliContext = {
      yes: args.yes,
      registry: args.registry || undefined,
      verbose: args.verbose,
      force: args.force,
    }
    const failures = new FailureList()
    const completed: string[] = []

    const bunDetection = detectTool('bun', 'binary')
    if (!bunDetection.exists || !bunDetection.method || !BUN_ACCEPTABLE_METHODS.has(bunDetection.method)) {
      consola.error(pc.red('bun not installed. Run \'nlab-node-env-init bun\' first.'))
      failures.add({
        step: 'prereq bun',
        target: 'bun',
        error: `bun missing or wrong method (${bunDetection.method ?? 'none'})`,
        recoverCmd: 'nlab-node-env-init bun',
        critical: true,
      })
      failures.printSummary()
      return { ok: false, completed, failures: [...failures.entries] }
    }

    const result = detectTool('nrm', 'bun-global')
    consola.info(`nrm: ${result.exists ? `detected via ${result.method}` : 'not found'}, preferred: bun-global`)

    if (!ctx.force && result.exists && !result.needsReplace) {
      consola.success(pc.green('nrm already installed via bun-global, skipping'))
      failures.printSummary()
      return { ok: true, completed, failures: [...failures.entries] }
    }

    if (result.needsReplace) {
      const ok = await confirmOrYes(
        `Replace nrm (currently ${result.method}) with bun-global install?`,
        ctx,
      )
      if (!ok) {
        failures.add({ step: 'confirm', target: 'nrm', error: 'User declined', critical: false })
        failures.printSummary()
        return { ok: false, completed, failures: [...failures.entries] }
      }
      try {
        uninstallTool('nrm', result.method!)
        completed.push('uninstall old nrm')
      }
      catch (err) {
        failures.add({
          step: 'uninstall nrm',
          target: 'nrm',
          error: err instanceof Error ? err.message : String(err),
          critical: true,
        })
        failures.printSummary()
        return { ok: false, completed, failures: [...failures.entries] }
      }
    }

    try {
      installNrm(ctx)
      completed.push('install nrm via bun-global')
      consola.success(pc.green('nrm installed successfully'))
    }
    catch (err) {
      failures.add({
        step: 'install nrm',
        target: 'nrm',
        error: err instanceof Error ? err.message : String(err),
        critical: true,
      })
      failures.printSummary()
      return { ok: false, completed, failures: [...failures.entries] }
    }

    failures.printSummary()
    return { ok: !failures.hasCritical, completed, failures: [...failures.entries] }
  },
})
