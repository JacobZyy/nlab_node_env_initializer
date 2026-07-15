import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vitest'

import { TOOLCHAIN_MATRIX } from '../src/constants'

const scriptDirectory = fileURLToPath(new URL('../scripts/manual-e2e/', import.meta.url))
const shellScripts = ['lib.sh', 'setup-fish.sh', 'setup-zsh.sh', 'switch-fish.sh', 'switch-zsh.sh', 'verify-vite-plus.sh']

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

  it('creates deterministic legacy proto and Vite+ project fixtures matching the matrix', () => {
    const home = mkdtempSync(join(tmpdir(), 'nlab-manual-fixtures-'))
    const stateRoot = join(home, 'state')
    const fnmRoot = join(home, 'fnm')
    const fnmInstallation = join(fnmRoot, 'node-versions', 'v20.11.0', 'installation')
    homes.push(home)
    mkdirSync(join(fnmInstallation, 'bin'), { recursive: true })
    mkdirSync(join(fnmInstallation, 'lib', 'node_modules', 'npm', 'bin'), { recursive: true })
    writeFileSync(join(fnmInstallation, 'bin', 'node'), '#!/usr/bin/env bash\nprintf \'{}\\n\'\n')
    chmodSync(join(fnmInstallation, 'bin', 'node'), 0o755)
    writeFileSync(join(fnmInstallation, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'), '')
    execFileSync('/bin/bash', [
      '-c',
      'source "$1"; FNM_DIR="$2"; create_legacy_proto_fixture zsh; attach_legacy_proto_runtime_from_fnm; write_viteplus_project_fixtures',
      'manual-e2e',
      join(scriptDirectory, 'lib.sh'),
      fnmRoot
    ], {
      env: { ...process.env, HOME: home, NLAB_E2E_STATE_ROOT: stateRoot }
    })

    expect(readFileSync(join(home, '.proto', 'sentinel'), 'utf8')).toBe('keep\n')
    expect(readFileSync(join(home, '.proto', '.prototools'), 'utf8')).toContain('node = "20.11.0"')
    expect(readFileSync(join(home, '.zshrc'), 'utf8')).toContain('nlab-node-env-init proto')
    expect(existsSync(join(home, '.proto', 'tools', 'node', '20.11.0', 'bin', 'node'))).toBe(true)
    expect(readFileSync(join(home, '.proto', 'tools', 'node', '20.11.0', '.nlab-manual-e2e-fixture'), 'utf8')).toBe('fnm-runtime-link\n')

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
    expect(JSON.parse(readFileSync(join(stateRoot, 'fixtures', 'node24-latest', 'package.json'), 'utf8'))).not.toHaveProperty('packageManager')
    expect(readFileSync(join(stateRoot, 'fixtures', 'nvmrc-migration', '.nvmrc'), 'utf8')).toBe('v14.21.3\n')
    expect(existsSync(join(stateRoot, 'fixtures', 'nvmrc-migration', '.node-version'))).toBe(false)
  })

  it('verifies Vite+ shim paths, matrix, latest, round-trip, nrm, and proto preservation', () => {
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
    writeFileSync(join(home, '.zshrc'), '# migrated\n')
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
      vp: '#!/usr/bin/env bash\nprintf \'vite-plus/0.2.4\\n\'\n'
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
    expect(output).toContain('Vite+ 真机验证通过；latest pnpm=10.99.0')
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

  it('removes managed toolchain lines while preserving unrelated shell config', () => {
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
    expect(content).not.toContain('nlab-node-env-init proto')
    expect(content).not.toContain('BUN_INSTALL')
    expect(content).not.toContain('fnm env')
    expect(content).not.toContain('bash_completion')
  })
})
