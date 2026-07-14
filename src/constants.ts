import type { InstallMethod, NetworkProbeTarget, PlanPhase, ProxyEnvKey, ToolchainPair } from './types'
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
  { name: 'zz', url: 'https://rcnpm.zhuanspirit.com/' }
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
  fnm: join(homedir(), '.fnm', 'bin', 'fnm')
}

/** Shell → rcfile mapping */
export const SHELL_RC_MAP: Record<string, string[]> = {
  zsh: [join(homedir(), '.zshrc')],
  bash: [join(homedir(), '.bashrc')],
  fish: [join(homedir(), '.config', 'fish', 'config.fish')]
}

/** nvm init line patterns to remove (nvm 0.39–0.40 variants, trailing comments tolerated) */
export const NVM_LINE_PATTERNS: RegExp[] = [
  /^\s*export\s+NVM_DIR=.*$/,
  /^\s*\[\s*-s\s+"\$NVM_DIR\/[^"]+"\s*\]\s*&&\s*\\?\.\s*"[^"]*"\s*(#.*)?$/,
  /^\s*source\s+"\$NVM_DIR\/[^"]+"\s*(#.*)?$/
]

/** Packages to exclude from nvm global package migration */
export const NVM_EXCLUDE_PKGS = new Set(['npm', 'corepack', 'pnpm'])

/** Default timeout for shell commands (ms) */
export const DEFAULT_TIMEOUT = 120_000

/** Server-compatible Node/pnpm combinations bundled with this CLI release. */
export const TOOLCHAIN_MATRIX = [
  { node: '14.21.3', pnpm: '7.4.1', legacy: true },
  { node: '16.19.0', pnpm: '7.4.1', legacy: true },
  { node: '20.11.0', pnpm: '9.7.0', legacy: false },
  { node: '22.21.0', pnpm: '10.12.4', legacy: false },
  { node: '24.15.0', pnpm: '10.12.4', legacy: false }
] as const satisfies readonly ToolchainPair[]

export const INITIAL_NODE_DEFAULT = '24.15.0'
export const CLI_VERSION = '2.0.2'
export const PROTO_VERSION = '0.58.2'
export const PROTO_NODE_PLUGIN_VERSION = '0.17.9'
export const PROTO_DEPMAN_PLUGIN_VERSION = '0.18.1'
export const LEGACY_NRM_VERSION = '1.3.1'
export const FNM_VERSION = '1.39.0'

export const FNM_ASSETS = {
  'darwin-arm64': { name: 'fnm-macos.zip', sha256: 'f046483e85c53b3278efe49a3620c8680f22efa58a8dabfd03eafc6b59b31a25' },
  'darwin-x64': { name: 'fnm-macos.zip', sha256: 'f046483e85c53b3278efe49a3620c8680f22efa58a8dabfd03eafc6b59b31a25' },
  'linux-arm64': { name: 'fnm-arm64.zip', sha256: '4eaff58b2c5bf30d0934027572dd0b5bbb60d2a1af309230b53662d4b1d45599' },
  'linux-x64': { name: 'fnm-linux.zip', sha256: '7807664f39d39fc518da1c35ba0181e4b3267603c4b1dedeb4b5fc6ae440a224' }
} as const

/** Digests published by the official proto v0.58.2 GitHub release. */
export const PROTO_ASSETS = {
  'darwin-arm64': { target: 'aarch64-apple-darwin', sha256: '2a7c6d3281769280f79b84c1149cef2dc0ce46fb733bc5bcefe1bcf290b2d5fa' },
  'darwin-x64': { target: 'x86_64-apple-darwin', sha256: 'f0d3c133d8c4c7c81e8e5133054733c1427c2621d945e502475d404c6bad1bce' },
  'linux-arm64': { target: 'aarch64-unknown-linux-gnu', sha256: '13312ce58815fb20a7ef45baaeb98b9c83e32b236310ee16816a3a54b8673939' },
  'linux-x64': { target: 'x86_64-unknown-linux-gnu', sha256: '56acf140c77bcc4a054acc7939d2b8ee2eedd115ef7105486c96ad27cb5f1cc4' }
} as const

export const NODE_MIRROR_BASE_URL = 'https://npmmirror.com/mirrors/node/'
export const PROTO_NODE_DIST_URL = 'https://npmmirror.com/mirrors/node/v{version}/{file}'
export const PACKAGE_REGISTRY_URL = 'https://rcnpm.zhuanspirit.com/'
export const PROTO_PNPM_REGISTRY_URL = 'https://rcnpm.zhuanspirit.com'

export const PROXY_ENV_KEYS = [
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'all_proxy',
  'no_proxy'
] as const satisfies readonly ProxyEnvKey[]

export const PLAN_PHASE_ORDER = [
  'prefetch',
  'backup',
  'detach',
  'install',
  'configure',
  'verify',
  'cleanup'
] as const satisfies readonly PlanPhase[]

export const STATE_SCHEMA_VERSION = 1
export const REPORT_SCHEMA_VERSION = 1

export const STARTUP_NETWORK_TARGETS = [
  { id: 'zz-registry', url: PACKAGE_REGISTRY_URL, required: true, consumer: 'curl' },
  { id: 'node-mirror', url: NODE_MIRROR_BASE_URL, required: true, consumer: 'curl' },
  { id: 'github', url: 'https://github.com/', required: true, consumer: 'curl' },
  { id: 'nodejs-versions', url: 'https://nodejs.org/download/release/index.json', required: true, consumer: 'curl' }
] as const satisfies readonly NetworkProbeTarget[]
