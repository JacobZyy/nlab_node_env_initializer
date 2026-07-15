import type { InventoryRunner } from '../src/lib/migration/inventory'

import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { discoverLegacyNodeInstalls, inspectLegacyGlobals, inventoryActiveNpmGlobals, inventoryBunGlobals, satisfiesNodeEngine } from '../src/lib/migration/inventory'

function home(): string {
  const root = join(tmpdir(), `nlab-inventory-${String(process.pid)}-${String(Date.now())}-${String(Math.random())}`)
  mkdirSync(root)
  return root
}

describe('legacy global inventory', () => {
  it('discovers exact nvm/fnm installs and never traverses proto', () => {
    const root = home()
    mkdirSync(join(root, '.nvm', 'versions', 'node', 'v20.11.0'), { recursive: true })
    mkdirSync(join(root, '.nvm', 'versions', 'node', 'default'), { recursive: true })
    mkdirSync(join(root, '.fnm', 'node-versions', 'v22.21.0', 'installation'), { recursive: true })
    mkdirSync(join(root, '.local', 'share', 'fnm', 'node-versions', 'v24.15.0', 'installation'), { recursive: true })
    mkdirSync(join(root, '.proto', 'tools', 'node', '14.21.3'), { recursive: true })
    mkdirSync(join(root, '.proto', 'tools', 'node', 'globals'), { recursive: true })
    expect(discoverLegacyNodeInstalls(root)).toEqual([
      { manager: 'nvm', version: '20.11.0', root: join(root, '.nvm', 'versions', 'node', 'v20.11.0') },
      { manager: 'fnm', version: '22.21.0', root: join(root, '.fnm', 'node-versions', 'v22.21.0', 'installation') },
      { manager: 'fnm', version: '24.15.0', root: join(root, '.local', 'share', 'fnm', 'node-versions', 'v24.15.0', 'installation') }
    ])
  })

  it('inventories only the active npm global root for aggressive migration', () => {
    const root = home()
    const globalRoot = join(root, 'active', 'node_modules')
    const metadata = join(globalRoot, '@scope', 'cli')
    mkdirSync(metadata, { recursive: true })
    writeFileSync(join(metadata, 'package.json'), JSON.stringify({ name: '@scope/cli', bin: { cli: 'index.js' }, engines: { node: '>=20 <27' } }))
    const runner: InventoryRunner = vi.fn((_cmd, args) => args.join(' ') === 'root -g'
      ? { stdout: `${globalRoot}\n`, stderr: '', exitCode: 0 }
      : { stdout: JSON.stringify({ dependencies: { '@scope/cli': { version: '2.3.4', resolved: 'https://registry/pkg.tgz' } } }), stderr: '', exitCode: 0 })

    expect(inventoryActiveNpmGlobals({ npmPath: '/active/bin/npm', nodeVersion: '26.5.0', runner })).toEqual([
      expect.objectContaining({ name: '@scope/cli', version: '2.3.4', manager: 'npm', bins: ['cli'], engineCompatible: true })
    ])
    expect(runner).toHaveBeenNthCalledWith(1, '/active/bin/npm', ['root', '-g'], expect.anything())
    expect(runner).toHaveBeenNthCalledWith(2, '/active/bin/npm', ['ls', '-g', '--depth=0', '--json', '--long'], expect.anything())
  })

  it('uses each absolute Node with its matching npm CLI and reads bin/native metadata', () => {
    const root = home()
    const install = join(root, '.nvm', 'versions', 'node', 'v20.11.0')
    const packageRoot = join(install, 'lib', 'node_modules', '@scope', 'cli')
    mkdirSync(packageRoot, { recursive: true })
    writeFileSync(join(packageRoot, 'package.json'), JSON.stringify({ name: '@scope/cli', version: '2.0.0', bin: { scoped: 'cli.js' }, gypfile: true, engines: { node: '>=20 <27' } }))
    const runner: InventoryRunner = vi.fn(() => ({
      stdout: JSON.stringify({ dependencies: { '@scope/cli': { version: '2.0.0', resolved: 'https://registry/pkg.tgz' } } }),
      stderr: '',
      exitCode: 0
    }))
    expect(inspectLegacyGlobals({ manager: 'nvm', version: '20.11.0', root: install }, runner, '26.5.0')).toEqual([expect.objectContaining({
      name: '@scope/cli',
      version: '2.0.0',
      source: 'registry',
      bins: ['scoped'],
      native: true,
      manager: 'nvm',
      nodeVersion: '20.11.0'
    })])
    expect(runner).toHaveBeenCalledWith(
      join(install, 'bin', 'node'),
      [join(install, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'), 'ls', '-g', '--depth=0', '--json', '--long'],
      expect.anything()
    )
  })

  it('evaluates common exact, comparator, wildcard, tilde, caret, and OR engine ranges', () => {
    expect(satisfiesNodeEngine('26.5.0', '>=20 <27')).toBe(true)
    expect(satisfiesNodeEngine('26.5.0', '^26.1.0')).toBe(true)
    expect(satisfiesNodeEngine('26.5.0', '~26.5.0')).toBe(true)
    expect(satisfiesNodeEngine('26.5.0', '24.x || 26.x')).toBe(true)
    expect(satisfiesNodeEngine('26.5.0', '<20')).toBe(false)
    expect(satisfiesNodeEngine('26.5.0', 'latest')).toBe(false)
  })

  it('only treats Bun globals as valid when its global bin is active in PATH', () => {
    const root = home()
    const globalRoot = join(root, '.bun', 'install', 'global')
    const metadata = join(globalRoot, 'node_modules', '@scope', 'cli')
    mkdirSync(metadata, { recursive: true })
    writeFileSync(join(metadata, 'package.json'), JSON.stringify({ name: '@scope/cli', bin: { cli: 'index.js' }, engines: { node: '>=26' } }))
    const runner: InventoryRunner = vi.fn((_cmd, args) => args.join(' ') === 'pm bin -g'
      ? { stdout: `${join(root, '.bun', 'bin')}\n`, stderr: '', exitCode: 0 }
      : { stdout: `${globalRoot} node_modules (1)\n└── @scope/cli@2.3.4\n`, stderr: '', exitCode: 0 })
    expect(inventoryBunGlobals({ home: root, bunPath: '/bun', pathValue: '/usr/bin', targetNode: '26.5.0', runner })).toEqual([])
    expect(inventoryBunGlobals({ home: root, bunPath: '/bun', pathValue: `${join(root, '.bun', 'bin')}:/usr/bin`, targetNode: '26.5.0', runner })).toEqual([
      expect.objectContaining({ name: '@scope/cli', version: '2.3.4', manager: 'bun', bins: ['cli'], engineCompatible: true })
    ])
  })
})
