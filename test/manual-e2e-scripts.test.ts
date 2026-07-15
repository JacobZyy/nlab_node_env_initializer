import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vitest'

import { TOOLCHAIN_MATRIX } from '../src/constants'

const scriptDirectory = fileURLToPath(new URL('../scripts/manual-e2e/', import.meta.url))
const fixtureDirectory = fileURLToPath(new URL('./fixtures/manual-e2e/', import.meta.url))
const shellScripts = ['lib.sh', 'setup-fish.sh', 'setup-zsh.sh', 'switch-fish.sh', 'switch-zsh.sh', 'verify-vite-plus.sh']

type ManualShell = 'fish' | 'zsh'
type ManualScenario = 'bun-fnm-bun-globals' | 'fnm-node-globals' | 'nvm-baseline' | 'empty'

interface ManualSetupFixture {
  env: NodeJS.ProcessEnv
  home: string
  shellPath: string
}

function resolveCommand(command: string): string {
  return execFileSync('/bin/sh', ['-c', 'command -v "$1"', 'resolve-command', command], { encoding: 'utf8' }).trim()
}

function installFixtureExecutable(source: string, destination: string): void {
  copyFileSync(source, destination)
  chmodSync(destination, 0o755)
}

function createManualSetupFixture(shell: ManualShell): ManualSetupFixture {
  const home = mkdtempSync(join(tmpdir(), 'nlab-manual-setup-'))
  const fakeBin = join(home, 'fake-bin')
  const fakeAssets = join(home, 'fake-assets')
  const shellPath = resolveCommand(shell)
  mkdirSync(fakeBin)
  mkdirSync(fakeAssets)

  ;['awk', 'basename', 'bash', 'chmod', 'cp', 'date', 'dirname', 'git', 'grep', 'install', 'ln', 'mkdir', 'mktemp', 'mv', 'rm', 'touch'].forEach((command) => {
    symlinkSync(resolveCommand(command), join(fakeBin, command))
  })
  symlinkSync(shellPath, join(fakeBin, shell))

  ;['curl', 'shasum', 'uname', 'unzip'].forEach((command) => {
    installFixtureExecutable(join(fixtureDirectory, 'commands', command), join(fakeBin, command))
  })
  ;['bun', 'corepack', 'fnm', 'node', 'npm', 'nrm', 'nvm.sh', 'pnpm'].forEach((asset) => {
    installFixtureExecutable(join(fixtureDirectory, 'assets', asset), join(fakeAssets, asset))
  })

  return {
    env: {
      HOME: home,
      LANG: process.env.LANG ?? 'C',
      LC_ALL: 'C',
      NLAB_E2E_FAKE_ASSETS: fakeAssets,
      NLAB_E2E_STATE_ROOT: join(home, 'state'),
      PATH: fakeBin,
      USER: process.env.USER ?? 'test',
      ZDOTDIR: home
    },
    home,
    shellPath
  }
}

function runManualSetup(fixture: ManualSetupFixture, shell: ManualShell, scenario: ManualScenario, extraEnv: NodeJS.ProcessEnv = {}) {
  return spawnSync('/bin/bash', [
    join(scriptDirectory, shell === 'fish' ? 'setup-fish.sh' : 'setup-zsh.sh'),
    scenario,
    '--no-shell'
  ], {
    encoding: 'utf8',
    env: { ...fixture.env, ...extraEnv }
  })
}

function runFreshShellCommand(fixture: ManualSetupFixture, shell: ManualShell, probe: string) {
  const source = shell === 'fish'
    ? 'source "$HOME/.config/fish/config.fish"'
    : 'source "$HOME/.zshrc"'
  const command = `${source}; ${probe}`
  const args = shell === 'fish'
    ? ['--no-config', '-c', command]
    : ['-f', '-c', command]

  return spawnSync(fixture.shellPath, args, {
    encoding: 'utf8',
    env: { ...fixture.env, SHELL: fixture.shellPath }
  })
}

function runFreshShell(fixture: ManualSetupFixture, shell: ManualShell) {
  const probe = shell === 'fish'
    ? 'type -p fnm; type -p node; node --version'
    : 'command -v fnm; command -v node; node --version'
  return runFreshShellCommand(fixture, shell, probe)
}

describe('manual E2E preset scripts', () => {
  const homes: string[] = []

  afterEach(() => {
    homes.splice(0).forEach(home => rmSync(home, { recursive: true, force: true }))
  })

  it('passes Bash syntax validation and lists every preset', () => {
    shellScripts.forEach((script) => {
      execFileSync('/bin/bash', ['-n', join(scriptDirectory, script)])
    })

    const output = execFileSync('/bin/bash', [join(scriptDirectory, 'setup-zsh.sh'), '--list'], { encoding: 'utf8' })
    expect(output).toContain('bun-fnm-bun-globals')
    expect(output).toContain('fnm-node-globals')
    expect(output).toContain('nvm-baseline')
    expect(output).toContain('empty')
  })

  it('rejects official nvm on Fish before touching HOME', () => {
    const home = mkdtempSync(join(tmpdir(), 'nlab-manual-fish-'))
    homes.push(home)
    const result = spawnSync('/bin/bash', [join(scriptDirectory, 'setup-fish.sh'), 'nvm-baseline', '--no-shell'], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home }
    })

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('官方 nvm 是 Bash/Zsh 函数')
    expect(existsSync(join(home, '.local'))).toBe(false)
  })

  it.each([
    ['fish', 'setup-fish.sh'],
    ['zsh', 'setup-zsh.sh']
  ])('%s --check validates aggressive prerequisites without touching HOME', (_shell, script) => {
    const home = mkdtempSync(join(tmpdir(), 'nlab-manual-check-'))
    homes.push(home)
    const result = spawnSync('/bin/bash', [join(scriptDirectory, script), 'fnm-node-globals', '--check'], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home }
    })

    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('未修改 HOME')
    expect(readdirSync(home)).toEqual([])
  })

  it.each(['fish', 'zsh'] as const)('%s completes bun-fnm-bun-globals without an initial Node and works in a fresh shell', (shell) => {
    const fixture = createManualSetupFixture(shell)
    homes.push(fixture.home)

    const initialNode = spawnSync('/bin/bash', ['-c', 'command -v node'], {
      encoding: 'utf8',
      env: fixture.env
    })
    expect(initialNode.status).not.toBe(0)

    const setup = runManualSetup(fixture, shell, 'bun-fnm-bun-globals')
    expect(setup.status, setup.stderr).toBe(0)
    expect(setup.stdout).toContain('场景完成：bun-fnm-bun-globals')

    const nrmPath = join(fixture.home, '.bun', 'bin', 'nrm')
    expect(readFileSync(nrmPath, 'utf8')).toMatch(/^#!\/usr\/bin\/env node/)
    expect(readFileSync(join(fixture.home, 'fnm-calls.log'), 'utf8'))
      .toContain(`exec --using 24.15.0 ${nrmPath} ls`)

    const freshShell = runFreshShell(fixture, shell)
    expect(freshShell.status, freshShell.stderr).toBe(0)
    expect(freshShell.stdout).toContain(join(fixture.home, '.fnm', 'bin', 'fnm'))
    expect(freshShell.stdout).toContain(join(fixture.home, '.local', 'share', 'fnm', 'node-versions', 'v24.15.0', 'installation', 'bin', 'node'))
    expect(freshShell.stdout).toContain('v24.15.0')
  })

  it.each(['fish', 'zsh'] as const)('%s uses the default fnm Node bundled Corepack without installing Corepack globally', (shell) => {
    const fixture = createManualSetupFixture(shell)
    homes.push(fixture.home)

    const setup = runManualSetup(fixture, shell, 'fnm-node-globals')
    expect(setup.status, setup.stderr).toBe(0)
    expect(setup.stdout).toContain('场景完成：fnm-node-globals')

    const fnmCalls = readFileSync(join(fixture.home, 'fnm-calls.log'), 'utf8')
    expect(fnmCalls).toContain('exec --using 24.15.0 corepack enable pnpm')
    expect(fnmCalls).not.toContain('corepack install')
    expect(fnmCalls).not.toContain('corepack prepare')
    expect(readFileSync(join(fixture.home, 'npm-calls.log'), 'utf8')).not.toContain('corepack')

    const corepackPath = join(fixture.home, '.local', 'share', 'fnm', 'node-versions', 'v24.15.0', 'installation', 'bin', 'corepack')
    const corepackCalls = readFileSync(join(fixture.home, 'corepack-calls.log'), 'utf8')
    expect(corepackCalls).toContain(`${corepackPath} enable pnpm`)
    expect(corepackCalls).not.toContain(' install')
    expect(corepackCalls).not.toContain(' prepare')

    const probe = shell === 'fish'
      ? 'type -p fnm; type -p node; type -p corepack; type -p pnpm; type -p pnpx; node --version; corepack --version; pnpm --version'
      : 'command -v fnm; command -v node; command -v corepack; command -v pnpm; command -v pnpx; node --version; corepack --version; pnpm --version'
    const freshShell = runFreshShellCommand(fixture, shell, probe)
    expect(freshShell.status, freshShell.stderr).toBe(0)
    expect(freshShell.stdout).toContain(corepackPath)
    expect(freshShell.stdout).toContain(join(fixture.home, '.local', 'share', 'fnm', 'node-versions', 'v24.15.0', 'installation', 'bin', 'pnpx'))
    expect(freshShell.stdout).toContain('0.34.6')
    expect(freshShell.stdout).toContain('10.12.4')
  })

  it('loads the nvm default Node in fresh Zsh', () => {
    const fixture = createManualSetupFixture('zsh')
    homes.push(fixture.home)

    const setup = runManualSetup(fixture, 'zsh', 'nvm-baseline')
    expect(setup.status, setup.stderr).toBe(0)
    expect(setup.stdout).toContain('场景完成：nvm-baseline')

    const freshZsh = runFreshShellCommand(fixture, 'zsh', 'command -v nvm; command -v node; node --version; command -v nrm; nrm ls')
    expect(freshZsh.status, freshZsh.stderr).toBe(0)
    expect(freshZsh.stdout).toContain(join(fixture.home, '.nvm', 'versions', 'node', 'v24.15.0', 'bin', 'node'))
    expect(freshZsh.stdout).toContain('v24.15.0')
    expect(freshZsh.stdout).toContain('npm ---------- https://registry.npmjs.org/')
  })

  it.each(['fish', 'zsh'] as const)('%s empty preset exposes Bun but no Node manager', (shell) => {
    const fixture = createManualSetupFixture(shell)
    homes.push(fixture.home)

    const setup = runManualSetup(fixture, shell, 'empty')
    expect(setup.status, setup.stderr).toBe(0)
    expect(setup.stdout).toContain('场景完成：empty')

    const bunProbe = shell === 'fish'
      ? 'type -p bun; bun --version'
      : 'command -v bun; bun --version'
    const freshShell = runFreshShellCommand(fixture, shell, bunProbe)
    expect(freshShell.status, freshShell.stderr).toBe(0)
    expect(freshShell.stdout).toContain(join(fixture.home, '.bun', 'bin', 'bun'))
    expect(freshShell.stdout).toContain('1.3.14')

    const nodeProbe = runFreshShellCommand(fixture, shell, shell === 'fish' ? 'type -p node' : 'command -v node')
    const fnmProbe = runFreshShellCommand(fixture, shell, shell === 'fish' ? 'type -p fnm' : 'command -v fnm')
    expect(nodeProbe.status).not.toBe(0)
    expect(fnmProbe.status).not.toBe(0)
  })

  it.each(['fish', 'zsh'] as const)('keeps fnm and Node available in fresh %s when Bun global setup fails', (shell) => {
    const fixture = createManualSetupFixture(shell)
    homes.push(fixture.home)

    const setup = runManualSetup(fixture, shell, 'bun-fnm-bun-globals', { NLAB_E2E_FAKE_BUN_ADD_FAIL: '1' })
    expect(setup.status).not.toBe(0)
    expect(setup.stderr).toContain('fake Bun global install failed')

    const configPath = shell === 'fish'
      ? join(fixture.home, '.config', 'fish', 'config.fish')
      : join(fixture.home, '.zshrc')
    const config = readFileSync(configPath, 'utf8')
    expect(config).toContain('nlab-node-env-init bun')
    expect(config).toContain('nlab-node-env-init fnm')

    const freshShell = runFreshShell(fixture, shell)
    expect(freshShell.status, freshShell.stderr).toBe(0)
    expect(freshShell.stdout).toContain(join(fixture.home, '.fnm', 'bin', 'fnm'))
    expect(freshShell.stdout).toContain('v24.15.0')
  })

  it('expands NLAB_E2E_PROXY for every download consumer', () => {
    const output = execFileSync('/bin/bash', [
      '-c',
      'source "$1"; configure_network_env; printf "%s\n" "$HTTP_PROXY" "$HTTPS_PROXY" "$ALL_PROXY" "$http_proxy" "$https_proxy" "$all_proxy"',
      'manual-e2e',
      join(scriptDirectory, 'lib.sh')
    ], {
      encoding: 'utf8',
      env: { ...process.env, NLAB_E2E_PROXY: 'http://127.0.0.1:7890' }
    })

    expect(output.trim().split('\n')).toEqual(Array.from({ length: 6 }).fill('http://127.0.0.1:7890'))
  })

  it('creates passive legacy proto and Vite+ project fixtures matching the matrix', () => {
    const home = mkdtempSync(join(tmpdir(), 'nlab-manual-fixtures-'))
    const stateRoot = join(home, 'state')
    homes.push(home)
    execFileSync('/bin/bash', [
      '-c',
      'source "$1"; create_legacy_proto_fixture zsh; write_viteplus_project_fixtures',
      'manual-e2e',
      join(scriptDirectory, 'lib.sh')
    ], {
      env: { ...process.env, HOME: home, NLAB_E2E_STATE_ROOT: stateRoot }
    })

    expect(existsSync(join(home, '.proto'))).toBe(true)
    expect(readdirSync(join(home, '.proto'))).toEqual([])
    expect(readFileSync(join(home, '.zshrc'), 'utf8')).toContain('nlab-node-env-init proto')

    TOOLCHAIN_MATRIX.forEach(({ node, pnpm }, index) => {
      const fixture = join(stateRoot, 'fixtures', `node${node.split('.')[0]}`)
      const manifest = JSON.parse(readFileSync(join(fixture, 'package.json'), 'utf8')) as {
        devEngines?: { packageManager?: { version?: string } }
        packageManager?: string
      }
      expect(readFileSync(join(fixture, '.node-version'), 'utf8')).toBe(`${node}\n`)
      const declared = index === 2 ? manifest.devEngines?.packageManager?.version : manifest.packageManager?.replace(/^pnpm@/, '')
      expect(declared).toBe(pnpm)
    })
    expect(JSON.parse(readFileSync(join(stateRoot, 'fixtures', 'node24-default', 'package.json'), 'utf8'))).not.toHaveProperty('packageManager')
    expect(readFileSync(join(stateRoot, 'fixtures', 'nvmrc-migration', '.nvmrc'), 'utf8')).toBe('v14.21.3\n')
    expect(existsSync(join(stateRoot, 'fixtures', 'nvmrc-migration', '.node-version'))).toBe(false)
  })

  it('verifies Vite+ shim paths, matrix, defaults, round-trip, nrm, and proto preservation', () => {
    const home = mkdtempSync(join(tmpdir(), 'nlab-manual-verify-'))
    const stateRoot = join(home, 'state')
    const vitePlusHome = join(home, '.vite-plus')
    const platformBin = join(home, 'platform-bin')
    homes.push(home)
    execFileSync('/bin/bash', [
      '-c',
      'source "$1"; create_legacy_proto_fixture zsh; write_viteplus_project_fixtures',
      'manual-e2e',
      join(scriptDirectory, 'lib.sh')
    ], {
      env: { ...process.env, HOME: home, NLAB_E2E_STATE_ROOT: stateRoot }
    })
    writeFileSync(join(stateRoot, 'fixtures', 'nvmrc-migration', '.node-version'), '14.21.3\n')
    mkdirSync(join(vitePlusHome, 'bin'), { recursive: true })
    mkdirSync(platformBin)

    const nodeScript = `#!/usr/bin/env bash
case "$PWD" in
  */node14|*/nvmrc-migration) version=14.21.3; architecture=x64 ;;
  */node16) version=16.19.0; architecture=arm64 ;;
  */node20) version=20.11.0; architecture=arm64 ;;
  */node22) version=22.21.0; architecture=arm64 ;;
  *) version=24.15.0; architecture=arm64 ;;
esac
if [ "\${1:-}" = -p ]; then printf '%s\\n' "$architecture"; else printf 'v%s\\n' "$version"; fi
`
    const pnpmScript = `#!/usr/bin/env bash
case "$PWD" in
  */node14|*/node16|*/nvmrc-migration) version=7.4.1 ;;
  */node20) version=9.7.0 ;;
  */node22|*/node24) version=10.12.4 ;;
  *) version=10.99.0 ;;
esac
printf '%s\\n' "$version"
`
    const executables: Record<string, string> = {
      node: nodeScript,
      pnpm: pnpmScript,
      nrm: '#!/usr/bin/env bash\nprintf \'1.3.1\\n\'\n',
      vp: '#!/usr/bin/env bash\nprintf \'vite-plus/0.3.0\\n\'\n'
    }
    Object.entries(executables).forEach(([name, content]) => {
      const path = join(vitePlusHome, 'bin', name)
      writeFileSync(path, content)
      chmodSync(path, 0o755)
    })
    const uname = join(platformBin, 'uname')
    writeFileSync(uname, '#!/usr/bin/env bash\n[ "$1" = -s ] && printf \'Linux\\n\' || printf \'x86_64\\n\'\n')
    chmodSync(uname, 0o755)

    const output = execFileSync('/bin/bash', [join(scriptDirectory, 'verify-vite-plus.sh')], {
      encoding: 'utf8',
      env: {
        ...process.env,
        HOME: home,
        NLAB_E2E_STATE_ROOT: stateRoot,
        PATH: `${vitePlusHome}/bin:${platformBin}:/usr/bin:/bin`,
        VP_HOME: vitePlusHome
      }
    })
    expect(output).toContain('Vite+ 真机验证通过；default pnpm=10.99.0')
  })

  it.each(['fish', 'zsh'])('switches to the existing %s login shell', (shell) => {
    const home = mkdtempSync(join(tmpdir(), `nlab-manual-${shell}-`))
    const bin = join(home, 'bin')
    const shellPath = join(bin, shell)
    homes.push(home)
    mkdirSync(bin)
    writeFileSync(shellPath, '#!/usr/bin/env bash\nprintf \'%s|%s|%s\\n\' "$0" "$1" "$SHELL"\n')
    chmodSync(shellPath, 0o755)

    const output = execFileSync('/bin/bash', [join(scriptDirectory, `switch-${shell}.sh`)], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home, PATH: `${bin}:/usr/bin:/bin` }
    })

    expect(output).toContain(`${shellPath}|-l|${shellPath}`)
  })

  it('removes managed toolchain lines while preserving proto and unrelated shell config', () => {
    const home = mkdtempSync(join(tmpdir(), 'nlab-manual-config-'))
    homes.push(home)
    const rcfile = join(home, '.zshrc')
    writeFileSync(rcfile, [
      '# keep-before',
      '# >>> nlab-node-env-init proto >>>',
      'export PROTO_HOME="$HOME/.proto"',
      '# <<< nlab-node-env-init <<<',
      'export BUN_INSTALL="$HOME/.bun"',
      'export PATH="$BUN_INSTALL/bin:$PATH"',
      'eval "$(fnm env --use-on-cd --shell zsh)"',
      '[ -s "$NVM_DIR/bash_completion" ] && source "$NVM_DIR/bash_completion"',
      '# keep-after'
    ].join('\n'))

    execFileSync('/bin/bash', [
      '-c',
      'HOME="$1"; export HOME; source "$2"; remove_managed_blocks "$3"',
      'manual-e2e',
      home,
      join(scriptDirectory, 'lib.sh'),
      rcfile
    ])

    const content = readFileSync(rcfile, 'utf8')
    expect(content).toContain('# keep-before')
    expect(content).toContain('# keep-after')
    expect(content).toContain('nlab-node-env-init proto')
    expect(content).not.toContain('BUN_INSTALL')
    expect(content).not.toContain('fnm env')
    expect(content).not.toContain('bash_completion')
  })
})
