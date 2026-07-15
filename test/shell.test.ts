import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MARKER_CLOSE, MARKER_OPEN_PREFIX } from '../src/constants'
import {
  appendMarkerBlock,
  atomicWrite,
  buildMarkerBlock,
  buildSnippet,
  detachLegacyManagerConfig,
  detectShell,
  findMarkerBlock,
  removeMarkerBlock,
  removeNvmLines,
  upsertMarkerBlock,
  upsertMarkerBlockLast
} from '../src/lib/shell'

const NVM_FIXTURE = [
  'export NVM_DIR="$HOME/.nvm"',
  '[ -s "$NVM_DIR/nvm.sh" ] && \\. "$NVM_DIR/nvm.sh"',
  '[ -s "$NVM_DIR/bash_completion" ] && \\. "$NVM_DIR/bash_completion"',
  '# user custom line',
  'alias ll=\'ls -la\''
].join('\n')

describe('detectShell', () => {
  const originalShell = process.env.SHELL

  afterEach(() => {
    if (originalShell === undefined)
      delete process.env.SHELL
    else
      process.env.SHELL = originalShell
  })

  it('returns zsh for /bin/zsh', () => {
    process.env.SHELL = '/bin/zsh'
    expect(detectShell()).toBe('zsh')
  })

  it('returns bash for /bin/bash', () => {
    process.env.SHELL = '/bin/bash'
    expect(detectShell()).toBe('bash')
  })

  it('returns fish for /usr/bin/fish', () => {
    process.env.SHELL = '/usr/bin/fish'
    expect(detectShell()).toBe('fish')
  })

  it('defaults to zsh when SHELL is undefined', () => {
    delete process.env.SHELL
    expect(detectShell()).toBe('zsh')
  })
})

describe('buildSnippet', () => {
  it('bun + zsh contains export PATH and $HOME/.bun/bin', () => {
    const snippet = buildSnippet('bun', 'zsh')
    expect(snippet).toContain('export PATH')
    expect(snippet).toContain('$HOME/.bun/bin')
  })

  it('bun + bash contains export PATH and $HOME/.bun/bin', () => {
    const snippet = buildSnippet('bun', 'bash')
    expect(snippet).toContain('export PATH')
    expect(snippet).toContain('$HOME/.bun/bin')
  })

  it('bun + fish contains set -gx PATH', () => {
    const snippet = buildSnippet('bun', 'fish')
    expect(snippet).toContain('set -gx PATH')
  })

  it('fnm + zsh contains eval "$(fnm env --use-on-cd --shell zsh)"', () => {
    const snippet = buildSnippet('fnm', 'zsh')
    expect(snippet).toContain('$HOME/.fnm/bin')
    expect(snippet).toContain('eval "$(fnm env --use-on-cd --shell zsh)"')
  })

  it('fnm + bash contains eval "$(fnm env --use-on-cd --shell bash)"', () => {
    const snippet = buildSnippet('fnm', 'bash')
    expect(snippet).toContain('eval "$(fnm env --use-on-cd --shell bash)"')
  })

  it('fnm + fish contains fnm env --use-on-cd --shell fish | source', () => {
    const snippet = buildSnippet('fnm', 'fish')
    expect(snippet).toContain('fish_add_path --path --prepend')
    expect(snippet).toContain('fnm env --use-on-cd --shell fish | source')
  })

  it('throws on unknown tool', () => {
    expect(() => buildSnippet('unknown', 'zsh')).toThrow()
  })

  it('sources Vite+ env files for every supported shell', () => {
    ;(['zsh', 'bash', 'fish'] as const).forEach((shell) => {
      const snippet = buildSnippet('vite-plus', shell)
      expect(snippet).toContain('VP_HOME')
      expect(snippet).toContain(shell === 'fish' ? 'env.fish' : '$VP_HOME/env')
    })
  })

  it('updates PATH directly for managed fish snippets', () => {
    expect(buildSnippet('vite-plus', 'fish')).toContain('source "$VP_HOME/env.fish"')
    expect(buildSnippet('nlab-global', 'fish')).toContain('fish_add_path --path --prepend')
  })

  it('builds nvm auto-switch hooks for every shell', () => {
    expect(buildSnippet('nvm-auto-switch', 'zsh')).toContain('add-zsh-hook chpwd')
    expect(buildSnippet('nvm-auto-switch', 'bash')).toContain('PROMPT_COMMAND')
    expect(buildSnippet('nvm-auto-switch', 'fish')).toContain('--on-variable PWD')
  })
})

describe('findMarkerBlock', () => {
  const MARKED_CONTENT = [
    '# some existing config',
    'export FOO=bar',
    '# >>> nlab-node-env-init bun >>>',
    'export PATH="$HOME/.bun/bin:$PATH"',
    '# <<< nlab-node-env-init <<<',
    '# trailing line'
  ].join('\n')

  it('finds marker block and returns correct line indices', () => {
    const result = findMarkerBlock(MARKED_CONTENT, 'bun')
    expect(result).not.toBeNull()
    expect(result!.start).toBe(2)
    expect(result!.end).toBe(4)
  })

  it('returns null when marker block not found', () => {
    const result = findMarkerBlock('no markers here\njust content', 'bun')
    expect(result).toBeNull()
  })

  it('returns null for different tool marker', () => {
    const result = findMarkerBlock(MARKED_CONTENT, 'fnm')
    expect(result).toBeNull()
  })
})

describe('removeNvmLines', () => {
  it('removes all 3 nvm lines and keeps user content', () => {
    const result = removeNvmLines(NVM_FIXTURE)
    expect(result.removedCount).toBe(3)
    expect(result.filtered).not.toContain('NVM_DIR')
    expect(result.filtered).not.toContain('nvm.sh')
    expect(result.filtered).not.toContain('bash_completion')
    expect(result.filtered).toContain('# user custom line')
    expect(result.filtered).toContain('alias ll')
  })

  it('returns removedCount=0 and unchanged content when no nvm lines', () => {
    const content = '# no nvm here\nalias ll=\'ls -la\'\n'
    const result = removeNvmLines(content)
    expect(result.removedCount).toBe(0)
    expect(result.filtered).toBe(content)
  })

  it('removes nvm 0.40 lines with trailing comments (# This loads nvm)', () => {
    const fixture = [
      'export NVM_DIR="$HOME/.nvm"',
      '[ -s "$NVM_DIR/nvm.sh" ] && \\. "$NVM_DIR/nvm.sh"  # This loads nvm',
      '[ -s "$NVM_DIR/bash_completion" ] && \\. "$NVM_DIR/bash_completion"  # This loads nvm bash_completion',
      '# keep me'
    ].join('\n')
    const result = removeNvmLines(fixture)
    expect(result.removedCount).toBe(3)
    expect(result.filtered).not.toContain('NVM_DIR')
    expect(result.filtered).not.toContain('This loads nvm')
    expect(result.filtered).toContain('# keep me')
  })
})

describe('buildMarkerBlock', () => {
  it('bun + zsh contains markers, tool name, and snippet', () => {
    const block = buildMarkerBlock('bun', 'zsh')
    expect(block).toContain(MARKER_OPEN_PREFIX)
    expect(block).toContain('bun')
    expect(block).toContain('export PATH="$HOME/.bun/bin:$PATH"')
    expect(block).toContain(MARKER_CLOSE)
  })

  it('starts with open marker and ends with close marker', () => {
    const block = buildMarkerBlock('fnm', 'zsh')
    const lines = block.split('\n')
    expect(lines[0]).toBe(`${MARKER_OPEN_PREFIX} fnm >>>`)
    expect(lines[lines.length - 1]).toBe(MARKER_CLOSE)
  })
})

describe('atomicWrite', () => {
  let tempDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'nlab-shell-test-'))
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('writes content correctly to new file', () => {
    const rcfile = join(tempDir, '.zshrc')
    atomicWrite(rcfile, 'hello world\n')
    expect(readFileSync(rcfile, 'utf-8')).toBe('hello world\n')
  })

  it('overwrites existing content', () => {
    const rcfile = join(tempDir, '.zshrc')
    atomicWrite(rcfile, 'first\n')
    atomicWrite(rcfile, 'second\n')
    expect(readFileSync(rcfile, 'utf-8')).toBe('second\n')
  })
})

describe('appendMarkerBlock', () => {
  let tempDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'nlab-shell-test-'))
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('creates rcfile if not exists and returns true', () => {
    const rcfile = join(tempDir, '.zshrc')
    const result = appendMarkerBlock(rcfile, 'bun', 'zsh')
    expect(result).toBe(true)
    const content = readFileSync(rcfile, 'utf-8')
    expect(content).toContain(`${MARKER_OPEN_PREFIX} bun >>>`)
    expect(content).toContain('export PATH="$HOME/.bun/bin:$PATH"')
    expect(content).toContain(MARKER_CLOSE)
  })

  it('appends to existing content with blank line separator', () => {
    const rcfile = join(tempDir, '.zshrc')
    atomicWrite(rcfile, '# my config\nalias ll=\'ls -la\'\n')
    const result = appendMarkerBlock(rcfile, 'bun', 'zsh')
    expect(result).toBe(true)
    const content = readFileSync(rcfile, 'utf-8')
    expect(content).toContain('# my config')
    expect(content).toContain('alias ll')
    expect(content).toContain(`${MARKER_OPEN_PREFIX} bun >>>`)
  })

  it('is idempotent: second call returns false with only 1 block', () => {
    const rcfile = join(tempDir, '.zshrc')
    const first = appendMarkerBlock(rcfile, 'bun', 'zsh')
    expect(first).toBe(true)
    const second = appendMarkerBlock(rcfile, 'bun', 'zsh')
    expect(second).toBe(false)
    const content = readFileSync(rcfile, 'utf-8')
    const openCount = (content.match(new RegExp(MARKER_OPEN_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) ?? []).length
    expect(openCount).toBe(1)
  })

  it('allows different tools in same rcfile', () => {
    const rcfile = join(tempDir, '.zshrc')
    const bunResult = appendMarkerBlock(rcfile, 'bun', 'zsh')
    const fnmResult = appendMarkerBlock(rcfile, 'fnm', 'zsh')
    expect(bunResult).toBe(true)
    expect(fnmResult).toBe(true)
    const content = readFileSync(rcfile, 'utf-8')
    expect(content).toContain(`${MARKER_OPEN_PREFIX} bun >>>`)
    expect(content).toContain(`${MARKER_OPEN_PREFIX} fnm >>>`)
  })
})

describe('managed marker mutation', () => {
  let tempDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'nlab-shell-managed-'))
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('upserts changed content without duplicating the block', () => {
    const rcfile = join(tempDir, '.zshrc')
    atomicWrite(rcfile, '# user\n# >>> nlab-node-env-init vite-plus >>>\nold\n# <<< nlab-node-env-init <<<\n')
    expect(upsertMarkerBlock(rcfile, 'vite-plus', 'zsh')).toBe(true)
    expect(upsertMarkerBlock(rcfile, 'vite-plus', 'zsh')).toBe(false)
    const content = readFileSync(rcfile, 'utf8')
    expect(content).toContain('# user')
    expect(content).not.toContain('\nold\n')
    expect(content.match(/nlab-node-env-init vite-plus >>>/g)).toHaveLength(1)
  })

  it('moves the Vite+ block after preserved proto configuration', () => {
    const rcfile = join(tempDir, '.zshrc')
    atomicWrite(rcfile, '# >>> nlab-node-env-init vite-plus >>>\nold\n# <<< nlab-node-env-init <<<\nexport PROTO_HOME="$HOME/.proto"\n')
    expect(upsertMarkerBlockLast(rcfile, 'vite-plus', 'zsh')).toBe(true)
    const content = readFileSync(rcfile, 'utf8')
    expect(content).toContain('export PROTO_HOME="$HOME/.proto"')
    expect(content.lastIndexOf('nlab-node-env-init vite-plus >>>')).toBeGreaterThan(content.lastIndexOf('PROTO_HOME'))
  })

  it('removes only the selected managed block', () => {
    const rcfile = join(tempDir, '.zshrc')
    appendMarkerBlock(rcfile, 'bun', 'zsh')
    atomicWrite(rcfile, `${readFileSync(rcfile, 'utf8')}# >>> nlab-node-env-init proto >>>\nexport PROTO_HOME="$HOME/.proto"\n# <<< nlab-node-env-init <<<\n`)
    expect(removeMarkerBlock(rcfile, 'proto')).toBe(true)
    expect(removeMarkerBlock(rcfile, 'proto')).toBe(false)
    const content = readFileSync(rcfile, 'utf8')
    expect(content).toContain('nlab-node-env-init bun >>>')
    expect(content).not.toContain('nlab-node-env-init proto >>>')
  })

  it('detaches proven nvm/fnm init while preserving proto, ambiguous, and user lines', () => {
    const rcfile = join(tempDir, '.zshrc')
    atomicWrite(rcfile, `${NVM_FIXTURE}\neval "$(fnm env --use-on-cd --shell zsh)"\nexport PROTO_HOME="$HOME/.proto"\nexport PATH="$HOME/.fnm/bin:$PROTO_HOME/shims:$PROTO_HOME/bin:$PATH"\nnvm use 20 && custom\n`)
    expect(detachLegacyManagerConfig(rcfile)).toBe(true)
    const content = readFileSync(rcfile, 'utf8')
    expect(content).not.toContain('NVM_DIR')
    expect(content).not.toContain('fnm env')
    expect(content).toContain('PROTO_HOME')
    expect(content).toContain('$PROTO_HOME/shims')
    expect(content).toContain('$HOME/.fnm/bin:$PROTO_HOME')
    expect(content).toContain('alias ll')
    expect(content).toContain('nvm use 20 && custom')
  })

  it('preserves Fish PNPM_HOME and puts the Vite+ block after it', () => {
    const rcfile = join(tempDir, 'config.fish')
    atomicWrite(rcfile, 'set -gx PNPM_HOME "/Users/user/Library/pnpm"\nset -gx PATH "$PNPM_HOME/bin" $PATH\nfnm env --use-on-cd --shell fish | source\n')
    expect(detachLegacyManagerConfig(rcfile)).toBe(true)
    expect(upsertMarkerBlockLast(rcfile, 'vite-plus', 'fish')).toBe(true)
    const content = readFileSync(rcfile, 'utf8')
    expect(content).toContain('set -gx PNPM_HOME "/Users/user/Library/pnpm"')
    expect(content).toContain('set -gx PATH "$PNPM_HOME/bin" $PATH')
    expect(content).not.toContain('fnm env')
    expect(content.lastIndexOf('nlab-node-env-init vite-plus >>>')).toBeGreaterThan(content.lastIndexOf('PNPM_HOME/bin'))
  })
})
