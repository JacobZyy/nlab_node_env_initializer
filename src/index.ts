#!/usr/bin/env node
import process from 'node:process'
import * as p from '@clack/prompts'
import { defineCommand, runMain } from 'citty'
import { consola } from 'consola'
import pc from 'picocolors'

const main = defineCommand({
  meta: {
    name: 'nlab-node-env-init',
    version: '0.0.0',
    description: 'Initialize node environment management tools',
  },
  args: {
    name: {
      type: 'positional',
      description: 'Project name',
      required: false,
    },
    template: {
      type: 'string',
      alias: ['t'],
      description: 'Template preset to use',
    },
    yes: {
      type: 'boolean',
      alias: ['y'],
      description: 'Skip prompts and use defaults',
      default: false,
    },
  },
  async run({ args }) {
    p.intro(pc.bgCyan(pc.black(' nlab node env initializer ')))

    const projectName = args.name
      ?? await p.text({
        message: 'Project name?',
        placeholder: 'my-project',
        defaultValue: 'my-project',
      })

    if (p.isCancel(projectName)) {
      p.cancel('Operation cancelled.')
      process.exit(0)
    }

    consola.info(`Target project: ${pc.cyan(String(projectName))}`)

    p.outro(pc.green('Setup complete!'))

    if (!args.yes)
      consola.success(`Initialized ${String(projectName)}`)
  },
})

runMain(main)
