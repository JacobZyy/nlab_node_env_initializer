import type { AggressivePlanPreview, ConservativePlanPreview, ExecutionOutcome, ExecutionPlan } from '../src/types'

import { describe, expect, it } from 'vitest'

import {
  formatAggressivePreview,
  formatConservativePreview,
  formatExecutionSummary,
  formatRollback,
  formatStepCompleted,
  formatStepFailed,
  formatStepStarted
} from '../src/lib/output'

function plan(mode: 'conservative' | 'aggressive'): ExecutionPlan {
  return {
    mode,
    snapshotId: 'snapshot',
    choices: { mode, globalProvider: mode === 'aggressive' ? 'vite-plus' : undefined, cleanupOldEnv: false },
    assets: [{ id: 'asset', required: true, consumer: 'vite-plus', source: 'package-registry', url: 'https://example.invalid' }],
    steps: [
      { id: 'prefetch', phase: 'prefetch', description: '校验全部资产', destructive: false, execute: async () => ({ ok: true }) },
      { id: 'verify', phase: 'verify', description: '验证全新 shell', destructive: false, execute: async () => ({ ok: true }) }
    ],
    expected: { toolchains: [] }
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

  it('explains destructive impact, migrations, and manual findings for aggressive mode', () => {
    const preview: AggressivePlanPreview = {
      vitePlusVersion: '0.2.4',
      currentNode: '26.5.0',
      defaultNode: '26.5.0',
      preserveDefault: false,
      globalProvider: 'vite-plus',
      nrmInitiallyPresent: true,
      manifest: {
        schemaVersion: 1,
        packages: [{ name: 'eslint', version: '10.6.0', source: 'registry', manager: 'nvm', bins: ['eslint'], native: false, engineCompatible: true }],
        exceptions: [{ package: { name: 'native-cli', version: '1.0.0', source: 'registry', manager: 'nvm', bins: ['native'], native: true, engineCompatible: true }, reason: 'native-addon' }],
        binConflicts: {}
      },
      references: [{ file: '/home/u/bin/tool', line: 2, text: '/home/u/.nvm/node', kind: 'absolute-node-path', autoReplace: false }],
      oldManagerPaths: ['/home/u/.nvm'],
      legacyProtoPaths: ['/home/u/.proto']
    }
    const output = formatAggressivePreview(preview, plan('aggressive'))
    expect(output).toContain('即将执行：激进方案')
    expect(output).toContain('停用旧 Corepack shim 与 nvm/fnm/proto 初始化')
    expect(output).toContain('legacy proto: /home/u/.proto（只脱离 PATH，目录始终保留）')
    expect(output).toContain('eslint@10.6.0')
    expect(output).toContain('native-cli@1.0.0: native-addon')
    expect(output).toContain('/home/u/bin/tool:2')
    expect(output).not.toContain('{"')
  })

  it('formats step, rollback, success, partial, and failure messages', () => {
    expect(formatStepStarted('安装 Vite+')).toBe('开始：安装 Vite+')
    expect(formatStepCompleted('安装 Vite+', { ok: true, message: 'done' })).toContain('完成：安装 Vite+：done')
    expect(formatStepFailed('安装 Vite+', 'boom')).toBe('失败：安装 Vite+：boom')
    expect(formatRollback('安装 Vite+')).toContain('回滚：正在恢复')
    expect(formatRollback('安装 Vite+', { ok: false, message: 'manual' })).toContain('回滚失败：安装 Vite+：manual')

    const success: ExecutionOutcome = { ok: true, completed: [], rolledBack: [] }
    const successSummary = formatExecutionSummary({ plan: plan('aggressive'), outcome: success, backupDir: '/backup', journalPath: '/journal', cleanupState: 'partial-old-environment-retained', shell: 'fish' })
    expect(successSummary).toContain('执行结果：部分完成')
    expect(successSummary).toContain('source ~/.config/fish/config.fish（或重开终端）')
    const failed: ExecutionOutcome = { ok: false, completed: [], rolledBack: [{ id: 'prefetch', result: { ok: true } }], failedStep: 'verify', error: 'boom' }
    const summary = formatExecutionSummary({ plan: plan('aggressive'), outcome: failed, backupDir: '/backup', journalPath: '/journal', shell: 'fish' })
    expect(summary).toContain('执行结果：失败')
    expect(summary).toContain('失败步骤: 验证全新 shell')
    expect(summary).toContain('rollback: 已完成')
    expect(summary).not.toContain('source ~/.config/fish/config.fish')
  })
})
