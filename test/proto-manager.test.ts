import type { ManagerCommandRunner } from '../src/lib/managers/adapter'

import { describe, expect, it, vi } from 'vitest'

import { installProtoToolchains, mergeProtoConfig } from '../src/lib/managers/proto'

describe('proto config', () => {
  it('preserves unknown sections and comments while updating managed keys', () => {
    const input = '# user comment\ntelemetry = true\ncustom = "keep"\n\n[settings]\nauto-install = true\nunknown = 1\n\n[tools.pnpm]\nregistry-url = "old"\n'
    const result = mergeProtoConfig(input, { autoInstall: false })
    expect(result).toContain('# user comment')
    expect(result).toContain('custom = "keep"')
    expect(result).toContain('unknown = 1')
    expect(result).toContain('telemetry = false')
    expect(result).toContain('auto-install = false')
    expect(result).toContain('registry-url = "https://rcnpm.zhuanspirit.com"')
    expect(result).toContain('dist-url = "https://npmmirror.com/mirrors/node/v{version}/{file}"')
  })

  it('is idempotent', () => {
    const once = mergeProtoConfig('', { autoInstall: true })
    expect(mergeProtoConfig(once, { autoInstall: true })).toBe(once)
  })
})

describe('proto toolchain installer', () => {
  it('installs exact tools before pinning a missing default', () => {
    const calls: string[][] = []
    const runner: ManagerCommandRunner = vi.fn((cmd, args) => {
      calls.push([cmd, ...args])
      return { stdout: '', stderr: '', exitCode: 0 }
    })
    installProtoToolchains({
      protoPath: '/home/.proto/bin/proto',
      protoHome: '/home/.proto',
      nodes: ['14.21.3', '24.15.0'],
      pnpmVersions: ['7.4.1', '10.12.4'],
      defaultNode: '24.15.0',
      preserveDefault: false,
      env: {},
      runner
    })
    expect(calls.map(call => call.slice(1))).toEqual([
      ['install', 'node', '14.21.3'],
      ['install', 'node', '24.15.0'],
      ['pin', '--to', 'global', 'node', '24.15.0'],
      ['install', 'pnpm', '7.4.1'],
      ['install', 'pnpm', '10.12.4'],
      ['status']
    ])
    expect(runner).toHaveBeenCalledWith('/home/.proto/bin/proto', ['install', 'node', '14.21.3'], expect.objectContaining({ stream: true }))
  })

  it('does not reset an existing valid default', () => {
    const runner: ManagerCommandRunner = vi.fn(() => ({ stdout: '', stderr: '', exitCode: 0 }))
    installProtoToolchains({ protoPath: '/proto', protoHome: '/home/.proto', nodes: [], pnpmVersions: [], defaultNode: '26.5.0', preserveDefault: true, env: {}, runner })
    expect(runner).toHaveBeenCalledTimes(1)
    expect(runner).toHaveBeenCalledWith('/proto', ['status'], expect.anything())
  })
})
