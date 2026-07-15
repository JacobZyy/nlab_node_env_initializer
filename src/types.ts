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
export type ToolName = 'bun' | 'fnm' | 'corepack' | 'nrm' | 'nvm' | 'node' | 'vp'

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

/** Run result from a child process */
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

/** Setup strategy selected explicitly by the user. */
export type SetupMode = 'conservative' | 'aggressive'

/** Startup and asset-gate network result. */
export type NetworkState = 'ready' | 'cached' | 'degraded' | 'blocked'

/** Corepack ownership state for one managed Node installation. */
export type CorepackState = 'missing' | 'installed-disabled' | 'active'

/** Ordered transaction phases. Conservative starts at prefetch; aggressive starts at backup. */
export type PlanPhase = 'prefetch' | 'backup' | 'detach' | 'install' | 'configure' | 'verify' | 'cleanup'

export type ProxyEnvKey
  = | 'HTTP_PROXY'
    | 'HTTPS_PROXY'
    | 'ALL_PROXY'
    | 'NO_PROXY'
    | 'http_proxy'
    | 'https_proxy'
    | 'all_proxy'
    | 'no_proxy'

export type AssetConsumer = 'curl' | 'npm' | 'corepack' | 'bun' | 'vite-plus'
export type AssetSource = 'node-mirror' | 'package-registry' | 'official-artifact'

export interface ToolchainPair {
  node: string
  pnpm: string
  legacy: boolean
}

export interface ProxySession {
  source: 'process-env' | 'prompt'
  env: Partial<Record<ProxyEnvKey, string>>
  redacted: Partial<Record<ProxyEnvKey, string>>
}

export interface PlatformSnapshot {
  os: NodeJS.Platform
  arch: NodeJS.Architecture
}

export interface PathEntry {
  path: string
  writable: boolean
}

export interface ShellSnapshot {
  shell: 'zsh' | 'bash' | 'fish' | 'unknown'
  rcFiles: string[]
  managedHook: boolean
}

export interface ManagerSnapshot {
  name: 'nvm' | 'fnm' | 'proto' | 'vite-plus'
  exists: boolean
  path?: string
  version?: string
  defaultVersion?: string
}

export interface NodeSnapshot {
  version: string
  path: string
  manager: ManagerSnapshot['name']
  pnpm?: ToolSnapshot
  corepack: CorepackState
}

export interface ToolSnapshot {
  name: string
  exists: boolean
  path?: string
  version?: string
  source?: string
}

export interface ProjectDeclarations {
  nvmrc?: string
  nodeVersion?: string
  packageManager?: string
  enginesNode?: string
  devEnginesRuntime?: string
  devEnginesPackageManager?: string
}

export interface NetworkSessionSnapshot {
  state: NetworkState
  proxyUsed: boolean
}

export type NetworkErrorKind
  = | 'dns'
    | 'connect-timeout'
    | 'tls'
    | 'proxy'
    | 'http-status'
    | 'partial-download'
    | 'unknown'

export interface NetworkProbeTarget {
  id: string
  url: string
  required: boolean
  consumer: 'curl'
}

export interface NetworkProbeResult {
  target: NetworkProbeTarget
  ok: boolean
  statusCode?: number
  finalHost?: string
  durationMs: number
  proxyUsed: boolean
  errorKind?: NetworkErrorKind
  error?: string
}

export interface NetworkProbeReport extends VersionedPayload {
  state: 'ready' | 'degraded' | 'blocked'
  results: NetworkProbeResult[]
}

export interface EnvironmentSnapshot {
  platform: PlatformSnapshot
  shells: ShellSnapshot[]
  pathEntries: PathEntry[]
  managers: ManagerSnapshot[]
  baselineNodes: NodeSnapshot[]
  tools: ToolSnapshot[]
  projectDeclarations: ProjectDeclarations
  network: NetworkSessionSnapshot
  environment?: {
    nvmDir?: string
    fnmDir?: string
    vitePlusHome?: string
    pnpmHome?: string
    npmGlobalPrefix?: string
    nodeMirror?: string
    packageRegistry?: string
    caFile?: string
  }
}

export interface IntegrityExpectation {
  algorithm: 'sha256' | 'sha512' | 'registry-integrity'
  value: string
}

export interface AssetRequirement {
  id: string
  required: boolean
  consumer: AssetConsumer
  source: AssetSource
  url: string
  packageSpec?: string
  integrity?: IntegrityExpectation
}

export interface AssetCacheEntry {
  assetId: string
  url: string
  path: string
  size: number
  integrity?: IntegrityExpectation
}

export interface PrefetchResult {
  state: NetworkState
  entries: AssetCacheEntry[]
  failedAssetIds: string[]
}

export interface PackageStageResult {
  assetId: string
  ok: boolean
  stageDir: string
  packageCount: number
  error?: string
}

export interface UserChoices {
  mode: SetupMode
  manager?: 'nvm' | 'fnm'
  nrmProvider?: 'bun' | 'node'
  cleanupOldEnv: boolean
}

export interface StepResult {
  ok: boolean
  message?: string
}

export interface ExecutionContext {
  env: Record<string, string | undefined>
  snapshot: EnvironmentSnapshot
  onStepStarted?: (stepId: string, description: string) => void
  onStepProgress?: (stepId: string, message: string) => void
  onStepCompleted?: (stepId: string, result: StepResult) => void
  onStepFailed?: (stepId: string, description: string, error: string) => void
  onRollbackStarted?: (stepId: string, description: string) => void
  onRollbackCompleted?: (stepId: string, result: StepResult) => void
  onGlobalPackageResult?: (result: GlobalPackageMigrationResult) => void
}

export interface PlanStep {
  id: string
  phase: PlanPhase
  description: string
  destructive: boolean
  execute: (ctx: ExecutionContext) => Promise<StepResult>
  rollback?: (ctx: ExecutionContext) => Promise<StepResult>
}

export interface ExpectedState {
  toolchains: ToolchainPair[]
  defaultNode?: string
}

export interface ExecutionPlan {
  mode: SetupMode
  snapshotId: string
  choices: UserChoices
  assets: AssetRequirement[]
  steps: PlanStep[]
  expected: ExpectedState
}

export interface ExecutedStep {
  id: string
  result: StepResult
}

export interface ExecutionOutcome {
  ok: boolean
  completed: ExecutedStep[]
  rolledBack: ExecutedStep[]
  failedStep?: string
  error?: string
}

export interface RunJournal extends VersionedPayload {
  runId: string
  snapshotId: string
  mode: SetupMode
  status: 'planned' | 'executing' | 'verified' | 'rollback-required' | 'rolled-back' | 'partial' | 'complete'
  completedStepIds: string[]
  backupDir?: string
  observedVersions?: AggressiveObservedVersions
  globalPackageResults?: GlobalPackageMigrationResult[]
  cleanupResult?: AggressiveCleanupResult
}

export interface ToolchainPairPlan extends ToolchainPair {
  installed: boolean
  pnpmProvider: 'corepack' | 'npm-global'
}

export interface ConservativePlanPreview {
  manager: 'nvm' | 'fnm'
  installManager: boolean
  defaultNode: string
  preserveDefault: boolean
  nrmProvider: 'bun' | 'node'
  pairs: ToolchainPairPlan[]
}

export type PackageSourceKind = 'registry' | 'git' | 'file' | 'workspace' | 'link' | 'unknown'

export interface GlobalPackageRecord {
  name: string
  version: string
  source: PackageSourceKind
  manager: 'npm' | 'nvm' | 'fnm' | 'bun'
  owner?: 'nvm' | 'fnm'
  nodeVersion?: string
  bins: string[]
}

export interface GlobalPackageOrigin {
  provider: GlobalPackageRecord['manager']
  owner?: 'nvm' | 'fnm'
  version: string
  source: PackageSourceKind
}

export interface GlobalPackageMigrationCandidate {
  name: string
  spec: string
  requestedVersion?: string
  required: boolean
  origins: GlobalPackageOrigin[]
  bins: string[]
}

export type GlobalPackageNotAttemptedReason = 'unreconstructable-spec' | 'version-not-selected'

export interface GlobalPackageMigrationResult {
  name: string
  spec?: string
  required: boolean
  origins: GlobalPackageOrigin[]
  status: 'installed' | 'failed' | 'not-attempted'
  installedVersion?: string
  reason?: GlobalPackageNotAttemptedReason
  error?: string
}

export interface MigrationManifest extends VersionedPayload {
  candidates: GlobalPackageMigrationCandidate[]
  notAttempted: GlobalPackageMigrationResult[]
}

export type LegacyReferenceKind = 'init' | 'use-exec' | 'absolute-node-path' | 'complex'

export interface LegacyReference {
  file: string
  line: number
  text: string
  kind: LegacyReferenceKind
  autoReplace: boolean
}

export type BinKind = 'node-script' | 'shell-script' | 'native' | 'unknown'

export interface AggressiveObservedVersions {
  vitePlus?: string
  node?: string
  pnpm?: string
  nrm?: string
}

export type ProjectDeclarationAction = 'create-symlink' | 'replace-file' | 'replace-symlink' | 'keep-symlink' | 'no-nvmrc'

export interface OldManagerCleanupTarget {
  manager: 'nvm' | 'fnm'
  kinds: Array<'launcher' | 'data'>
  path: string
}

export interface AggressiveCleanupResult {
  managerDeleted: OldManagerCleanupTarget[]
  managerFailed: Array<{ target: OldManagerCleanupTarget, error: string }>
  bunRemoved: string[]
  bunFailed: Array<{ package: string, error: string }>
}

export interface AggressiveRuntimeState {
  globalPackageResults: GlobalPackageMigrationResult[]
  cleanupResult?: AggressiveCleanupResult
}

export interface AggressivePlanPreview {
  defaultPolicy: 'upstream'
  manifest: MigrationManifest
  references: LegacyReference[]
  cleanupTargets: OldManagerCleanupTarget[]
  projectDeclarationAction: ProjectDeclarationAction
  pnpmHome?: string
  protoDetected: boolean
}

export interface VersionedPayload {
  schemaVersion: number
}
