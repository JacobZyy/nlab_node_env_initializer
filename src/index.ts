#!/usr/bin/env node
import process from 'node:process'

import { defineCommand, runMain } from 'citty'
import { consola } from 'consola'

import { AppError, runApplication } from './app'
import { CLI_VERSION } from './constants'
import { CliUsageError } from './lib/cli-options'

const main = defineCommand({
  meta: {
    name: 'nlab-node-env-init',
    version: CLI_VERSION,
    description: '统一初始化 Node/pnpm 工具链（保守 nvm/fnm 或激进 Vite+）'
  },
  args: {
    'mode': { type: 'string', description: 'conservative | aggressive' },
    'manager': { type: 'string', description: '保守模式冲突选择：nvm | fnm' },
    'nrm-provider': { type: 'string', description: '保守模式 nrm provider：bun | node' },
    'cleanup-old-env': { type: 'boolean', default: false, description: '激进非交互模式授权删除已展示的旧 nvm/fnm 与已迁移 Bun globals' },
    'proxy': { type: 'string', description: '仅本次 session 使用的 proxy assignments' },
    'non-interactive': { type: 'boolean', default: false, description: '禁止 prompts；缺失选择直接失败' },
    'yes': { type: 'boolean', alias: ['y'], default: false, description: '确认已完整指定的计划；不代选 mode 或授权 cleanup' },
    'verbose': { type: 'boolean', alias: ['v'], default: false, description: '输出详细执行信息' }
  },
  async run({ args }): Promise<void> {
    try {
      if (args._.length > 0)
        throw new CliUsageError(`unexpected positional arguments: ${args._.join(' ')}`)
      process.exitCode = await runApplication({
        mode: args.mode,
        manager: args.manager,
        nrmProvider: args['nrm-provider'],
        cleanupOldEnv: args['cleanup-old-env'],
        proxy: args.proxy,
        nonInteractive: args['non-interactive'],
        yes: args.yes,
        verbose: args.verbose
      })
    }
    catch (error) {
      if (error instanceof CliUsageError) {
        consola.error(error.message)
        process.exitCode = 2
        return
      }
      if (error instanceof AppError) {
        consola.error(error.message)
        process.exitCode = error.exitCode
        return
      }
      throw error
    }
  }
})

runMain(main)
