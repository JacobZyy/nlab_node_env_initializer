import { homedir } from 'node:os'
import { join } from 'node:path'

/** npmmirror public registry (binary + npm source) */
export const NPM_MIRROR = 'https://registry.npmmirror.com'

/** ghproxy prefix for GitHub release downloads */
export const GHPROXY = 'https://ghproxy.com'

/** Registry entries for nrm management */
export const REGISTRIES = {
  npmmirror: 'https://registry.npmmirror.com/',
} as const

/** Shell config marker block delimiters */
export const MARKER_OPEN_PREFIX = '# >>> nlab-node-env-init'
export const MARKER_CLOSE = '# <<< nlab-node-env-init <<<'

/** Tool binary paths (user-space) */
export const TOOL_BIN_PATHS: Record<string, string> = {
  bun: join(homedir(), '.bun', 'bin', 'bun'),
  fnm: join(homedir(), '.fnm', 'bin', 'fnm'),
}

/** fnm binary path for absolute-path calls (migration early stage) */
export const FNM_BIN = join(homedir(), '.fnm', 'bin', 'fnm')

/** bun global bin directory */
export const BUN_BIN_DIR = join(homedir(), '.bun', 'bin')

/** Shell → rcfile mapping */
export const SHELL_RC_MAP: Record<string, string[]> = {
  zsh: [join(homedir(), '.zshrc')],
  bash: [join(homedir(), '.bashrc')],
  fish: [join(homedir(), '.config', 'fish', 'config.fish')],
}

/** nvm init line patterns to remove (covers common variants) */
export const NVM_LINE_PATTERNS: RegExp[] = [
  /^\s*export\s+NVM_DIR=.*$/,
  /^\s*\[\s*-s\s+"\$NVM_DIR\/[^"]+"\s*\]\s*&&\s*\\.?\.\s*".*"$/,
  /^\s*source\s+"\$NVM_DIR\/.*"$/,
]

/** Packages to exclude from nvm global package migration */
export const NVM_EXCLUDE_PKGS = new Set(['npm', 'corepack', 'pnpm'])

/** Default timeout for shell commands (ms) */
export const DEFAULT_TIMEOUT = 120_000

/** brew install timeout fallback (ms) */
export const BREW_TIMEOUT = 60_000
