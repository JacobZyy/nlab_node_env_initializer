#!/usr/bin/env node
import process from 'node:process'
import { defineCommand, runMain } from 'citty'
import { consola } from 'consola'
import pc from 'picocolors'
import { all } from './commands/all'
import { bun } from './commands/bun'
import { corepack } from './commands/corepack'
import { fnm } from './commands/fnm'
import { nrm } from './commands/nrm'

const main = defineCommand({
  meta: {
    name: 'nlab-node-env-init',
    version: '0.0.0',
    description: 'Initialize node environment management tools (bun / fnm / corepack / nrm)',
  },
  args: {
    yes: {
      type: 'boolean',
      alias: ['y'],
      description: 'Skip all confirm prompts, use recommended strategy',
      default: false,
    },
    registry: {
      type: 'string',
      description: 'Override default npmmirror download source',
    },
    verbose: {
      type: 'boolean',
      alias: ['v'],
      description: 'Print executed commands',
      default: false,
    },
    forceBun: { type: 'boolean', default: false, description: 'Force reinstall bun' },
    forceFnm: { type: 'boolean', default: false, description: 'Force reinstall fnm' },
    forceCorepack: { type: 'boolean', default: false, description: 'Force reinstall corepack' },
    forceNrm: { type: 'boolean', default: false, description: 'Force reinstall nrm' },
  },
  subCommands: {
    bun,
    fnm,
    corepack,
    nrm,
    all,
  },
  async run({ args }): Promise<void> {
    // No subcommand → default to `all`
    consola.info(pc.cyan('No subcommand specified, defaulting to all (bun → fnm → nrm → corepack)'))
    const allCtx = {
      args: {
        yes: args.yes,
        y: args.yes,
        registry: args.registry ?? '',
        verbose: args.verbose,
        v: args.verbose,
        forceBun: args.forceBun,
        forceFnm: args.forceFnm,
        forceCorepack: args.forceCorepack,
        forceNrm: args.forceNrm,
        _: [],
      },
      rawArgs: [],
      cmd: 'all',
    }
    const result = await (all.run as (ctx: typeof allCtx) => Promise<{ ok: boolean }>)(allCtx)
    if (!result.ok)
      process.exit(1)
  },
})

runMain(main)
