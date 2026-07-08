import type { CliContext, InstallMethod } from '../types'
import { chmodSync, existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { consola } from 'consola'
import { DEFAULT_REGISTRY, NRM_REGISTRIES, PNPM_DEFAULT_VERSION, PNPM_VERSIONS, TOOL_BIN_PATHS } from '../constants'
import { detectTool } from './detect'
import { run } from './run'

/** Official bun install timeout (download can be slow on weak links). */
const INSTALL_SCRIPT_TIMEOUT = 300_000

/** Install bun via official install script (https://bun.sh/install). */
export async function installBun(ctx: CliContext): Promise<void> {
  consola.info('Installing bun via official script: https://bun.sh/install')
  run('bash', ['-c', 'curl -fsSL https://bun.sh/install | bash'], {
    verbose: ctx.verbose,
    timeout: INSTALL_SCRIPT_TIMEOUT,
  })
  if (!existsSync(TOOL_BIN_PATHS.bun!))
    throw new Error(`bun install script finished but binary not found at ${TOOL_BIN_PATHS.bun!}`)
  chmodSync(TOOL_BIN_PATHS.bun!, 0o755)
}

/**
 * Install fnm via official install script (https://fnm.vercel.app/install).
 *  Uses --skip-shell so our managed marker block is the sole shell-config source.
 *  Always installs to ~/.fnm/bin/fnm to match TOOL_BIN_PATHS.
 */
export async function installFnm(ctx: CliContext): Promise<InstallMethod> {
  const fnmBinDir = join(homedir(), '.fnm', 'bin')
  mkdirSync(fnmBinDir, { recursive: true })
  consola.info(`Installing fnm via official script: https://fnm.vercel.app/install (dir: ${fnmBinDir})`)
  run(
    'bash',
    ['-c', `curl -fsSL https://fnm.vercel.app/install | bash -s -- --install-dir "${fnmBinDir}" --skip-shell`],
    { verbose: ctx.verbose, timeout: INSTALL_SCRIPT_TIMEOUT },
  )
  if (!existsSync(TOOL_BIN_PATHS.fnm!))
    throw new Error(`fnm install script finished but binary not found at ${TOOL_BIN_PATHS.fnm!}`)
  chmodSync(TOOL_BIN_PATHS.fnm!, 0o755)
  return 'binary'
}

/** Install corepack via bun -g and activate pnpm. */
export function installCorepack(ctx: CliContext): void {
  const nodeDetection = detectTool('node', 'binary')
  if (!nodeDetection.exists)
    throw new Error('Node not found. Run \'nlab-node-env-init fnm\' first.')

  const bunDetection = detectTool('bun', 'binary')
  if (!bunDetection.exists || bunDetection.method !== 'binary')
    throw new Error('bun not installed via binary. Run \'nlab-node-env-init bun\' first.')

  const corepackDetection = detectTool('corepack', 'bun-global')
  if (corepackDetection.exists && corepackDetection.method === 'node-bundled') {
    consola.info('Disabling node-bundled corepack before reinstall')
    run('corepack', ['disable'], { allowFail: true, verbose: ctx.verbose })
  }

  run('bun', ['add', '-g', 'corepack'], { verbose: ctx.verbose })
  // activate default pnpm version, then cache the rest for per-project use
  run('corepack', ['prepare', `pnpm@${PNPM_DEFAULT_VERSION}`, '--activate'], { verbose: ctx.verbose })
  for (const version of PNPM_VERSIONS) {
    if (version === PNPM_DEFAULT_VERSION)
      continue
    run('corepack', ['prepare', `pnpm@${version}`], { allowFail: true, verbose: ctx.verbose })
  }
}

/** Install nrm via bun -g and preset registries (default = taobao/npmmirror.com). */
export function installNrm(ctx: CliContext): void {
  const bunDetection = detectTool('bun', 'binary')
  if (!bunDetection.exists || bunDetection.method !== 'binary')
    throw new Error('bun not installed. Run \'nlab-node-env-init bun\' first.')

  run('bun', ['add', '-g', 'nrm'], { verbose: ctx.verbose })
  for (const { name, url } of NRM_REGISTRIES)
    run('nrm', ['add', name, url], { allowFail: true, verbose: ctx.verbose })
  run('nrm', ['use', DEFAULT_REGISTRY], { verbose: ctx.verbose })
}
