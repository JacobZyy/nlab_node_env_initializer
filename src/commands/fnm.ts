import type { CliContext, CommandResult, InstallMethod } from '../types'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { defineCommand } from 'citty'
import { consola } from 'consola'
import pc from 'picocolors'
import { confirmOrYes } from '../lib/confirm'
import { detectTool } from '../lib/detect'
import { FailureList } from '../lib/failure'
import { installFnm } from '../lib/install'
import { buildMigrationPlan, detectNvm, enumerateNvmVersions, executeMigration } from '../lib/nvm'
import { detectShell, getRcFiles, writeShellConfig } from '../lib/shell'
import { uninstallTool } from '../lib/uninstall'

export const fnm = defineCommand({
  meta: {
    name: 'fnm',
    description: 'Install fnm (node version manager) + migrate from nvm',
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

    const fnmPreferred: InstallMethod = detectTool('fnm', 'binary').exists
      ? detectTool('fnm', 'binary').method ?? 'binary'
      : 'binary'

    const result = detectTool('fnm', fnmPreferred)
    consola.info(`fnm: ${result.exists ? `detected via ${result.method}` : 'not found'}, preferred: ${fnmPreferred}`)

    if (result.exists && !result.needsReplace) {
      consola.success(pc.green('fnm already installed via preferred method, skipping'))
    }
    else {
      if (result.needsReplace) {
        const ok = await confirmOrYes(
          `Replace fnm (currently ${result.method}) with preferred install?`,
          ctx,
        )
        if (!ok) {
          failures.add({ step: 'confirm', target: 'fnm', error: 'User declined', critical: false })
          failures.printSummary()
          return { ok: false, completed, failures: [...failures.entries] }
        }
        try {
          uninstallTool('fnm', result.method!)
          completed.push('uninstall old fnm')
        }
        catch (err) {
          failures.add({
            step: 'uninstall fnm',
            target: 'fnm',
            error: err instanceof Error ? err.message : String(err),
            critical: true,
          })
          failures.printSummary()
          return { ok: false, completed, failures: [...failures.entries] }
        }
      }

      try {
        const usedMethod = await installFnm(ctx)
        completed.push(`install fnm via ${usedMethod}`)
        consola.success(pc.green(`fnm installed via ${usedMethod}`))
      }
      catch (err) {
        failures.add({
          step: 'install fnm',
          target: 'fnm',
          error: err instanceof Error ? err.message : String(err),
          critical: true,
        })
        failures.printSummary()
        return { ok: false, completed, failures: [...failures.entries] }
      }
    }

    const shell = detectShell()
    const rcfiles = getRcFiles(shell)
    writeShellConfig({ tool: 'fnm', shell, rcfiles })
    completed.push('write shell config for fnm')
    consola.info(pc.cyan('fnm env configured. Restart terminal or source rcfile.'))

    const nvmDetection = detectNvm()
    if (!nvmDetection.exists || !nvmDetection.dir) {
      consola.info(pc.cyan('nvm not detected, skipping migration'))
      failures.printSummary()
      return { ok: !failures.hasCritical, completed, failures: [...failures.entries] }
    }

    consola.info(pc.cyan(`nvm detected at ${nvmDetection.dir}, enumerating versions...`))
    const versions = enumerateNvmVersions(nvmDetection.dir, ctx)
    if (versions.length === 0) {
      consola.info(pc.cyan('nvm has no node versions, skipping migration'))
      failures.printSummary()
      return { ok: !failures.hasCritical, completed, failures: [...failures.entries] }
    }

    const plan = buildMigrationPlan(versions)
    const mins = Math.ceil(plan.estimatedSeconds / 60)
    consola.info(pc.cyan(`Found ${versions.length} versions, ${plan.totalPackages} global packages, ~${mins}min`))

    const migrateOk = await confirmOrYes(
      `Migrate ${versions.length} versions + ${plan.totalPackages} packages from nvm to fnm? nvm will be deleted.`,
      ctx,
    )
    if (!migrateOk) {
      failures.add({ step: 'confirm migration', target: 'nvm→fnm', error: 'User declined', critical: false })
      failures.printSummary()
      return { ok: false, completed, failures: [...failures.entries] }
    }

    executeMigration(plan, failures, ctx)
    completed.push('execute nvm→fnm migration')

    for (const rcfile of rcfiles) {
      try {
        const content = readFileSync(rcfile, 'utf-8')
        const nvmLinePatterns: RegExp[] = [
          /^\s*export\s+NVM_DIR=.*$/,
          /^\s*\[\s*-s\s+"\$NVM_DIR\/[^"]+"\s*\]\s*&&\s*\\?\.\s*".*"$/,
          /^\s*source\s+"\$NVM_DIR\/.*"$/,
        ]
        const lines = content.split('\n')
        const filtered = lines.filter(line => !nvmLinePatterns.some(p => p.test(line)))
        if (filtered.length !== lines.length) {
          writeFileSync(rcfile, filtered.join('\n'))
          completed.push(`remove nvm lines from ${rcfile}`)
        }
      }
      catch {
        consola.warn(`Failed to clean nvm lines from ${rcfile}`)
      }
    }

    try {
      rmSync(nvmDetection.dir, { recursive: true, force: true })
      completed.push('delete $NVM_DIR')
      consola.success(pc.green('nvm directory deleted'))
    }
    catch (err) {
      failures.add({
        step: 'delete $NVM_DIR',
        target: nvmDetection.dir,
        error: err instanceof Error ? err.message : String(err),
        critical: true,
      })
    }

    failures.printSummary()
    return { ok: !failures.hasCritical, completed, failures: [...failures.entries] }
  },
})
