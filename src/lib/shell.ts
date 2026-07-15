import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import process from 'node:process'
import {
  MARKER_CLOSE,
  MARKER_OPEN_PREFIX,
  NVM_LINE_PATTERNS,
  SHELL_RC_MAP
} from '../constants'

/** Supported shell types */
export type ShellType = 'zsh' | 'bash' | 'fish'

/** Detect shell. Checks $SHELL, then parent process (Linux /proc), then existing rcfiles. */
export function detectShell(): ShellType {
  const envShell = process.env.SHELL ?? ''
  if (envShell.includes('zsh'))
    return 'zsh'
  if (envShell.includes('bash'))
    return 'bash'
  if (envShell.includes('fish'))
    return 'fish'

  // $SHELL unset: probe parent process via Linux /proc
  try {
    const cmdline = readFileSync(`/proc/${process.ppid}/cmdline`, 'utf-8')
    if (cmdline.includes('bash'))
      return 'bash'
    if (cmdline.includes('zsh'))
      return 'zsh'
    if (cmdline.includes('fish'))
      return 'fish'
  }
  catch {
    // not Linux or unreadable
  }

  // Fallback: existing rcfile hint (bash common on Linux servers)
  const home = homedir()
  if (existsSync(join(home, '.bashrc')))
    return 'bash'
  if (existsSync(join(home, '.zshrc')))
    return 'zsh'
  return 'zsh'
}

/** Get rcfile paths for a shell. Ensures parent dirs exist (fish config dir). */
export function getRcFiles(shell: ShellType): string[] {
  const files = SHELL_RC_MAP[shell] ?? []
  for (const file of files) {
    const dir = dirname(file)
    if (!existsSync(dir))
      mkdirSync(dir, { recursive: true })
  }
  return files
}

/** Generate PATH/env snippet per shell type. Throws on unknown combo. */
export function buildSnippet(tool: string, shell: ShellType): string {
  if (tool === 'bun') {
    if (shell === 'fish')
      return 'set -gx PATH $HOME/.bun/bin $PATH'
    return 'export PATH="$HOME/.bun/bin:$PATH"'
  }
  if (tool === 'fnm') {
    if (shell === 'zsh')
      return 'export PATH="$HOME/.fnm/bin:$PATH"\neval "$(fnm env --use-on-cd --shell zsh)"'
    if (shell === 'bash')
      return 'export PATH="$HOME/.fnm/bin:$PATH"\neval "$(fnm env --use-on-cd --shell bash)"'
    return 'fish_add_path --path --prepend "$HOME/.fnm/bin"\nfnm env --use-on-cd --shell fish | source'
  }
  if (tool === 'nvm-auto-switch') {
    if (shell === 'fish') {
      return [
        'function __nlab_nvm_auto_switch --on-variable PWD',
        '  if test -f .nvmrc; and type -q nvm',
        '    nvm use --silent >/dev/null',
        '  end',
        'end',
        '__nlab_nvm_auto_switch'
      ].join('\n')
    }
    return [
      '__nlab_nvm_auto_switch() {',
      '  if [ -f .nvmrc ] && command -v nvm >/dev/null 2>&1; then',
      '    nvm use --silent >/dev/null',
      '  fi',
      '}',
      shell === 'zsh'
        ? 'autoload -U add-zsh-hook && add-zsh-hook chpwd __nlab_nvm_auto_switch'
        : 'PROMPT_COMMAND="__nlab_nvm_auto_switch$' + '{PROMPT_COMMAND:+;$PROMPT_COMMAND}"',
      '__nlab_nvm_auto_switch'
    ].join('\n')
  }
  if (tool === 'vite-plus') {
    if (shell === 'fish') {
      return [
        'set -q VP_HOME; or set -gx VP_HOME "$HOME/.vite-plus"',
        'test -s "$VP_HOME/env.fish"; and source "$VP_HOME/env.fish"'
      ].join('\n')
    }
    return [
      'export VP_HOME="$' + '{VP_HOME:-$HOME/.vite-plus}"',
      '[ -s "$VP_HOME/env" ] && . "$VP_HOME/env"'
    ].join('\n')
  }
  if (tool === 'nlab-global') {
    if (shell === 'fish')
      return 'fish_add_path --path --prepend "$HOME/.local/share/nlab-node-env-init/bin"'
    return 'export PATH="$HOME/.local/share/nlab-node-env-init/bin:$PATH"'
  }
  throw new Error(`Unsupported tool/shell combo: ${tool}/${shell}`)
}

/** Find marker block line indices (0-based). Returns null if not found. */
export function findMarkerBlock(
  content: string,
  tool: string
): { start: number, end: number } | null {
  const lines = content.split('\n')
  const openMarker = `${MARKER_OPEN_PREFIX} ${tool} >>>`
  let start = -1
  let end = -1

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ''
    if (start === -1) {
      if (line.trim() === openMarker)
        start = i
    }
    else if (line.trim() === MARKER_CLOSE) {
      end = i
      break
    }
  }

  if (start === -1 || end === -1)
    return null
  return { start, end }
}

/** Filter out lines matching nvm init patterns. Returns filtered content + count. */
export function removeNvmLines(content: string): { filtered: string, removedCount: number } {
  const lines = content.split('\n')
  const kept: string[] = []
  let removedCount = 0

  for (const line of lines) {
    if (NVM_LINE_PATTERNS.some(re => re.test(line)))
      removedCount++
    else
      kept.push(line)
  }

  return { filtered: kept.join('\n'), removedCount }
}

/** Assemble full marker block with snippet inside. */
export function buildMarkerBlock(tool: string, shell: ShellType): string {
  const snippet = buildSnippet(tool, shell)
  return [
    `${MARKER_OPEN_PREFIX} ${tool} >>>`,
    snippet,
    MARKER_CLOSE
  ].join('\n')
}

/** Write content atomically: write temp file then rename over target. */
export function atomicWrite(rcfile: string, content: string): void {
  const tmpFile = `${rcfile}.nlab-tmp-${process.pid}`
  writeFileSync(tmpFile, content, 'utf-8')
  renameSync(tmpFile, rcfile)
}

/** Ensure rcfile exists, creating parent dirs and empty file if needed. */
export function ensureRcFile(rcfile: string): void {
  const dir = dirname(rcfile)
  if (!existsSync(dir))
    mkdirSync(dir, { recursive: true })
  if (!existsSync(rcfile))
    writeFileSync(rcfile, '', 'utf-8')
}

/**
 * Append marker block to rcfile. Idempotent: skips if block already exists.
 * Returns true if written, false if skipped (already present).
 */
export function appendMarkerBlock(rcfile: string, tool: string, shell: ShellType): boolean {
  const existing = existsSync(rcfile) ? readFileSync(rcfile, 'utf-8') : ''

  if (findMarkerBlock(existing, tool) !== null)
    return false

  const block = buildMarkerBlock(tool, shell)
  const trimmed = existing.replace(/\n+$/, '')
  const newContent = trimmed.length === 0
    ? `${block}\n`
    : `${trimmed}\n\n${block}\n`

  atomicWrite(rcfile, newContent)
  return true
}

/** Insert or replace one managed block. Returns false only when content is already exact. */
export function upsertMarkerBlock(rcfile: string, tool: string, shell: ShellType): boolean {
  ensureRcFile(rcfile)
  const existing = readFileSync(rcfile, 'utf-8')
  const block = buildMarkerBlock(tool, shell)
  const found = findMarkerBlock(existing, tool)
  let next: string
  if (found) {
    const lines = existing.split('\n')
    lines.splice(found.start, found.end - found.start + 1, ...block.split('\n'))
    next = lines.join('\n')
  }
  else {
    const trimmed = existing.replace(/\n+$/, '')
    next = trimmed ? `${trimmed}\n\n${block}\n` : `${block}\n`
  }
  if (next === existing)
    return false
  atomicWrite(rcfile, next)
  return true
}

/** Insert or move one managed block to the end so its PATH prepend wins. */
export function upsertMarkerBlockLast(rcfile: string, tool: string, shell: ShellType): boolean {
  ensureRcFile(rcfile)
  const existing = readFileSync(rcfile, 'utf-8')
  const lines = existing.split('\n')
  const found = findMarkerBlock(existing, tool)
  if (found)
    lines.splice(found.start, found.end - found.start + 1)
  const without = lines.join('\n').replace(/\n+$/, '')
  const block = buildMarkerBlock(tool, shell)
  const next = without ? `${without}\n\n${block}\n` : `${block}\n`
  if (next === existing)
    return false
  atomicWrite(rcfile, next)
  return true
}

/** Remove one managed block without touching surrounding user content. */
export function removeMarkerBlock(rcfile: string, tool: string): boolean {
  if (!existsSync(rcfile))
    return false
  const existing = readFileSync(rcfile, 'utf-8')
  const found = findMarkerBlock(existing, tool)
  if (!found)
    return false
  const lines = existing.split('\n')
  lines.splice(found.start, found.end - found.start + 1)
  atomicWrite(rcfile, lines.join('\n').replace(/\n{3,}/g, '\n\n'))
  return true
}

function isLegacyManagerInitLine(line: string): boolean {
  if (/PROTO_HOME|\.proto\//.test(line))
    return false
  return [
    /^\s*eval\s+"\$\(fnm env/,
    /^\s*fnm env .*\| source/,
    /^\s*(?:export\s+PATH=|set -gx\s+PATH|fish_add_path ).*\.fnm\//
  ].some(pattern => pattern.test(line))
}

/** Detach proven nvm/fnm initialization only; proto remains outside migration scope. */
export function detachLegacyManagerConfig(rcfile: string): boolean {
  if (!existsSync(rcfile))
    return false
  const original = readFileSync(rcfile, 'utf8')
  let next = removeNvmLines(original).filtered
  next = next.split('\n').filter(line => !isLegacyManagerInitLine(line)).join('\n')
  ;['fnm', 'nvm-auto-switch'].forEach((tool) => {
    const block = findMarkerBlock(next, tool)
    if (block) {
      const lines = next.split('\n')
      lines.splice(block.start, block.end - block.start + 1)
      next = lines.join('\n')
    }
  })
  next = next.replace(/\n{3,}/g, '\n\n')
  if (next === original)
    return false
  atomicWrite(rcfile, next)
  return true
}

/** Orchestrator: write shell config blocks to all rcfiles. No confirm logic. */
export function writeShellConfig(opts: {
  tool: string
  shell: ShellType
  rcfiles: string[]
}): void {
  for (const rcfile of opts.rcfiles) {
    ensureRcFile(rcfile)
    appendMarkerBlock(rcfile, opts.tool, opts.shell)
  }
}
