#!/usr/bin/env node
import { defineCommand, runMain } from 'citty'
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
})

runMain(main)
