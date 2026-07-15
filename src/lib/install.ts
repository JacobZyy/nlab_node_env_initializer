import type { CliContext, InstallMethod } from '../types'
import { chmodSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { consola } from 'consola'
import { BUN_ACCEPTABLE_METHODS, DEFAULT_REGISTRY, DEFAULT_REGISTRY_URL, NRM_REGISTRIES, PNPM_DEFAULT_VERSION, PNPM_VERSIONS } from '../constants'
import { detectTool, which } from './detect'
import { run } from './run'
import { terminalTheme } from './terminal-theme'

/** Official bun install timeout (download can be slow on weak links). */
const INSTALL_SCRIPT_TIMEOUT = 300_000

/** Install bun via official install script (https://bun.sh/install). */
export async function installBun(ctx: CliContext): Promise<void> {
  consola.info('Installing bun via official script: https://bun.sh/install')
  run('bash', ['-c', 'curl -fsSL https://bun.sh/install | bash'], {
    verbose: ctx.verbose,
    timeout: INSTALL_SCRIPT_TIMEOUT,
    stream: true
  })
  const bunPath = which('bun')
  if (!bunPath)
    throw new Error('bun install script finished but binary not found via which or fallback path')
  chmodSync(bunPath, 0o755)
}

/**
 * Detect the best fnm install strategy for the current platform.
 * macOS + Homebrew → brew; everything else → binary (GitHub direct download).
 */
export function detectFnmStrategy(): InstallMethod {
  if (process.platform === 'darwin') {
    const brewCheck = run('which', ['brew'], { allowFail: true })
    if (brewCheck.exitCode === 0 && brewCheck.stdout.trim().length > 0)
      return 'brew'
  }
  return 'binary'
}

/**
 * Install fnm. On macOS+Homebrew uses `brew install fnm`; otherwise downloads
 * the binary directly via the official script with --force-no-brew.
 * Uses --skip-shell so our managed marker block is the sole shell-config source.
 */
export async function installFnm(ctx: CliContext): Promise<InstallMethod> {
  const strategy = detectFnmStrategy()

  if (strategy === 'brew') {
    consola.info('Installing fnm via Homebrew: brew install fnm')
    run('brew', ['install', 'fnm'], { verbose: ctx.verbose, stream: true })
    return 'brew'
  }

  const fnmBinDir = join(homedir(), '.fnm', 'bin')
  mkdirSync(fnmBinDir, { recursive: true })
  consola.info(`Installing fnm via official script (binary download, dir: ${fnmBinDir})`)
  run(
    'bash',
    ['-c', `curl -fsSL https://fnm.vercel.app/install | bash -s -- --force-no-brew --install-dir "${fnmBinDir}" --skip-shell`],
    { verbose: ctx.verbose, timeout: INSTALL_SCRIPT_TIMEOUT, stream: true }
  )
  const fnmPath = which('fnm')
  if (!fnmPath)
    throw new Error('fnm install script finished but binary not found via which or fallback path')
  chmodSync(fnmPath, 0o755)
  return 'binary'
}

/** Install corepack via bun -g and activate pnpm. Overlays — does NOT uninstall node-bundled. */
export function installCorepack(ctx: CliContext): void {
  const nodeDetection = detectTool('node', 'binary')
  if (!nodeDetection.exists)
    throw new Error('Node not found. Run \'nlab-node-env-init fnm\' first.')

  const bunDetection = detectTool('bun', 'binary')
  if (!bunDetection.exists || !bunDetection.method || !BUN_ACCEPTABLE_METHODS.has(bunDetection.method))
    throw new Error('bun not installed. Run \'nlab-node-env-init bun\' first.')

  run('bun', ['add', '-g', 'corepack', `--registry=${DEFAULT_REGISTRY_URL}`], { verbose: ctx.verbose, stream: true })

  // Point corepack to the same mirror nrm just configured
  const corepackEnv = { COREPACK_NPM_REGISTRY: DEFAULT_REGISTRY_URL.replace(/\/$/, '') }
  // activate default pnpm version, then cache the rest for per-project use
  run('corepack', ['prepare', `pnpm@${PNPM_DEFAULT_VERSION}`, '--activate'], { verbose: ctx.verbose, stream: true, env: corepackEnv })
  for (const version of PNPM_VERSIONS) {
    if (version === PNPM_DEFAULT_VERSION)
      continue
    run('corepack', ['prepare', `pnpm@${version}`], { allowFail: true, verbose: ctx.verbose, stream: true, env: corepackEnv })
  }
}

/** Install nrm via bun -g and preset registries (default = taobao/npmmirror.com). */
export function installNrm(ctx: CliContext): void {
  const bunDetection = detectTool('bun', 'binary')
  if (!bunDetection.exists || !bunDetection.method || !BUN_ACCEPTABLE_METHODS.has(bunDetection.method))
    throw new Error('bun not installed. Run \'nlab-node-env-init bun\' first.')

  run('bun', ['add', '-g', 'nrm', `--registry=${DEFAULT_REGISTRY_URL}`], { verbose: ctx.verbose, stream: true })

  // Check existing registries to avoid duplicate-add errors
  const lsResult = run('nrm', ['ls'], { allowFail: true })
  const existingNames = new Set(
    lsResult.stdout
      .split('\n')
      .map((line) => {
        // nrm ls format: "[*] name ---- url", extract just the name
        const trimmed = line.trim().replace(/^\*/, '').trim()
        return trimmed.split(/[\s-]/)[0] ?? ''
      })
      .filter(Boolean)
  )

  for (const { name, url } of NRM_REGISTRIES) {
    if (existingNames.has(name)) {
      if (ctx.verbose)
        consola.info(terminalTheme.muted(`nrm: registry '${name}' already exists, skipping`))
      continue
    }
    // allowFail as safety net in case nrm ls parsing missed it
    const addResult = run('nrm', ['add', name, url], { allowFail: true, verbose: ctx.verbose, stream: true })
    if (addResult.exitCode !== 0 && ctx.verbose)
      consola.warn(terminalTheme.muted(`nrm: add '${name}' failed (may already exist)`))
  }
  run('nrm', ['use', DEFAULT_REGISTRY], { verbose: ctx.verbose, stream: true })
}
