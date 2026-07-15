import type { PackageStageRunner } from '../src/lib/network/package-stage'
import type { AssetRequirement } from '../src/types'

import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { stagePackageAsset } from '../src/lib/network/package-stage'

const asset: AssetRequirement = {
  id: 'pnpm-10.12.4',
  required: true,
  consumer: 'npm',
  source: 'package-registry',
  url: 'https://registry.npmmirror.com/pnpm/-/pnpm-10.12.4.tgz',
  packageSpec: 'pnpm@10.12.4'
}

function root(): string {
  const value = join(tmpdir(), `nlab-package-stage-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  mkdirSync(value)
  return value
}

function runner(lock: unknown, exitCode = 0): PackageStageRunner {
  return vi.fn((_cmd, args) => {
    const prefix = args[args.indexOf('--prefix') + 1]
    if (prefix && exitCode === 0)
      writeFileSync(join(prefix, 'package-lock.json'), JSON.stringify(lock))
    return { stdout: '', stderr: exitCode ? 'npm failed' : '', exitCode }
  })
}

describe('package staged install', () => {
  it('accepts a fully materialized dependency graph with integrity', () => {
    const result = stagePackageAsset(asset, root(), {}, runner({
      packages: {
        '': {},
        'node_modules/pnpm': { resolved: asset.url, integrity: 'sha512-root' },
        'node_modules/dependency': { resolved: 'https://registry/dependency.tgz', integrity: 'sha512-dep' }
      }
    }))
    expect(result).toMatchObject({ ok: true, packageCount: 2 })
  })

  it('rejects a transitive package without integrity', () => {
    const result = stagePackageAsset(asset, root(), {}, runner({ packages: { '': {}, 'node_modules/pnpm': { resolved: asset.url } } }))
    expect(result).toMatchObject({ ok: false, error: 'package lacks resolved/integrity: node_modules/pnpm' })
  })

  it('uses isolated npm config/cache and explicit taobao registry', () => {
    const mock = runner({ packages: { '': {} } })
    stagePackageAsset(asset, root(), { HTTPS_PROXY: 'http://127.0.0.1:7890' }, mock)
    expect(mock).toHaveBeenCalledWith('npm', expect.arrayContaining([
      '--ignore-scripts',
      '--registry=https://registry.npmmirror.com/',
      'pnpm@10.12.4'
    ]), expect.objectContaining({ env: expect.objectContaining({ HTTPS_PROXY: 'http://127.0.0.1:7890' }), stream: true }))
  })

  it('reports npm consumer failures', () => {
    expect(stagePackageAsset(asset, root(), {}, runner({}, 1))).toMatchObject({ ok: false, error: 'npm failed' })
    expect(stagePackageAsset(asset, root(), {}, vi.fn(() => ({ stdout: '', stderr: '', exitCode: 1 })))).toMatchObject({ ok: false, error: 'npm staged install failed' })
  })
})
