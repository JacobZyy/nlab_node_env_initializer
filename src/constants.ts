import type { InstallMethod } from './types'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Install methods acceptable for bun (no replacement needed if already via these). */
export const BUN_ACCEPTABLE_METHODS: ReadonlySet<InstallMethod> = new Set(['binary', 'brew', 'cargo'])

/** nrm preset registries (added verbatim on nrm install) */
export const NRM_REGISTRIES: ReadonlyArray<{ name: string, url: string }> = [
  { name: 'npm', url: 'https://registry.npmjs.org/' },
  { name: 'yarn', url: 'https://registry.yarnpkg.com/' },
  { name: 'tencent', url: 'https://mirrors.tencent.com/npm/' },
  { name: 'cnpm', url: 'https://r.cnpmjs.org/' },
  { name: 'taobao', url: 'https://registry.npmmirror.com/' },
  { name: 'npmMirror', url: 'https://skimdb.npmjs.com/registry/' },
  { name: 'huawei', url: 'https://repo.huaweicloud.com/repository/npm/' },
  { name: 'zz', url: 'https://rcnpm.zhuanspirit.com/' },
]

/**
 * Default registry after nrm setup.
 *  `taobao` resolves to registry.npmmirror.com (public, open-source friendly).
 */
export const DEFAULT_REGISTRY = 'taobao'

/** URL for the default registry (used by corepack mirror config). */
export const DEFAULT_REGISTRY_URL = 'https://registry.npmmirror.com/'

/** pnpm versions to preinstall via corepack (first = default/activated). */
export const PNPM_VERSIONS = ['10.12.4', '9.7.0', '7.4.1'] as const

/** Default pnpm version (activated by `corepack prepare --activate`). */
export const PNPM_DEFAULT_VERSION = '10.12.4'

/** Shell config marker block delimiters */
export const MARKER_OPEN_PREFIX = '# >>> nlab-node-env-init'
export const MARKER_CLOSE = '# <<< nlab-node-env-init <<<'

/** Tool binary paths (user-space) */
export const TOOL_BIN_PATHS: Record<string, string> = {
  bun: join(homedir(), '.bun', 'bin', 'bun'),
  fnm: join(homedir(), '.fnm', 'bin', 'fnm'),
}

/** Shell → rcfile mapping */
export const SHELL_RC_MAP: Record<string, string[]> = {
  zsh: [join(homedir(), '.zshrc')],
  bash: [join(homedir(), '.bashrc')],
  fish: [join(homedir(), '.config', 'fish', 'config.fish')],
}

/** nvm init line patterns to remove (nvm 0.39–0.40 variants, trailing comments tolerated) */
export const NVM_LINE_PATTERNS: RegExp[] = [
  /^\s*export\s+NVM_DIR=.*$/,
  /^\s*\[\s*-s\s+"\$NVM_DIR\/[^"]+"\s*\]\s*&&\s*\\?\.\s*"[^"]*"\s*(#.*)?$/,
  /^\s*source\s+"\$NVM_DIR\/[^"]+"\s*(#.*)?$/,
]

/** Packages to exclude from nvm global package migration */
export const NVM_EXCLUDE_PKGS = new Set(['npm', 'corepack', 'pnpm'])

/** Default timeout for shell commands (ms) */
export const DEFAULT_TIMEOUT = 120_000
