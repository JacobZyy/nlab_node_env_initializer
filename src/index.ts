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
  },
  subCommands: {
    bun,
    fnm,
    corepack,
    nrm,
    all,
  },
  run() {
    consola.error(pc.red('No subcommand specified. Available: bun, fnm, corepack, nrm, all'))
    consola.info(pc.cyan('Run "nlab-node-env-init --help" for usage.'))
    process.exit(1)
  },
})

runMain(main)
