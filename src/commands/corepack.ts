import type { CliContext, CommandResult } from '../types'
import { defineCommand } from 'citty'
import { consola } from 'consola'
import pc from 'picocolors'
import { confirmOrYes } from '../lib/confirm'
import { detectTool } from '../lib/detect'
import { FailureList } from '../lib/failure'
import { installCorepack } from '../lib/install'
import { uninstallTool } from '../lib/uninstall'

export const corepack = defineCommand({
  meta: {
    name: 'corepack',
    description: 'Install corepack via bun -g and activate pnpm',
  },
  args: {
    yes: { type: 'boolean', alias: ['y'], default: false, description: 'Skip prompts' },
    registry: { type: 'string', description: 'Override download mirror' },
    verbose: { type: 'boolean', alias: ['v'], default: false },
  },
  async run({ args }): Promise<CommandResult> {
    const ctx: CliContext = {
      yes: args.yes,
      registry: args.registry || undefined,
      verbose: args.verbose,
    }
    const failures = new FailureList()
    const completed: string[] = []

    const nodeDetection = detectTool('node', 'binary')
    if (!nodeDetection.exists) {
      consola.error(pc.red('Node not found. Run \'nlab-node-env-init fnm\' first.'))
      failures.add({
        step: 'prereq node',
        target: 'node',
        error: 'node not found',
        recoverCmd: 'nlab-node-env-init fnm',
        critical: true,
      })
      failures.printSummary()
      return { ok: false, completed, failures: [...failures.entries] }
    }

    const bunDetection = detectTool('bun', 'binary')
    if (!bunDetection.exists || bunDetection.method !== 'binary') {
      consola.error(pc.red('bun not installed via binary. Run \'nlab-node-env-init bun\' first.'))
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

    const result = detectTool('corepack', 'bun-global')
    consola.info(`corepack: ${result.exists ? `detected via ${result.method}` : 'not found'}, preferred: bun-global`)

    if (result.exists && !result.needsReplace) {
      consola.success(pc.green('corepack already installed via bun-global, skipping'))
      failures.printSummary()
      return { ok: true, completed, failures: [...failures.entries] }
    }

    if (result.needsReplace) {
      const ok = await confirmOrYes(
        `Replace corepack (currently ${result.method}) with bun-global install?`,
        ctx,
      )
      if (!ok) {
        failures.add({ step: 'confirm', target: 'corepack', error: 'User declined', critical: false })
        failures.printSummary()
        return { ok: false, completed, failures: [...failures.entries] }
      }
      try {
        uninstallTool('corepack', result.method!)
        completed.push('uninstall old corepack')
      }
      catch (err) {
        failures.add({
          step: 'uninstall corepack',
          target: 'corepack',
          error: err instanceof Error ? err.message : String(err),
          critical: true,
        })
        failures.printSummary()
        return { ok: false, completed, failures: [...failures.entries] }
      }
    }

    try {
      installCorepack(ctx)
      completed.push('install corepack via bun-global')
      consola.success(pc.green('corepack installed successfully'))
    }
    catch (err) {
      failures.add({
        step: 'install corepack',
        target: 'corepack',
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
