import type { EnvironmentSnapshot } from '../src/types'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

import { join } from 'node:path'

import { describe, expect, it } from 'vitest'
import {
  buildPathEntries,
  createEnvironmentSnapshot,
  decodeProjectDeclarations,
  parseFnmDefault,
  parseProtoDefault,
  parseVitePlusDefault,
  readProjectDeclarations,
  snapshotHash,
  withBaselineNodeInventory
} from '../src/lib/snapshot'

describe('project declarations', () => {
  it('decodes supported package.json declarations once at the boundary', () => {
    expect(decodeProjectDeclarations({
      packageManager: 'pnpm@10.12.4',
      engines: { node: '24.15.0' },
      devEngines: {
        runtime: { name: 'node', version: '24.15.0' },
        packageManager: { name: 'pnpm', version: '10.12.4' }
      }
    })).toEqual({
      packageManager: 'pnpm@10.12.4',
      enginesNode: '24.15.0',
      devEnginesRuntime: '24.15.0',
      devEnginesPackageManager: '10.12.4'
    })
  })

  it('reads .nvmrc, .node-version, and package.json from an isolated directory', () => {
    const root = join(tmpdir(), `nlab-snapshot-${String(process.pid)}-${String(Date.now())}`)
    mkdirSync(root)
    writeFileSync(join(root, '.nvmrc'), '20.11.0\n')
    writeFileSync(join(root, '.node-version'), '22.21.0\n')
    writeFileSync(join(root, 'package.json'), JSON.stringify({ packageManager: 'pnpm@9.7.0' }))
    expect(readProjectDeclarations(root)).toMatchObject({ nvmrc: '20.11.0', nodeVersion: '22.21.0', packageManager: 'pnpm@9.7.0' })
  })

  it('treats malformed package.json as absent', () => {
    const root = join(tmpdir(), `nlab-snapshot-bad-${String(process.pid)}-${String(Date.now())}`)
    mkdirSync(root)
    writeFileSync(join(root, 'package.json'), '{bad')
    expect(readProjectDeclarations(root)).toEqual({})
  })
})

describe('snapshot utilities', () => {
  it('captures manager homes, registry, mirror, CA, and npm prefix without mutation', () => {
    const root = join(tmpdir(), `nlab-snapshot-env-${String(process.pid)}-${String(Date.now())}`)
    mkdirSync(root)
    const snapshot = createEnvironmentSnapshot({ state: 'ready', proxyUsed: false }, {
      cwd: root,
      home: root,
      env: {
        PATH: process.env.PATH,
        NVM_DIR: join(root, '.nvm'),
        FNM_DIR: join(root, '.fnm'),
        VP_HOME: join(root, '.vite-plus'),
        PROTO_HOME: join(root, '.proto'),
        PNPM_HOME: join(root, '.pnpm'),
        NVM_NODEJS_ORG_MIRROR: 'https://mirror.example/',
        npm_config_registry: 'https://registry.example/',
        NODE_EXTRA_CA_CERTS: join(root, 'corp.pem')
      }
    })
    expect(snapshot.environment).toMatchObject({
      nvmDir: join(root, '.nvm'),
      fnmDir: join(root, '.fnm'),
      vitePlusHome: join(root, '.vite-plus'),
      protoHome: join(root, '.proto'),
      pnpmHome: join(root, '.pnpm'),
      nodeMirror: 'https://mirror.example/',
      packageRegistry: 'https://registry.example/',
      caFile: join(root, 'corp.pem')
    })
  })

  it('parses existing fnm, Vite+, and legacy proto defaults without selecting latest', () => {
    expect(parseFnmDefault('* v20.11.0\n* v24.15.0 default\n')).toBe('24.15.0')
    expect(parseVitePlusDefault('{"defaultNodeVersion":"24.15.0"}')).toBe('24.15.0')
    expect(parseVitePlusDefault('{bad')).toBeUndefined()
    expect(parseProtoDefault('[settings]\nauto-install = true\n\n[versions]\nnode = "26.5.0"\n')).toBe('26.5.0')
  })
  it('preserves PATH order and reports writability', () => {
    expect(buildPathEntries('/tmp:/definitely/missing').map(entry => entry.path)).toEqual(['/tmp', '/definitely/missing'])
  })

  it('hashes equivalent snapshots deterministically', () => {
    const snapshot = {
      platform: { os: 'darwin', arch: 'arm64' },
      shells: [],
      pathEntries: [],
      managers: [],
      baselineNodes: [],
      tools: [],
      projectDeclarations: {},
      network: { state: 'ready', proxyUsed: false }
    } satisfies EnvironmentSnapshot
    expect(snapshotHash(snapshot)).toBe(snapshotHash({ ...snapshot }))
    expect(snapshotHash({ ...snapshot, network: { state: 'blocked', proxyUsed: false } })).not.toBe(snapshotHash(snapshot))
  })

  it('adds baseline inventory from explicit manager adapters', () => {
    const adapter = {
      name: 'fnm' as const,
      exec: (_version: string, cmd: string, args: string[] = []) => {
        const command = [cmd, ...args].join(' ')
        if (command === 'which node')
          return { stdout: '/fnm/bin/node\n', stderr: '', exitCode: 0 }
        if (command === 'node --version')
          return { stdout: `v${_version}\n`, stderr: '', exitCode: 0 }
        return { stdout: '', stderr: '', exitCode: 1 }
      }
    }
    const base = {
      platform: { os: 'darwin', arch: 'arm64' },
      shells: [],
      pathEntries: [],
      managers: [],
      baselineNodes: [],
      tools: [],
      projectDeclarations: {},
      network: { state: 'ready', proxyUsed: false }
    } satisfies EnvironmentSnapshot
    expect(withBaselineNodeInventory(base, [adapter]).baselineNodes).toHaveLength(5)
  })
})
