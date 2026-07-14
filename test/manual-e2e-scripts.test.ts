import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vitest'

const scriptDirectory = fileURLToPath(new URL('../scripts/manual-e2e/', import.meta.url))
const shellScripts = ['lib.sh', 'setup-fish.sh', 'setup-zsh.sh', 'switch-fish.sh', 'switch-zsh.sh']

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
