import type { ManagerCommandRunner } from '../src/lib/managers/adapter'
import type { AssetCacheEntry } from '../src/types'

import { existsSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import {
  installVitePlus,
  installVitePlusGlobals,
  prepareVitePlusToolchains,
  verifyVitePlusToolchains,
  vitePlusCliAssetId,
  vitePlusPlatformSuffix,
  vitePlusWrapperManifest
} from '../src/lib/managers/vite-plus'

function root(): string {
  const path = join(tmpdir(), `nlab-vite-plus-manager-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  mkdirSync(path)
  return path
}

function asset(path: string): AssetCacheEntry {
  writeFileSync(path, 'fixture tgz')
  return { assetId: 'vite-plus-cli-linux-x64-gnu-0.2.4', url: 'https://example.invalid/vp.tgz', path, size: 11 }
}

function installerRunner(home: string): ManagerCommandRunner {
  return vi.fn((cmd, args, options) => {
    if (cmd === 'tar') {
      const destination = args[args.indexOf('-C') + 1]!
      mkdirSync(destination, { recursive: true })
      writeFileSync(join(destination, 'vp'), 'fixture-vp')
    }
    if (basename(cmd) === 'vp' && args.join(' ') === 'install' && options.cwd) {
      mkdirSync(join(options.cwd, 'node_modules', 'vite-plus'), { recursive: true })
      writeFileSync(join(options.cwd, 'node_modules', 'vite-plus', 'package.json'), '{"name":"vite-plus"}\n')
    }
    if (basename(cmd) === 'vp' && args.join(' ') === 'env setup --refresh') {
      mkdirSync(join(home, 'bin'), { recursive: true })
      ;['node', 'npm', 'npx', 'corepack'].forEach(name => writeFileSync(join(home, 'bin', name), name))
    }
    return { stdout: basename(cmd) === 'vp' && args[0] === '--version' ? 'vite-plus/0.2.4\n' : '', stderr: '', exitCode: 0 }
  })
}

describe('vite+ manager', () => {
  it('maps supported platforms to published package names', () => {
    expect(vitePlusPlatformSuffix({ os: 'darwin', arch: 'arm64' })).toBe('darwin-arm64')
    expect(vitePlusPlatformSuffix({ os: 'linux', arch: 'x64' })).toBe('linux-x64-gnu')
    expect(vitePlusCliAssetId({ os: 'linux', arch: 'x64' })).toBe('vite-plus-cli-linux-x64-gnu-0.2.4')
    expect(() => vitePlusPlatformSuffix({ os: 'win32', arch: 'x64' })).toThrow('unsupported')
  })

  it('uses the official pinned wrapper contract', () => {
    expect(JSON.parse(vitePlusWrapperManifest())).toEqual({
      name: 'vp-global',
      version: '0.2.4',
      private: true,
      packageManager: 'pnpm@10.33.0',
      dependencies: { 'vite-plus': '0.2.4' }
    })
  })

  it('pins every migrated global package to the resolved Current Node', () => {
    const runner: ManagerCommandRunner = vi.fn(() => ({ stdout: '', stderr: '', exitCode: 0 }))
    installVitePlusGlobals({
      vitePlusPath: '/home/.vite-plus/bin/vp',
      vitePlusHome: '/home/.vite-plus',
      specs: ['nrm@1.3.1', 'typescript@6.0.0'],
      currentNode: '26.5.0',
      env: {},
      runner
    })
    expect(runner).toHaveBeenCalledWith(
      '/home/.vite-plus/bin/vp',
      ['install', '-g', 'nrm@1.3.1', 'typescript@6.0.0', '--node', '26.5.0'],
      expect.objectContaining({ env: expect.objectContaining({ VP_HOME: '/home/.vite-plus' }) })
    )
  })

  it('installs the standalone binary, wrapper, relative links, env, and shims', () => {
    const workspace = root()
    const home = join(workspace, '.vite-plus')
    const runner = installerRunner(home)
    const path = installVitePlus({ asset: asset(join(workspace, 'vp.tgz')), vitePlusHome: home, env: {}, runner })

    expect(path).toBe(join(home, 'bin', 'vp'))
    expect(readFileSync(join(home, '0.2.4', 'bin', 'vp'), 'utf8')).toBe('fixture-vp')
    expect(JSON.parse(readFileSync(join(home, '0.2.4', 'package.json'), 'utf8'))).toMatchObject({ packageManager: 'pnpm@10.33.0' })
    expect(readlinkSync(join(home, 'current'))).toBe('0.2.4')
    expect(readlinkSync(join(home, 'bin', 'vp'))).toBe('../current/bin/vp')
    expect(runner).toHaveBeenCalledWith(expect.stringContaining('/0.2.4/bin/vp'), ['install'], expect.objectContaining({ cwd: join(home, '0.2.4') }))
    expect(runner).toHaveBeenCalledWith(expect.stringContaining('/0.2.4/bin/vp'), ['env', 'setup', '--refresh'], expect.anything())
  })

  it('prepares declared pnpm fixtures and an undeclared latest fixture independently', () => {
    const workspace = root()
    const home = join(workspace, '.vite-plus')
    mkdirSync(join(home, 'bin'), { recursive: true })
    writeFileSync(join(home, 'bin', 'vp'), 'vp')
    ;['node', 'pnpm'].forEach(name => writeFileSync(join(home, 'bin', name), name))
    const runner: ManagerCommandRunner = vi.fn((cmd, args, options) => {
      if ((basename(cmd) === 'node' || basename(cmd) === 'pnpm') && options.cwd) {
        const node = readFileSync(join(options.cwd, '.node-version'), 'utf8').trim()
        const manifest = JSON.parse(readFileSync(join(options.cwd, 'package.json'), 'utf8')) as { packageManager?: string, devEngines?: { packageManager?: { version?: string } } }
        const pnpm = manifest.packageManager?.replace('pnpm@', '') ?? manifest.devEngines?.packageManager?.version
        const version = basename(cmd) === 'node' ? `v${node}` : pnpm ?? '10.99.0'
        return { stdout: `${version}\n`, stderr: '', exitCode: 0 }
      }
      return { stdout: '', stderr: '', exitCode: 0 }
    })
    const prepared = prepareVitePlusToolchains({
      vitePlusPath: join(home, 'bin', 'vp'),
      vitePlusHome: home,
      fixtureRoot: join(workspace, 'fixtures'),
      matrix: [
        { node: '14.21.3', pnpm: '7.4.1', legacy: true },
        { node: '24.15.0', pnpm: '10.12.4', legacy: false },
        { node: '26.5.0', pnpm: '10.33.0', legacy: false }
      ],
      currentNode: '26.5.0',
      defaultNode: '26.5.0',
      preserveDefault: false,
      platform: { os: 'linux', arch: 'x64' },
      env: {},
      runner
    })

    expect(prepared.latestPnpm).toBe('10.99.0')
    expect(prepared.fixtures.map(item => item.pnpm)).toEqual(['7.4.1', '10.12.4', '10.33.0'])
    expect(prepared.fixtures[2]?.pnpmDeclaration).toBe('devEngines')
    expect(readFileSync(join(prepared.fixtures[2]!.path, 'package.json'), 'utf8')).toContain('devEngines')
    expect(prepared.latestFixture.pnpm).toBeUndefined()
    expect(runner).toHaveBeenCalledWith(join(home, 'bin', 'vp'), ['install', '-g', 'pnpm@latest', '--node', '26.5.0'], expect.anything())
    expect(existsSync(join(prepared.latestFixture.path, '.node-version'))).toBe(true)
  })

  it('bootstraps Node 14 through the x64 CLI on Apple Silicon and verifies mixed runtime architectures', () => {
    const workspace = root()
    const home = join(workspace, '.vite-plus')
    mkdirSync(join(home, 'bin'), { recursive: true })
    ;['vp', 'node', 'pnpm'].forEach(name => writeFileSync(join(home, 'bin', name), name))
    const x64Asset = asset(join(workspace, 'vp-x64.tgz'))
    const runner: ManagerCommandRunner = vi.fn((cmd, args, options) => {
      if (cmd === 'tar') {
        const destination = args[args.indexOf('-C') + 1]!
        mkdirSync(destination, { recursive: true })
        writeFileSync(join(destination, 'vp'), 'x64-vp')
      }
      if (cmd === 'arch')
        return { stdout: 'v14.21.3\n', stderr: '', exitCode: 0 }
      if (cmd.includes('/js_runtime/node/'))
        return { stdout: cmd.includes('/14.21.3/') ? 'x64\n' : 'arm64\n', stderr: '', exitCode: 0 }
      if ((basename(cmd) === 'node' || basename(cmd) === 'pnpm') && options.cwd) {
        const node = readFileSync(join(options.cwd, '.node-version'), 'utf8').trim()
        const manifest = JSON.parse(readFileSync(join(options.cwd, 'package.json'), 'utf8')) as { packageManager?: string }
        return { stdout: basename(cmd) === 'node' ? `v${node}\n` : `${manifest.packageManager?.replace('pnpm@', '') ?? '10.99.0'}\n`, stderr: '', exitCode: 0 }
      }
      return { stdout: '', stderr: '', exitCode: 0 }
    })
    const prepared = prepareVitePlusToolchains({
      vitePlusPath: join(home, 'bin', 'vp'),
      vitePlusHome: home,
      fixtureRoot: join(workspace, 'fixtures'),
      matrix: [
        { node: '14.21.3', pnpm: '7.4.1', legacy: true },
        { node: '16.19.0', pnpm: '7.4.1', legacy: true }
      ],
      currentNode: '24.15.0',
      defaultNode: '24.15.0',
      preserveDefault: false,
      platform: { os: 'darwin', arch: 'arm64' },
      x64Asset,
      env: {},
      runner
    })
    verifyVitePlusToolchains({
      vitePlusHome: home,
      fixtures: prepared.fixtures,
      latestFixture: prepared.latestFixture,
      latestPnpm: prepared.latestPnpm,
      platform: { os: 'darwin', arch: 'arm64' },
      env: {},
      runner
    })

    expect(runner).toHaveBeenCalledWith('arch', ['-x86_64', expect.stringMatching(/x64-bootstrap\/node$/), '--version'], expect.objectContaining({ cwd: prepared.fixtures[0]?.path }))
    expect(runner).toHaveBeenCalledWith(expect.stringContaining('/js_runtime/node/14.21.3/bin/node'), ['-p', 'process.arch'], expect.anything())
    expect(runner).toHaveBeenCalledWith(expect.stringContaining('/js_runtime/node/16.19.0/bin/node'), ['-p', 'process.arch'], expect.anything())
  })
})
