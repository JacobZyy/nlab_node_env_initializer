import type { CliContext, CommandResult } from '../types'
import { defineCommand } from 'citty'
import { consola } from 'consola'
import pc from 'picocolors'
import { BUN_ACCEPTABLE_METHODS } from '../constants'
import { confirmOrYes } from '../lib/confirm'
import { detectTool } from '../lib/detect'
import { FailureList } from '../lib/failure'
import { installBun } from '../lib/install'
import { detectShell, getRcFiles, writeShellConfig } from '../lib/shell'
import { uninstallTool } from '../lib/uninstall'

export const bun = defineCommand({
  meta: {
    name: 'bun',
    description: 'Install bun via official script (skips if already installed via binary/brew/cargo)',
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

    const result = detectTool('bun', 'binary')
    const acceptable = [...BUN_ACCEPTABLE_METHODS].join('/')
    consola.info(`bun: ${result.exists ? `detected via ${result.method}` : 'not found'}, acceptable: ${acceptable}`)

    if (!ctx.force && result.exists && result.method && BUN_ACCEPTABLE_METHODS.has(result.method)) {
      consola.success(pc.green(`bun already installed via ${result.method}, skipping`))
      failures.printSummary()
      return { ok: true, completed, failures: [...failures.entries] }
    }

    if (result.exists && result.method && !BUN_ACCEPTABLE_METHODS.has(result.method)) {
      const ok = await confirmOrYes(
        `Replace bun (currently ${result.method}) with official install?`,
        ctx,
      )
      if (!ok) {
        failures.add({ step: 'confirm', target: 'bun', error: 'User declined', critical: false })
        failures.printSummary()
        return { ok: false, completed, failures: [...failures.entries] }
      }
      try {
        uninstallTool('bun', result.method)
        completed.push('uninstall old bun')
      }
      catch (err) {
        failures.add({
          step: 'uninstall bun',
          target: 'bun',
          error: err instanceof Error ? err.message : String(err),
          critical: true,
        })
        failures.printSummary()
        return { ok: false, completed, failures: [...failures.entries] }
      }
    }

    try {
      await installBun(ctx)
      completed.push('install bun via binary')
      consola.success(pc.green('bun installed successfully'))
    }
    catch (err) {
      failures.add({
        step: 'install bun',
        target: 'bun',
        error: err instanceof Error ? err.message : String(err),
        critical: true,
      })
      failures.printSummary()
      return { ok: false, completed, failures: [...failures.entries] }
    }

    const shell = detectShell()
    const rcfiles = getRcFiles(shell)
    writeShellConfig({ tool: 'bun', shell, rcfiles })
    completed.push('write shell config for bun')
    consola.info(pc.cyan('Shell PATH configured. Restart terminal or source rcfile.'))

    failures.printSummary()
    return { ok: !failures.hasCritical, completed, failures: [...failures.entries] }
  },
})
