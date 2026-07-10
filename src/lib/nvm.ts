import type { CliContext, GlobalPkg, MigrationPlan, NvmVersion } from '../types'
import type { FailureList } from './failure'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { consola } from 'consola'
import { NVM_EXCLUDE_PKGS } from '../constants'
import { which } from './detect'
import { run } from './run'

export function detectNvm(): { exists: boolean, dir?: string } {
  const dir = process.env.NVM_DIR ?? join(homedir(), '.nvm')
  if (!existsSync(dir))
    return { exists: false }
  const nodeVersionsDir = join(dir, 'versions', 'node')
  try {
    const entries = readdirSync(nodeVersionsDir, { withFileTypes: true })
    const hasSubDirs = entries.some(e => e.isDirectory())
    return { exists: hasSubDirs, dir }
  }
  catch {
    return { exists: false, dir }
  }
}

export function parseNpmLsJson(stdout: string | null | undefined): GlobalPkg[] {
  if (!stdout)
    return []
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  }
  catch {
    return []
  }
  if (!parsed || typeof parsed !== 'object')
    return []
  const deps = (parsed as Record<string, unknown>).dependencies
  if (!deps || typeof deps !== 'object')
    return []
  const result: GlobalPkg[] = []
  for (const [name, info] of Object.entries(deps as Record<string, unknown>)) {
    if (NVM_EXCLUDE_PKGS.has(name))
      continue
    if (!info || typeof info !== 'object')
      continue
    const version = (info as Record<string, unknown>).version
    if (typeof version !== 'string')
      continue
    result.push({ name, version })
  }
  return result
}

export function readDefaultVersion(nvmDir: string): string | undefined {
  try {
    const content = readFileSync(join(nvmDir, 'alias', 'default'), 'utf-8')
    return content.trim()
  }
  catch {
    return undefined
  }
}

export function buildMigrationPlan(versions: NvmVersion[]): MigrationPlan {
  const totalPackages = versions.reduce((sum, v) => sum + v.globalPackages.length, 0)
  const estimatedSeconds = versions.length * 10 + totalPackages * 5
  const defaultVersion = versions.find(v => v.isDefault)?.version
    ?? versions[0]?.version
    ?? ''
  return { versions, defaultVersion, totalPackages, estimatedSeconds }
}

export function enumerateNvmVersions(nvmDir: string, ctx?: CliContext): NvmVersion[] {
  const nodeVersionsDir = join(nvmDir, 'versions', 'node')
  if (!existsSync(nodeVersionsDir))
    return []
  const entries = readdirSync(nodeVersionsDir, { withFileTypes: true })
  const defaultRaw = readDefaultVersion(nvmDir)
  const defaultNorm = defaultRaw ? normalizeVersion(defaultRaw) : null
  const versions: NvmVersion[] = []
  for (const entry of entries) {
    if (!entry.isDirectory())
      continue
    const version = entry.name
    const versionPath = join(nodeVersionsDir, version)
    const npmBin = join(versionPath, 'bin', 'npm')
    let globalPackages: GlobalPkg[] = []
    try {
      // Prepend this version's bin dir so npm uses the matching node,
      // not whatever node happens to be in PATH (else npm lists the wrong prefix).
      const versionBinDir = join(versionPath, 'bin')
      const env = { ...process.env, PATH: `${versionBinDir}:${process.env.PATH ?? ''}` }
      const result = run(npmBin, ['ls', '-g', '--depth=0', '--json'], { verbose: ctx?.verbose, allowFail: true, env })
      globalPackages = parseNpmLsJson(result.stdout)
    }
    catch {
      consola.warn(`Failed to list global packages for ${version}`)
    }
    versions.push({
      version,
      path: versionPath,
      globalPackages,
      isDefault: defaultNorm !== null && normalizeVersion(version) === defaultNorm,
    })
  }
  return versions.sort((a, b) => compareVersions(a.version, b.version))
}

export function executeMigration(plan: MigrationPlan, failures: FailureList, ctx?: CliContext): void {
  const fnmBin = which('fnm')
  if (!fnmBin)
    throw new Error('fnm binary not found. Run \'nlab-node-env-init fnm\' first.')

  for (const version of plan.versions) {
    try {
      run(fnmBin, ['install', version.version], { verbose: ctx?.verbose, stream: true })
    }
    catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      failures.add({
        step: `install node ${version.version}`,
        target: version.version,
        error: msg,
        critical: true,
      })
      continue
    }
    for (const pkg of version.globalPackages) {
      const result = run(
        fnmBin,
        ['exec', `--using=${version.version}`, 'npm', 'i', '-g', `${pkg.name}@${pkg.version}`],
        { verbose: ctx?.verbose, allowFail: true, stream: true },
      )
      if (result.exitCode !== 0) {
        failures.add({
          step: `migrate ${pkg.name}@${pkg.version}@${version.version}`,
          target: `${pkg.name}@${pkg.version}`,
          error: result.stderr,
          recoverCmd: `fnm exec --using=${version.version} npm i -g ${pkg.name}@${pkg.version}`,
          critical: false,
        })
      }
    }
  }
  const defResult = run(fnmBin, ['default', plan.defaultVersion], { verbose: ctx?.verbose, allowFail: true, stream: true })
  if (defResult.exitCode !== 0) {
    failures.add({
      step: `set fnm default ${plan.defaultVersion}`,
      target: plan.defaultVersion,
      error: defResult.stderr,
      recoverCmd: `fnm default ${plan.defaultVersion}`,
      critical: false,
    })
  }
}

function normalizeVersion(v: string): string {
  return v.replace(/^v/, '')
}

function compareVersions(a: string, b: string): number {
  const pa = normalizeVersion(a).split('.').map(Number)
  const pb = normalizeVersion(b).split('.').map(Number)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0
    const vb = pb[i] ?? 0
    if (va !== vb)
      return va - vb
  }
  return 0
}
