import type { AggressivePlanPreview, ConservativePlanPreview, ExecutionOutcome, ExecutionPlan } from '../src/types'

import { stripVTControlCharacters } from 'node:util'

import { Chalk } from 'chalk'
import { describe, expect, it } from 'vitest'

import {
  formatAggressivePreview,
  formatConservativePreview,
  formatEnvironmentSnapshot,
  formatExecutionSummary,
  formatRollback,
  formatStepCompleted,
  formatStepFailed,
  formatStepProgress,
  formatStepStarted
} from '../src/lib/output'
import { createTerminalTheme } from '../src/lib/terminal-theme'

const plainTheme = createTerminalTheme(new Chalk({ level: 0 }))
const colorTheme = createTerminalTheme(new Chalk({ level: 1 }))

function plan(mode: 'conservative' | 'aggressive'): ExecutionPlan {
  return {
    mode,
    snapshotId: 'snapshot',
    choices: { mode, cleanupOldEnv: mode === 'aggressive' },
    assets: [],
    steps: [
      { id: mode === 'aggressive' ? 'backup' : 'prefetch', phase: mode === 'aggressive' ? 'backup' : 'prefetch', description: '准备环境', destructive: false, execute: async () => ({ ok: true }) },
      { id: 'verify', phase: 'verify', description: '验证全新 shell', destructive: false, execute: async () => ({ ok: true }) }
    ],
    expected: { toolchains: [{ node: '24.15.0', pnpm: '10.12.4', legacy: false }] }
  }
}

describe('human-readable CLI output', () => {
  it('explains the conservative plan before execution', () => {
    const preview: ConservativePlanPreview = {
      manager: 'fnm',
      installManager: false,
      defaultNode: '24.15.0',
      preserveDefault: true,
      nrmProvider: 'bun',
      pairs: [{ node: '14.21.3', pnpm: '7.4.1', legacy: true, installed: true, pnpmProvider: 'npm-global' }]
    }
    const output = formatConservativePreview(preview, plan('conservative'))
    expect(output).toContain('即将执行：保守方案')
    expect(output).toContain('manager: fnm（复用）')
    expect(output).toContain('Node 14.21.3 + pnpm 7.4.1')
    expect(output).toContain('确认后按顺序执行')
    expect(output).not.toContain('{"')
  })

  it('explains Vite+ defaults, exact cleanup, and passive proto handling', () => {
    const preview: AggressivePlanPreview = {
      defaultPolicy: 'upstream',
      manifest: {
        schemaVersion: 1,
        packages: [{ name: 'eslint', version: '10.6.0', source: 'registry', manager: 'npm', bins: ['eslint'], native: false, engineCompatible: true }],
        exceptions: [{ package: { name: 'native-cli', version: '1.0.0', source: 'registry', manager: 'npm', bins: ['native'], native: true, engineCompatible: true }, reason: 'native-addon' }],
        binConflicts: {}
      },
      references: [{ file: '/home/u/bin/tool', line: 2, text: '/home/u/.nvm/node', kind: 'absolute-node-path', autoReplace: false }],
      oldManagerPaths: ['/home/u/.nvm'],
      bunGlobalCleanup: ['eslint'],
      protoDetected: true
    }
    const output = formatAggressivePreview(preview, plan('aggressive'))
    expect(output).toContain('调用官方 installer，不指定版本，初始化 npm registry 使用 taobao')
    expect(output).toContain('package 下载源: 全流程使用 taobao；nrm source 配置策略不变')
    expect(output).toContain('旧 Corepack 不修改')
    expect(output).toContain('验证 fresh shell 后删除旧目录: /home/u/.nvm')
    expect(output).toContain('Bun runtime 保留；验证后移除 Bun globals: eslint')
    expect(output).toContain('不会修改或删除该目录')
    expect(output).toContain('native-cli@1.0.0: native-addon')
    expect(output).toContain('/home/u/bin/tool:2')
  })

  it('formats step, rollback, observed versions, and failure messages', () => {
    expect(formatStepStarted('安装 Vite+', plainTheme)).toBe('开始：安装 Vite+')
    expect(formatStepProgress('下载 installer', plainTheme)).toBe('进度：下载 installer')
    expect(formatStepCompleted('安装 Vite+', { ok: true, message: 'done' }, plainTheme)).toContain('完成：安装 Vite+：done')
    expect(formatStepFailed('安装 Vite+', 'boom', plainTheme)).toBe('失败：安装 Vite+：boom')
    expect(formatRollback('安装 Vite+', undefined, plainTheme)).toContain('回滚：正在恢复')
    expect(formatRollback('安装 Vite+', { ok: false, message: 'manual' }, plainTheme)).toContain('回滚失败：安装 Vite+：manual')

    const success: ExecutionOutcome = { ok: true, completed: [], rolledBack: [] }
    const successSummary = formatExecutionSummary({
      plan: plan('aggressive'),
      outcome: success,
      backupDir: '/backup',
      journalPath: '/journal',
      cleanupState: 'cleaned',
      shell: 'fish',
      observedVersions: { vitePlus: '0.3.0', node: '26.5.0', pnpm: '10.12.4', nrm: '1.3.1' },
      protoDetected: true
    })
    expect(successSummary).toContain('执行结果：完成')
    expect(successSummary).toContain('实际版本: vitePlus=0.3.0')
    expect(successSummary).toContain('不会修改或删除该目录')
    expect(successSummary).toContain('source ~/.config/fish/config.fish（或重开终端）')

    const failed: ExecutionOutcome = { ok: false, completed: [], rolledBack: [{ id: 'backup', result: { ok: true } }], failedStep: 'verify', error: 'boom' }
    const summary = formatExecutionSummary({ plan: plan('aggressive'), outcome: failed, backupDir: '/backup', journalPath: '/journal', shell: 'fish' })
    expect(summary).toContain('执行结果：失败')
    expect(summary).toContain('失败步骤: 验证全新 shell')
    expect(summary).toContain('rollback: 已完成')
    expect(summary).not.toContain('source ~/.config/fish/config.fish')
  })

  it('styles output without changing visible content', () => {
    const colored = formatStepCompleted('安装 Vite+', { ok: true, message: 'done' }, colorTheme)

    expect(colored).toContain('\u001B[')
    expect(stripVTControlCharacters(colored)).toBe('完成：安装 Vite+：done')
  })

  it('formats the existing environment snapshot fields in order', () => {
    const lines = formatEnvironmentSnapshot({
      platform: { os: 'darwin', arch: 'arm64' },
      shells: [{ shell: 'fish', rcFiles: [], managedHook: false }],
      pathEntries: [{ path: '/usr/bin', writable: false }],
      managers: [{ name: 'fnm', exists: true, defaultVersion: '24.15.0' }],
      baselineNodes: [],
      tools: [],
      projectDeclarations: { nodeVersion: '24.15.0' },
      network: { state: 'ready', proxyUsed: false }
    }, plainTheme)

    expect(lines).toEqual([
      '环境：darwin/arm64 shell=fish',
      'manager：fnm(default=24.15.0)',
      'baseline：none',
      'tools：none',
      'PATH：/usr/bin',
      '项目声明：nodeVersion=24.15.0'
    ])
  })
})
