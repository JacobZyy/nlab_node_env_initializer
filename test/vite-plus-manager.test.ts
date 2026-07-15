import type { ManagerCommandRunner } from '../src/lib/managers/adapter'

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import {
  bootstrapVitePlusDefaults,
  inspectVitePlus,
  installVitePlusDefault,
  installVitePlusGlobals,
  prepareVitePlusToolchains,
  verifyVitePlusGlobalBins,
  verifyVitePlusToolchains,
  vitePlusPlatformSuffix
} from '../src/lib/managers/vite-plus'

function root(): string {
  const path = join(tmpdir(), `nlab-vite-plus-manager-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  mkdirSync(path)
  return path
}

describe('vite+ manager', () => {
  it('maps supported platforms', () => {
    expect(vitePlusPlatformSuffix({ os: 'darwin', arch: 'arm64' })).toBe('darwin-arm64')
    expect(vitePlusPlatformSuffix({ os: 'linux', arch: 'x64' })).toBe('linux-x64-gnu')
    expect(() => vitePlusPlatformSuffix({ os: 'win32', arch: 'x64' })).toThrow('unsupported')
  })

  it('reuses only an absolute, executable Vite+ CLI with an exact observed version', () => {
    const workspace = root()
    const home = join(workspace, '.vite-plus')
    const path = join(home, 'bin', 'vp')
    mkdirSync(join(home, 'bin'), { recursive: true })
    writeFileSync(path, 'vp')
    const runner: ManagerCommandRunner = vi.fn((_cmd, args) => ({
      stdout: args[0] === '--version' ? 'vite-plus/0.3.0\n' : 'help\n',
      stderr: '',
      exitCode: 0
    }))
    expect(inspectVitePlus({ path, vitePlusHome: home, env: {}, runner })).toEqual({ path, version: '0.3.0' })
    expect(inspectVitePlus({ path: 'vp', vitePlusHome: home, env: {}, runner })).toBeUndefined()
  })

  it('runs the upstream installer with neutral HOME and no version override', async () => {
    const workspace = root()
    const home = join(workspace, '.vite-plus')
    const installerRoot = join(workspace, 'installer')
    const progress: string[] = []
    const runner: ManagerCommandRunner = vi.fn((cmd, args, _options) => {
      if (cmd === 'curl')
        writeFileSync(args[args.indexOf('--output') + 1]!, '#!/bin/sh\n')
      if (cmd === 'bash') {
        mkdirSync(join(home, 'bin'), { recursive: true })
        writeFileSync(join(home, 'bin', 'vp'), 'vp')
      }
      if (cmd === join(home, 'bin', 'vp'))
        return { stdout: args[0] === '--version' ? 'vite-plus/0.3.0\n' : 'help\n', stderr: '', exitCode: 0 }
      return { stdout: '', stderr: '', exitCode: 0 }
    })

    expect(await installVitePlusDefault({
      vitePlusHome: home,
      installerRoot,
      env: { VP_VERSION: 'stale' },
      runner,
      onProgress: message => progress.push(message)
    })).toEqual({
      path: join(home, 'bin', 'vp'),
      version: '0.3.0'
    })
    expect(progress).toEqual([
      '下载 Vite+ installer',
      '运行 Vite+ upstream installer（首次安装可能耗时）',
      '验证 Vite+ CLI'
    ])
    const bashCall = vi.mocked(runner).mock.calls.find(call => call[0] === 'bash')
    expect(bashCall?.[2]).toMatchObject({
      cwd: installerRoot,
      stream: false,
      env: expect.objectContaining({
        HOME: join(installerRoot, 'home'),
        NPM_CONFIG_REGISTRY: 'https://registry.npmmirror.com/',
        npm_config_registry: 'https://registry.npmmirror.com/',
        VP_HOME: home,
        VP_NODE_MANAGER: 'yes',
        VP_VERSION: undefined
      })
    })
    expect(vi.mocked(runner).mock.calls.flatMap(call => call[1])).not.toContain('latest')
  })

  it('bootstraps default Node, pnpm, and nrm without version or --node arguments', () => {
    const workspace = root()
    const home = join(workspace, '.vite-plus')
    const bin = join(home, 'bin')
    const progress: string[] = []
    mkdirSync(bin, { recursive: true })
    ;['vp', 'node', 'pnpm', 'nrm'].forEach(name => writeFileSync(join(bin, name), name))
    const runner: ManagerCommandRunner = vi.fn(cmd => ({
      stdout: basename(cmd) === 'node' ? 'v26.5.0\n' : basename(cmd) === 'pnpm' ? '10.12.4\n' : basename(cmd) === 'nrm' ? '1.3.1\n' : '',
      stderr: '',
      exitCode: 0
    }))

    expect(bootstrapVitePlusDefaults({
      vitePlusPath: join(bin, 'vp'),
      vitePlusHome: home,
      fixtureRoot: join(workspace, 'fixture'),
      env: {},
      runner,
      onProgress: message => progress.push(message)
    })).toEqual({ node: '26.5.0', pnpm: '10.12.4', nrm: '1.3.1' })
    expect(progress).toEqual([
      '设置 Vite+ default Node（vp env setup --env-only）',
      '验证 Vite+ default Node',
      '安装 Vite+ default pnpm 与 nrm（vp install -g pnpm nrm）',
      '验证 Vite+ default pnpm 与 nrm'
    ])
    expect(runner).toHaveBeenCalledWith(join(bin, 'vp'), ['env', 'setup', '--env-only'], expect.anything())
    expect(runner).toHaveBeenCalledWith(join(bin, 'vp'), ['install', '-g', 'pnpm', 'nrm'], expect.anything())
    const args = vi.mocked(runner).mock.calls.flatMap(call => call[1])
    expect(args).not.toContain('--node')
    expect(args).not.toContain('latest')
  })

  it('installs exact global specs in the neutral default context', () => {
    const runner: ManagerCommandRunner = vi.fn(() => ({ stdout: '', stderr: '', exitCode: 0 }))
    installVitePlusGlobals({
      vitePlusPath: '/home/.vite-plus/bin/vp',
      vitePlusHome: '/home/.vite-plus',
      specs: ['typescript@6.0.0', '@scope/cli@2.3.4'],
      cwd: '/tmp/neutral',
      env: {},
      runner
    })
    expect(runner).toHaveBeenNthCalledWith(1, '/home/.vite-plus/bin/vp', ['install', '-g', 'typescript@6.0.0', '@scope/cli@2.3.4'], expect.objectContaining({ cwd: '/tmp/neutral' }))
    expect(runner).toHaveBeenNthCalledWith(2, '/home/.vite-plus/bin/vp', ['list', '-g'], expect.objectContaining({ cwd: '/tmp/neutral' }))
  })

  it('prepares and round-trip verifies only the declared target matrix', () => {
    const workspace = root()
    const home = join(workspace, '.vite-plus')
    mkdirSync(join(home, 'bin'), { recursive: true })
    ;['node', 'pnpm'].forEach(name => writeFileSync(join(home, 'bin', name), name))
    const runner: ManagerCommandRunner = vi.fn((cmd, _args, options) => {
      if ((basename(cmd) === 'node' || basename(cmd) === 'pnpm') && options.cwd) {
        const node = readFileSync(join(options.cwd, '.node-version'), 'utf8').trim()
        const manifest = JSON.parse(readFileSync(join(options.cwd, 'package.json'), 'utf8')) as { packageManager?: string, devEngines?: { packageManager?: { version?: string } } }
        const pnpm = manifest.packageManager?.replace('pnpm@', '') ?? manifest.devEngines?.packageManager?.version
        return { stdout: `${basename(cmd) === 'node' ? `v${node}` : pnpm}\n`, stderr: '', exitCode: 0 }
      }
      return { stdout: '', stderr: '', exitCode: 0 }
    })
    const fixtures = prepareVitePlusToolchains({
      vitePlusHome: home,
      fixtureRoot: join(workspace, 'fixtures'),
      matrix: [
        { node: '16.19.0', pnpm: '7.4.1', legacy: true },
        { node: '24.15.0', pnpm: '10.12.4', legacy: false },
        { node: '26.5.0', pnpm: '10.33.0', legacy: false }
      ],
      vitePlusVersion: '0.3.0',
      platform: { os: 'linux', arch: 'x64' },
      env: {},
      runner
    })
    expect(fixtures.map(item => [item.node, item.pnpm])).toEqual([
      ['16.19.0', '7.4.1'],
      ['24.15.0', '10.12.4'],
      ['26.5.0', '10.33.0']
    ])
    expect(fixtures[2]?.pnpmDeclaration).toBe('devEngines')
    verifyVitePlusToolchains({ vitePlusHome: home, fixtures, platform: { os: 'linux', arch: 'x64' }, env: {}, runner })
  })

  it('verifies every migrated global bin can start', () => {
    const workspace = root()
    const home = join(workspace, '.vite-plus')
    mkdirSync(join(home, 'bin'), { recursive: true })
    writeFileSync(join(home, 'bin', 'tsc'), 'tsc')
    const runner: ManagerCommandRunner = vi.fn((_cmd, args) => ({ stdout: '', stderr: '', exitCode: args[0] === '--version' ? 1 : 0 }))
    expect(() => verifyVitePlusGlobalBins({ vitePlusHome: home, bins: ['tsc'], cwd: workspace, env: {}, runner })).not.toThrow()
    expect(existsSync(join(home, 'bin', 'tsc'))).toBe(true)
    expect(runner).toHaveBeenCalledTimes(2)
  })
})
