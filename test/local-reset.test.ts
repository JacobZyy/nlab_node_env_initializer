import type { LocalResetRunner } from '../src/lib/local-reset'

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { resetLocalTestEnvironment, snapshotLocalTestEnvironment } from '../src/lib/local-reset'

function success(stdout = ''): ReturnType<LocalResetRunner> {
  return { stdout, stderr: '', exitCode: 0 }
}

describe('local test reset', () => {
  const homes: string[] = []

  afterEach(() => {
    homes.splice(0).forEach(home => rmSync(home, { recursive: true, force: true }))
  })

  it('records all globals before clearing managed state while preserving Bun runtime and general caches', () => {
    const home = mkdtempSync(join(tmpdir(), 'nlab-local-reset-'))
    homes.push(home)
    const nodeRoot = join(home, '.local', 'share', 'fnm', 'node-versions', 'v20.11.0', 'installation')
    mkdirSync(join(nodeRoot, 'bin'), { recursive: true })
    mkdirSync(join(nodeRoot, 'lib', 'node_modules', 'node-cli'), { recursive: true })
    writeFileSync(join(nodeRoot, 'bin', 'npm'), '')
    writeFileSync(join(nodeRoot, 'lib', 'node_modules', 'node-cli', 'package.json'), JSON.stringify({ name: 'node-cli', version: '1.2.3', bin: { 'node-cli': 'cli.js' } }))

    const bunGlobalRoot = join(home, '.bun', 'install', 'global')
    mkdirSync(join(bunGlobalRoot, 'node_modules', 'bun-cli'), { recursive: true })
    writeFileSync(join(bunGlobalRoot, 'package.json'), JSON.stringify({ dependencies: { 'bun-cli': '^2.3.4' } }))
    writeFileSync(join(bunGlobalRoot, 'bun.lock'), 'lock')
    writeFileSync(join(bunGlobalRoot, 'node_modules', 'bun-cli', 'package.json'), JSON.stringify({ name: 'bun-cli', version: '2.3.4', bin: { 'bun-cli': 'cli.js' } }))
    mkdirSync(join(home, 'node_modules', 'home-project'), { recursive: true })
    writeFileSync(join(home, 'package.json'), JSON.stringify({ name: 'home-project', private: true }))
    writeFileSync(join(home, 'node_modules', 'home-project', 'keep'), 'project')
    mkdirSync(join(home, '.bun', 'bin'), { recursive: true })
    writeFileSync(join(home, '.bun', 'bin', 'bun'), 'runtime')
    symlinkSync('bun', join(home, '.bun', 'bin', 'bunx'))
    symlinkSync(join(bunGlobalRoot, 'node_modules', 'bun-cli', 'cli.js'), join(home, '.bun', 'bin', 'bun-cli'))

    mkdirSync(join(home, '.config', 'fish'), { recursive: true })
    writeFileSync(join(home, '.config', 'fish', 'config.fish'), [
      '# >>> nlab-node-env-init bun >>>',
      'fish_add_path --prepend "$HOME/.bun/bin"',
      '# <<< nlab-node-env-init <<<',
      '# >>> nlab-node-env-init proto >>>',
      'set -gx PROTO_HOME "$HOME/.proto"',
      '# <<< nlab-node-env-init <<<',
      '# >>> nlab-node-env-init vite-plus >>>',
      'set -q VP_HOME; or set -gx VP_HOME "$HOME/.vite-plus"',
      '# <<< nlab-node-env-init <<<',
      'fnm env --use-on-cd --shell fish | source',
      '# keep'
    ].join('\n'))
    mkdirSync(join(home, '.proto'), { recursive: true })
    writeFileSync(join(home, '.proto', '.prototools'), '[versions]\nnode = "20.11.0"\n')
    mkdirSync(join(home, '.vite-plus', 'bin'), { recursive: true })
    mkdirSync(join(home, '.vite-plus', 'packages'), { recursive: true })
    writeFileSync(join(home, '.vite-plus', 'bin', 'vp'), 'runtime')
    writeFileSync(join(home, '.vite-plus', 'config.json'), '{"defaultNodeVersion":"24.15.0"}\n')
    writeFileSync(join(home, '.vite-plus', 'packages', 'typescript.json'), JSON.stringify({
      name: 'typescript',
      version: '6.0.0',
      platform: { node: '26.5.0' },
      bins: ['tsc', 'tsserver']
    }))
    mkdirSync(join(home, '.cache', 'nlab-node-env-init'), { recursive: true })
    mkdirSync(join(home, '.npm'), { recursive: true })
    writeFileSync(join(home, '.npm', 'keep'), 'cache')
    mkdirSync(join(home, '.local', 'state', 'nlab-node-env-init'), { recursive: true })
    writeFileSync(join(home, '.local', 'state', 'nlab-node-env-init', 'journal.json'), '{}')

    const runner: LocalResetRunner = vi.fn((cmd, args) => {
      if (cmd === 'brew' && args.join(' ') === 'list --versions fnm')
        return success('fnm 1.39.0\n')
      if (cmd === 'brew' && args.join(' ') === 'list --versions nvm')
        return { stdout: '', stderr: '', exitCode: 1 }
      if (cmd === 'brew' && args.join(' ') === 'uninstall fnm')
        return success()
      if (cmd === join(home, '.bun', 'bin', 'bun'))
        return success('1.2.3\n')
      if (cmd === join(home, '.vite-plus', 'bin', 'vp'))
        return success('vite-plus/0.3.0\n')
      if (cmd === join(nodeRoot, 'bin', 'node')) {
        expect(args[0]).toBe(join(nodeRoot, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'))
        return success(JSON.stringify({ dependencies: { 'node-cli': { version: '1.2.3', resolved: 'https://registry.example/node-cli.tgz' } } }))
      }
      return { stdout: '', stderr: 'unexpected command', exitCode: 1 }
    })

    const snapshot = snapshotLocalTestEnvironment({ home, now: new Date('2026-07-14T10:00:00.000Z'), runner })
    expect(snapshot.snapshot.nodeInstalls).toEqual([
      expect.objectContaining({ manager: 'fnm', version: '20.11.0', packages: [expect.objectContaining({ name: 'node-cli', version: '1.2.3' })] })
    ])
    expect(snapshot.snapshot.bun.packages).toEqual([
      expect.objectContaining({ name: 'bun-cli', requested: '^2.3.4', version: '2.3.4' })
    ])
    expect(snapshot.snapshot.vitePlus.packages).toEqual([
      { name: 'typescript', version: '6.0.0', node: '26.5.0', bins: ['tsc', 'tsserver'] }
    ])
    expect(readFileSync(join(snapshot.directory, 'globals.txt'), 'utf8')).toContain('node-cli@1.2.3')
    expect(readFileSync(join(snapshot.directory, 'restore-globals.sh'), 'utf8')).toContain('\'bun-cli@2.3.4\'')
    expect(readFileSync(join(snapshot.directory, 'restore-globals.sh'), 'utf8')).toContain('NPM_CONFIG_REGISTRY="$PACKAGE_REGISTRY" npm_config_registry="$PACKAGE_REGISTRY" "$VP_BIN" install -g \'typescript@6.0.0\'')
    // eslint-disable-next-line no-template-curly-in-string
    expect(readFileSync(join(snapshot.directory, 'restore-globals.sh'), 'utf8')).toContain('PACKAGE_REGISTRY="${PACKAGE_REGISTRY:-https://registry.npmmirror.com/}"')
    expect(readFileSync(join(snapshot.directory, 'restore-globals.sh'), 'utf8')).not.toContain('--node')
    expect(snapshot.snapshot.copiedFiles.map(item => item.snapshotName)).not.toContain('legacy-prototools')

    const result = resetLocalTestEnvironment(snapshot, runner)
    expect(runner).toHaveBeenCalledWith('brew', ['uninstall', 'fnm'], expect.objectContaining({ stream: true }))
    expect(existsSync(join(home, '.local', 'share', 'fnm'))).toBe(false)
    expect(existsSync(join(home, '.proto'))).toBe(true)
    expect(existsSync(join(home, '.vite-plus'))).toBe(false)
    expect(existsSync(join(home, '.cache', 'nlab-node-env-init'))).toBe(false)
    expect(existsSync(bunGlobalRoot)).toBe(false)
    expect(existsSync(join(home, 'node_modules', 'home-project', 'keep'))).toBe(true)
    expect(existsSync(join(home, 'package.json'))).toBe(true)
    expect(existsSync(join(home, '.bun', 'bin', 'bun'))).toBe(true)
    expect(existsSync(join(home, '.bun', 'bin', 'bunx'))).toBe(true)
    expect(existsSync(join(home, '.bun', 'bin', 'bun-cli'))).toBe(false)
    expect(existsSync(join(home, '.npm', 'keep'))).toBe(true)
    expect(existsSync(join(snapshot.directory, 'previous-nlab-state', 'journal.json'))).toBe(true)
    expect(result.changedShellFiles).toEqual([join(home, '.config', 'fish', 'config.fish')])
    const fishConfig = readFileSync(join(home, '.config', 'fish', 'config.fish'), 'utf8')
    expect(fishConfig).toContain('nlab-node-env-init bun')
    expect(fishConfig).toContain('nlab-node-env-init proto')
    expect(fishConfig).not.toContain('nlab-node-env-init vite-plus')
    expect(fishConfig).not.toContain('fnm env')
    expect(fishConfig).toContain('# keep')
  })
})
