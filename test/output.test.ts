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
    assets: mode === 'conservative' ? [{ id: 'node', required: true, consumer: 'curl', source: 'node-mirror', url: 'https://example/node' }] : [],
    steps: [
      { id: mode === 'aggressive' ? 'backup' : 'prefetch', phase: mode === 'aggressive' ? 'backup' : 'prefetch', description: '准备环境', destructive: false, execute: async () => ({ ok: true }) },
      { id: 'verify', phase: 'verify', description: '验证全新 shell', destructive: false, execute: async () => ({ ok: true }) }
    ],
    expected: { toolchains: [{ node: '24.15.0', pnpm: '10.12.4', legacy: false }] }
  }
}

function aggressivePreview(): AggressivePlanPreview {
  return {
    defaultPolicy: 'upstream',
    manifest: {
      schemaVersion: 1,
      candidates: [
        { name: 'nrm', spec: 'nrm@1.3.1', requestedVersion: '1.3.1', required: true, origins: [{ provider: 'bun', version: '1.3.1', source: 'registry' }], bins: ['nrm'] },
        { name: 'eslint', spec: 'eslint@10.6.0', requestedVersion: '10.6.0', required: false, origins: [{ provider: 'npm', owner: 'fnm', version: '10.6.0', source: 'registry' }], bins: ['eslint'] }
      ],
      notAttempted: [{
        name: 'legacy-cli',
        spec: 'legacy-cli@1.0.0',
        required: false,
        origins: [{ provider: 'bun', version: '1.0.0', source: 'registry' }],
        status: 'not-attempted',
        reason: 'version-not-selected'
      }]
    },
    references: [
      { file: '/home/u/.zshrc', line: 2, text: 'eval "$(fnm env)"', kind: 'init', autoReplace: true },
      { file: '/home/u/bin/tool', line: 2, text: '/home/u/.nvm/node', kind: 'absolute-node-path', autoReplace: false }
    ],
    cleanupTargets: [
      { manager: 'fnm', kinds: ['launcher'], path: '/home/u/.fnm' },
      { manager: 'fnm', kinds: ['data'], path: '/home/u/.local/share/fnm' }
    ],
    projectDeclarationAction: 'replace-file',
    pnpmHome: '/home/u/Library/pnpm',
    protoDetected: true
  }
}

describe('human-readable CLI output', () => {
  it('explains conservative downloads before execution', () => {
    const preview: ConservativePlanPreview = {
      manager: 'fnm',
      installManager: false,
      defaultNode: '24.15.0',
      preserveDefault: true,
      nrmProvider: 'bun',
      pairs: [{ node: '14.21.3', pnpm: '7.4.1', legacy: true, installed: true, pnpmProvider: 'npm-global' }]
    }
    const output = formatConservativePreview(preview, plan('conservative'))
    expect(output).toContain('执行前下载并校验 1 个安装文件；全部准备成功后才修改环境')
    expect(output).toContain('Node 14.21.3 + pnpm 7.4.1')
    expect(output).not.toContain('资产门禁')
    expect(output).not.toContain('consumer')
  })

  it('explains base-tool ownership, exact cleanup, PNPM_HOME, and package actions', () => {
    const output = formatAggressivePreview(aggressivePreview(), plan('aggressive'))
    expect(output).toContain('npm / Corepack：随 Vite+ 管理的目标 Node 提供')
    expect(output).toContain('pnpm：由 Vite+ 安装上游默认版本')
    expect(output).toContain('nrm：作为用户全局包安装 nrm@1.3.1')
    expect(output).toContain('确认后由 Vite+ 按步骤下载并验证')
    expect(output).toContain('fnm 启动器目录：/home/u/.fnm')
    expect(output).toContain('fnm 数据目录：/home/u/.local/share/fnm')
    expect(output).toContain('备份现有 .node-version 文件')
    expect(output).toContain('保留原 PNPM_HOME /home/u/Library/pnpm')
    expect(output).toContain('新终端优先使用 Vite+ 的 pnpm，旧 pnpm 仍保留作备用')
    expect(output).toContain('仅在目标安装成功后删除这些 Bun 副本：nrm')
    expect(output).toContain('legacy-cli@1.0.0：不执行，目标环境同名包只能保留一个版本')
    expect(output).toContain('/home/u/.zshrc:2（旧 manager 初始化，将自动移除）')
    expect(output).toContain('/home/u/bin/tool:2（旧 Node 绝对路径，仅提示）')
    expect(output).toContain('不读取、不修改、不删除')
    expect(output).not.toContain('version-not-selected')
    expect(output).not.toContain('global CLI provider')
  })

  it('formats step, rollback, per-package fates, and failure messages', () => {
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
      globalPackageResults: [
        { name: 'cowsay', spec: 'cowsay@1.6.0', required: false, origins: [{ provider: 'bun', version: '1.6.0', source: 'registry' }], status: 'installed', installedVersion: '1.6.0' },
        { name: 'broken', spec: 'broken@1.0.0', required: false, origins: [{ provider: 'npm', owner: 'fnm', version: '1.0.0', source: 'registry' }], status: 'failed', error: 'fetch failed' }
      ],
      cleanupResult: {
        managerDeleted: [{ manager: 'fnm', kinds: ['launcher'], path: '/home/u/.fnm' }],
        managerFailed: [],
        bunRemoved: ['cowsay'],
        bunFailed: []
      },
      protoDetected: true
    })
    expect(successSummary).toContain('cowsay@1.6.0：安装成功，由 Vite+ 提供 1.6.0；Bun 副本已删除')
    expect(successSummary).toContain('broken@1.0.0：安装失败：fetch failed；原包已随 fnm 删除')
    expect(successSummary).toContain('旧环境: 清理完成')
    expect(successSummary).toContain('source ~/.config/fish/config.fish（或重开终端）')

    const partialCleanup: ExecutionOutcome = { ok: false, completed: [], rolledBack: [], failedStep: 'cleanup', error: 'data cleanup failed' }
    const partialSummary = formatExecutionSummary({
      plan: plan('aggressive'),
      outcome: partialCleanup,
      backupDir: '/backup',
      journalPath: '/journal',
      cleanupState: 'partial-cleanup-failed',
      globalPackageResults: [
        { name: 'broken', spec: 'broken@1.0.0', required: false, origins: [{ provider: 'npm', owner: 'fnm', version: '1.0.0', source: 'registry' }], status: 'failed', error: 'fetch failed' }
      ],
      cleanupResult: {
        managerDeleted: [{ manager: 'fnm', kinds: ['launcher'], path: '/home/u/.fnm' }],
        managerFailed: [{ target: { manager: 'fnm', kinds: ['data'], path: '/home/u/.local/share/fnm' }, error: 'unsafe' }],
        bunRemoved: [],
        bunFailed: []
      }
    })
    expect(partialSummary).toContain('执行结果：部分完成')
    expect(partialSummary).toContain('旧环境: 部分清理失败，详情见下方')
    expect(partialSummary).toContain('fnm 清理失败，原包可能仍在')
    expect(partialSummary).toContain('rollback: 未执行；清理阶段不会恢复已经删除的目录')

    const failed: ExecutionOutcome = { ok: false, completed: [], rolledBack: [{ id: 'backup', result: { ok: true } }], failedStep: 'verify', error: 'boom' }
    const summary = formatExecutionSummary({
      plan: plan('aggressive'),
      outcome: failed,
      backupDir: '/backup',
      journalPath: '/journal',
      shell: 'fish',
      globalPackageResults: [
        { name: 'cowsay', spec: 'cowsay@1.6.0', required: false, origins: [{ provider: 'bun', version: '1.6.0', source: 'registry' }], status: 'installed', installedVersion: '1.6.0' }
      ]
    })
    expect(summary).toContain('执行结果：失败')
    expect(summary).toContain('失败步骤: 验证全新 shell')
    expect(summary).toContain('rollback: 已完成')
    expect(summary).toContain('安装步骤成功，但整体已回滚；不再视为已由 Vite+ 承接')
    expect(summary).not.toContain('安装成功，由 Vite+ 提供')
    expect(summary).not.toContain('source ~/.config/fish/config.fish')
  })

  it('styles output without changing visible content', () => {
    const colored = formatStepCompleted('安装 Vite+', { ok: true, message: 'done' }, colorTheme)
    expect(colored).toContain('\u001B[')
    expect(stripVTControlCharacters(colored)).toBe('完成：安装 Vite+：done')
  })

  it('normalizes snapshot versions, Corepack state, proto, and packageManager integrity', () => {
    const snapshot = {
      platform: { os: 'darwin' as const, arch: 'arm64' as const },
      shells: [{ shell: 'fish' as const, rcFiles: [], managedHook: false }],
      pathEntries: [{ path: '/usr/bin', writable: false }],
      managers: [
        { name: 'fnm' as const, exists: true, version: 'fnm 1.39.0', defaultVersion: 'v24.15.0' },
        { name: 'proto' as const, exists: true }
      ],
      baselineNodes: [{ version: 'v24.15.0', path: '/node', manager: 'fnm' as const, pnpm: { name: 'pnpm', exists: true, version: 'pnpm 10.12.4' }, corepack: 'active' as const }],
      tools: [{ name: 'node', exists: true, path: '/node', version: 'v24.15.0' }],
      projectDeclarations: { packageManager: 'pnpm@10.12.4+sha512.deadbeef' },
      network: { state: 'ready' as const, proxyUsed: false }
    }
    const lines = formatEnvironmentSnapshot(snapshot, plainTheme)
    expect(lines).toContain('manager：fnm@1.39.0(default=24.15.0)')
    expect(lines).toContain('legacy：检测到 legacy ~/.proto 目录；本工具不读取、不修改、不删除。')
    expect(lines).toContain('baseline：fnm: node@24.15.0 / pnpm@10.12.4 / corepack=active')
    expect(lines).toContain('tools：node@24.15.0=/node')
    expect(lines).toContain('项目声明：packageManager=pnpm@10.12.4')
    expect(formatEnvironmentSnapshot(snapshot, plainTheme, { verbose: true })).toContain('项目声明：packageManager=pnpm@10.12.4+sha512.deadbeef')
  })
})
