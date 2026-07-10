/** Install method detected for a tool */
export type InstallMethod
  = | 'brew'
    | 'cargo'
    | 'npm-global'
    | 'bun-global'
    | 'binary'
    | 'node-bundled'
    | 'nvm'

/** Tools this CLI manages */
export type ToolName = 'bun' | 'fnm' | 'corepack' | 'nrm' | 'nvm' | 'node'

/** Single tool detection result */
export interface DetectionResult {
  tool: ToolName
  exists: boolean
  method?: InstallMethod
  path?: string
  version?: string
  preferred: InstallMethod
  needsReplace: boolean
}

/** Global package (nvm/fnm common) */
export interface GlobalPkg {
  name: string
  version: string
}

/** nvm single version snapshot */
export interface NvmVersion {
  version: string
  path: string
  globalPackages: GlobalPkg[]
  isDefault: boolean
}

/** Migration plan (fnm subcommand) */
export interface MigrationPlan {
  versions: NvmVersion[]
  defaultVersion: string
  totalPackages: number
  estimatedSeconds: number
}

/** Failure list entry */
export interface FailureEntry {
  step: string
  target: string
  error: string
  recoverCmd?: string
  critical: boolean
}

/** Subcommand unified return */
export interface CommandResult {
  ok: boolean
  completed: string[]
  failures: FailureEntry[]
}

/** CLI context shared across subcommands */
export interface CliContext {
  yes: boolean
  registry?: string
  verbose: boolean
  /** Force reinstall even if tool already detected */
  force?: boolean
}

/** Run result from spawnSync */
export interface RunResult {
  stdout: string
  stderr: string
  exitCode: number
}

/** Run options */
export interface RunOptions {
  cwd?: string
  env?: Record<string, string | undefined>
  verbose?: boolean
  timeout?: number
  /** Allow non-zero exit without throwing (caller checks exitCode) */
  allowFail?: boolean
  /** Stream subprocess stdout/stderr directly to terminal (real-time, unbuffered) */
  stream?: boolean
}
