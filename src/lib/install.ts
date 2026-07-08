import type { CliContext, InstallMethod } from '../types'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { consola } from 'consola'
import { BREW_TIMEOUT, BUN_BIN_DIR, NPM_MIRROR, TOOL_BIN_PATHS } from '../constants'
import { detectTool } from './detect'
import { buildBunUrl, buildFnmGhproxyUrl, detectPlatform, downloadBinary, extractZip } from './network'
import { run } from './run'

/** Install bun via binary download from npmmirror. */
export async function installBun(ctx: CliContext): Promise<void> {
  const { os, arch } = detectPlatform()
  const url = buildBunUrl(os, arch, ctx.registry)
  const tmpZip = join(homedir(), '.nlab-tmp', `bun-${os}-${arch}.zip`)

  mkdirSync(BUN_BIN_DIR, { recursive: true })
  await downloadBinary(url, tmpZip, { timeout: ctx.registry ? 120_000 : 120_000 })
  extractZip(tmpZip, BUN_BIN_DIR)
  chmodSync(TOOL_BIN_PATHS.bun!, 0o755)
  rmSync(tmpZip, { force: true })
}

/** Check whether ~/.cargo/config.toml has USTC mirror configured. */
function hasCargoUstcMirror(): boolean {
  const cargoConfig = join(homedir(), '.cargo', 'config.toml')
  if (!existsSync(cargoConfig))
    return false
  try {
    const content = readFileSync(cargoConfig, 'utf-8')
    return content.includes('[source.ustc]')
  }
  catch {
    return false
  }
}

/** Write USTC crates mirror config to ~/.cargo/config.toml. */
function ensureCargoUstcMirror(): void {
  const cargoDir = join(homedir(), '.cargo')
  const cargoConfig = join(cargoDir, 'config.toml')
  mkdirSync(cargoDir, { recursive: true })

  if (hasCargoUstcMirror())
    return

  const mirrorBlock = `
[source.ustc]
registry = "sparse+https://mirrors.ustc.edu.cn/crates.io-index/"

[source.crates-io]
replace-with = "ustc"
`
  let existing = ''
  if (existsSync(cargoConfig)) {
    try {
      existing = readFileSync(cargoConfig, 'utf-8')
    }
    catch {
      existing = ''
    }
  }
  writeFileSync(cargoConfig, existing + mirrorBlock, 'utf-8')
  consola.info('Wrote USTC cargo mirror config to ~/.cargo/config.toml')
}

/** Install fnm. Returns the install method actually used (brew/cargo/binary). */
export async function installFnm(ctx: CliContext): Promise<InstallMethod> {
  const { os } = detectPlatform()

  const brewCheck = run('which', ['brew'], { allowFail: true, verbose: ctx.verbose })
  if (brewCheck.exitCode === 0 && brewCheck.stdout.trim().length > 0) {
    consola.info('Installing fnm via brew')
    run('brew', ['install', 'fnm'], { timeout: BREW_TIMEOUT, verbose: ctx.verbose })
    return 'brew'
  }

  const cargoCheck = run('which', ['cargo'], { allowFail: true, verbose: ctx.verbose })
  if (cargoCheck.exitCode === 0 && cargoCheck.stdout.trim().length > 0) {
    consola.info('Installing fnm via cargo')
    ensureCargoUstcMirror()
    run('cargo', ['install', 'fnm'], { verbose: ctx.verbose })
    return 'cargo'
  }

  consola.info('Installing fnm via ghproxy binary download')
  const fnmBinDir = join(homedir(), '.fnm', 'bin')
  mkdirSync(fnmBinDir, { recursive: true })
  const tmpZip = join(homedir(), '.nlab-tmp', `fnm-${os}.zip`)
  const url = buildFnmGhproxyUrl(os)
  await downloadBinary(url, tmpZip)
  extractZip(tmpZip, fnmBinDir)
  rmSync(tmpZip, { force: true })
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
  run('corepack', ['prepare', 'pnpm@latest', '--activate'], { verbose: ctx.verbose })
}

/** Install nrm via bun -g and set npmmirror as default registry. */
export function installNrm(ctx: CliContext): void {
  const bunDetection = detectTool('bun', 'binary')
  if (!bunDetection.exists || bunDetection.method !== 'binary')
    throw new Error('bun not installed. Run \'nlab-node-env-init bun\' first.')

  run('bun', ['add', '-g', 'nrm'], { verbose: ctx.verbose })
  run('nrm', ['add', 'npmmirror', NPM_MIRROR], { allowFail: true, verbose: ctx.verbose })
  run('nrm', ['use', 'npmmirror'], { verbose: ctx.verbose })
}
