import type { ManagerCommandRunner } from '../src/lib/managers/adapter'

import { describe, expect, it, vi } from 'vitest'

import {
  createFnmAdapter,
  createNvmAdapter,
  inspectManagedNode
} from '../src/lib/managers/adapter'

function successfulRunner(stdout = ''): ManagerCommandRunner {
  return vi.fn(() => ({ stdout, stderr: '', exitCode: 0 }))
}

describe('manager adapters', () => {
  it('executes fnm commands in an explicit version context', () => {
    const runner = successfulRunner()
    createFnmAdapter('/opt/fnm', runner).exec('20.11.0', 'node', ['--version'], {
      COREPACK_NPM_REGISTRY: 'https://registry.npmmirror.com',
      NPM_CONFIG_REGISTRY: 'https://registry.npmmirror.com/',
      npm_config_registry: 'https://registry.npmmirror.com/'
    })
    expect(runner).toHaveBeenCalledWith('/opt/fnm', ['exec', '--using', '20.11.0', '--', 'node', '--version'], expect.objectContaining({
      allowFail: true,
      env: expect.objectContaining({
        COREPACK_NPM_REGISTRY: 'https://registry.npmmirror.com',
        NPM_CONFIG_REGISTRY: 'https://registry.npmmirror.com/',
        npm_config_registry: 'https://registry.npmmirror.com/'
      })
    }))
  })

  it('passes nvm commands as positional args instead of shell interpolation', () => {
    const runner = successfulRunner()
    createNvmAdapter('/home/test/.nvm', runner).exec('14.21.3', 'which', ['node'])
    expect(runner).toHaveBeenCalledWith('bash', [
      '-lc',
      'source "$NVM_DIR/nvm.sh" --no-use; nvm exec --silent "$NLAB_NODE_VERSION" "$@"',
      'nlab-nvm-exec',
      'which',
      'node'
    ], expect.objectContaining({ env: expect.objectContaining({ NVM_DIR: '/home/test/.nvm', NLAB_NODE_VERSION: '14.21.3' }) }))
  })

  it('does not inject package registry env into ordinary manager commands', () => {
    const runner = successfulRunner()
    createFnmAdapter('/opt/fnm', runner).exec('24.15.0', 'nrm', ['ls'])
    expect(runner).toHaveBeenCalledWith('/opt/fnm', ['exec', '--using', '24.15.0', '--', 'nrm', 'ls'], expect.objectContaining({ env: undefined }))
  })
})

describe('inspectManagedNode', () => {
  it('uses absolute command evidence for Corepack state and pnpm version', () => {
    const outputs = new Map([
      ['which node', '/fnm/v20/bin/node\n'],
      ['node --version', 'v20.11.0\n'],
      ['which corepack', '/fnm/v20/bin/corepack\n'],
      ['which pnpm', '/fnm/v20/bin/pnpm\n'],
      ['which pnpx', '/fnm/v20/bin/pnpx\n'],
      ['pnpm --version', '9.7.0\n']
    ])
    const adapter = {
      name: 'fnm' as const,
      exec: vi.fn((_version: string, cmd: string, args: string[] = []) => ({
        stdout: outputs.get([cmd, ...args].join(' ')) ?? '',
        stderr: '',
        exitCode: outputs.has([cmd, ...args].join(' ')) ? 0 : 1
      }))
    }
    expect(inspectManagedNode(adapter, { node: '20.11.0', pnpm: '9.7.0', legacy: false })).toMatchObject({
      version: '20.11.0',
      path: '/fnm/v20/bin/node',
      corepack: 'active',
      pnpm: { path: '/fnm/v20/bin/pnpm', version: '9.7.0' }
    })
  })

  it('returns undefined when target Node is absent', () => {
    const adapter = { name: 'fnm' as const, exec: vi.fn(() => ({ stdout: '', stderr: '', exitCode: 1 })) }
    expect(inspectManagedNode(adapter, { node: '20.11.0', pnpm: '9.7.0', legacy: false })).toBeUndefined()
  })
})
