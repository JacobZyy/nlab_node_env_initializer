import type { DetectionResult, InstallMethod, ToolName } from '../types'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { TOOL_BIN_PATHS } from '../constants'
import { run } from './run'

/**
 * Locate a tool binary. Tries `which`, then falls back to known install paths
 *  (so tools we installed earlier but aren't yet in $PATH are still detected).
 */
export function which(tool: string): string | null {
  const result = run('which', [tool], { allowFail: true })
  if (result.exitCode === 0) {
    const trimmed = result.stdout.trim()
    if (trimmed.length > 0)
      return trimmed
  }
  const knownPath = TOOL_BIN_PATHS[tool]
  if (knownPath && existsSync(knownPath))
    return knownPath
  return null
}

/** Infer install method from a tool binary path. */
export function inferMethodFromPath(toolPath: string, tool: ToolName): InstallMethod {
  if (toolPath.includes('/homebrew/') || toolPath.includes('/opt/homebrew/'))
    return 'brew'

  if (toolPath.includes('/.cargo/bin/'))
    return 'cargo'

  if (tool === 'bun' && toolPath.endsWith('/.bun/bin/bun'))
    return 'binary'

  if (toolPath.includes('/.bun/bin/'))
    return 'bun-global'

  if (tool === 'fnm' && toolPath.includes('/.fnm/'))
    return 'binary'

  if (/\/versions\/node\/v[\d.]+\/bin\//.test(toolPath))
    return 'node-bundled'

  if (toolPath.includes('/lib/node_modules/') || toolPath.includes('/npm-global/'))
    return 'npm-global'

  return 'npm-global'
}

/** Run `<binPath> --version` and extract a semver string. Returns undefined if not found. */
export function getVersion(binPath: string): string | undefined {
  const result = run(binPath, ['--version'], { allowFail: true })
  if (result.exitCode !== 0)
    return undefined
  const match = result.stdout.match(/(\d+\.\d+\.\d+)/)
  return match?.[1]
}

/** Detect a tool: locate binary, infer method, compute needsReplace vs preferred. */
export function detectTool(tool: ToolName, preferred: InstallMethod): DetectionResult {
  const binPath = which(tool)
  if (!binPath) {
    return {
      tool,
      exists: false,
      preferred,
      needsReplace: false,
    }
  }
  const method = inferMethodFromPath(binPath, tool)
  const version = getVersion(binPath)
  return {
    tool,
    exists: true,
    method,
    path: binPath,
    version,
    preferred,
    needsReplace: method !== preferred,
  }
}

/** Detect nvm presence. Exists if dir has at least one version under versions/node/. */
export function detectNvm(): { exists: boolean, dir?: string } {
  const dir = process.env.NVM_DIR || join(homedir(), '.nvm')
  if (!existsSync(dir))
    return { exists: false }

  const versionsDir = join(dir, 'versions', 'node')
  if (!existsSync(versionsDir))
    return { exists: false }

  try {
    const entries = readdirSync(versionsDir, { withFileTypes: true })
    const hasVersion = entries.some(e => e.isDirectory() && e.name.startsWith('v'))
    return { exists: hasVersion, dir: hasVersion ? dir : undefined }
  }
  catch {
    return { exists: false }
  }
}

/** Detect node binary and its source (fnm-managed, nvm-managed, or other). */
export function detectNode(): DetectionResult {
  const preferred: InstallMethod = 'binary'
  const binPath = which('node')
  if (!binPath) {
    return {
      tool: 'node',
      exists: false,
      preferred,
      needsReplace: false,
    }
  }

  let method: InstallMethod
  if (binPath.includes('/.fnm/')) {
    method = 'binary'
  }
  else {
    const nvm = detectNvm()
    if (nvm.dir && binPath.includes(nvm.dir))
      method = 'nvm'
    else
      method = inferMethodFromPath(binPath, 'node')
  }

  const version = getVersion(binPath)
  return {
    tool: 'node',
    exists: true,
    method,
    path: binPath,
    version,
    preferred,
    needsReplace: method !== preferred,
  }
}
