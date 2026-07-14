import type { AssetRequirement, EnvironmentSnapshot, GlobalPackageRecord, ToolchainPair, UserChoices } from '../../types'

import {
  FNM_ASSETS,
  FNM_VERSION,
  LEGACY_NRM_VERSION,
  NODE_MIRROR_BASE_URL,
  PACKAGE_REGISTRY_URL,
  TOOLCHAIN_MATRIX,
  VITE_PLUS_ASSETS,
  VITE_PLUS_BOOTSTRAP_PNPM_VERSION,
  VITE_PLUS_VERSION
} from '../../constants'

export class AssetPlanError extends Error {
  override name = 'AssetPlanError'
}

type SupportedPlatform = keyof typeof FNM_ASSETS & keyof typeof VITE_PLUS_ASSETS

function platformKey(snapshot: EnvironmentSnapshot): SupportedPlatform {
  const key = `${snapshot.platform.os}-${snapshot.platform.arch}`
  if (key in FNM_ASSETS)
    return key as SupportedPlatform
  throw new AssetPlanError(`unsupported platform: ${key}`)
}

function nodePlatform(snapshot: EnvironmentSnapshot, version: string): string {
  if (snapshot.platform.os === 'darwin' && snapshot.platform.arch === 'arm64' && version.startsWith('14.'))
    return 'darwin-x64'
  if (snapshot.platform.os === 'darwin')
    return `darwin-${snapshot.platform.arch}`
  return `linux-${snapshot.platform.arch}`
}

function nodeAssets(snapshot: EnvironmentSnapshot, pair: ToolchainPair): AssetRequirement[] {
  const file = `node-v${pair.node}-${nodePlatform(snapshot, pair.node)}.tar.xz`
  const baseUrl = `${NODE_MIRROR_BASE_URL}v${pair.node}/`
  return [
    { id: `node-${pair.node}-checksums`, required: true, consumer: 'curl', source: 'node-mirror', url: `${baseUrl}SHASUMS256.txt` },
    { id: `node-${pair.node}-archive`, required: true, consumer: 'curl', source: 'node-mirror', url: `${baseUrl}${file}` }
  ]
}

function pnpmAsset(version: string, consumer: 'npm' | 'corepack' | 'vite-plus'): AssetRequirement {
  return {
    id: consumer === 'npm' ? `pnpm-${version}` : `pnpm-${version}-${consumer}`,
    required: true,
    consumer,
    source: 'package-registry',
    url: `${PACKAGE_REGISTRY_URL}pnpm/-/pnpm-${version}.tgz`,
    packageSpec: consumer === 'npm' ? `pnpm@${version}` : undefined
  }
}

function pnpmAssets(snapshot: EnvironmentSnapshot, choices: UserChoices, matrix: readonly ToolchainPair[]): AssetRequirement[] {
  if (choices.mode === 'aggressive') {
    return [
      ...[...new Set(matrix.map(pair => pair.pnpm))].map(version => pnpmAsset(version, 'vite-plus')),
      {
        id: 'pnpm-latest-vite-plus',
        required: true,
        consumer: 'vite-plus',
        source: 'package-registry',
        url: `${PACKAGE_REGISTRY_URL}pnpm/latest`,
        packageSpec: 'pnpm@latest'
      }
    ]
  }
  const manager = conservativeManager(snapshot, choices)
  const consumers = matrix.map((pair) => {
    const installed = snapshot.baselineNodes.find(node => (!manager || node.manager === manager) && node.version === pair.node)
    return { version: pair.pnpm, consumer: installed?.corepack === 'active' ? 'corepack' as const : 'npm' as const }
  })
  return consumers.filter((item, index) => consumers.findIndex(candidate => candidate.version === item.version && candidate.consumer === item.consumer) === index)
    .map(item => pnpmAsset(item.version, item.consumer))
}

function nrmAsset(snapshot: EnvironmentSnapshot, choices: UserChoices): AssetRequirement {
  const hasBun = snapshot.tools.some(tool => tool.name === 'bun' && tool.exists)
  const consumer = choices.nrmProvider === 'bun' && hasBun ? 'bun' as const : 'npm' as const
  return {
    id: `nrm-${LEGACY_NRM_VERSION}-${consumer}`,
    required: true,
    consumer,
    source: 'package-registry',
    url: `${PACKAGE_REGISTRY_URL}nrm/-/nrm-${LEGACY_NRM_VERSION}.tgz`,
    packageSpec: `nrm@${LEGACY_NRM_VERSION}`
  }
}

function fnmAsset(snapshot: EnvironmentSnapshot): AssetRequirement {
  const asset = FNM_ASSETS[platformKey(snapshot)]
  return {
    id: `fnm-${FNM_VERSION}`,
    required: true,
    consumer: 'curl',
    source: 'official-artifact',
    url: `https://github.com/Schniz/fnm/releases/download/v${FNM_VERSION}/${asset.name}`,
    integrity: { algorithm: 'sha256', value: asset.sha256 }
  }
}

function vitePlusCliAsset(release: typeof VITE_PLUS_ASSETS[SupportedPlatform]): AssetRequirement {
  const packageName = `vite-plus-cli-${release.suffix}`
  return {
    id: `vite-plus-cli-${release.suffix}-${VITE_PLUS_VERSION}`,
    required: true,
    consumer: 'curl',
    source: 'package-registry',
    url: `${PACKAGE_REGISTRY_URL}@voidzero-dev/${packageName}/-/${packageName}-${VITE_PLUS_VERSION}.tgz`,
    integrity: { algorithm: 'sha256', value: release.sha256 }
  }
}

function vitePlusAssets(snapshot: EnvironmentSnapshot): AssetRequirement[] {
  const key = platformKey(snapshot)
  const release = VITE_PLUS_ASSETS[key]
  return [
    vitePlusCliAsset(release),
    ...(key === 'darwin-arm64' ? [vitePlusCliAsset(VITE_PLUS_ASSETS['darwin-x64'])] : []),
    {
      id: `vite-plus-package-${VITE_PLUS_VERSION}`,
      required: true,
      consumer: 'vite-plus',
      source: 'package-registry',
      url: `${PACKAGE_REGISTRY_URL}vite-plus/-/vite-plus-${VITE_PLUS_VERSION}.tgz`,
      packageSpec: `vite-plus@${VITE_PLUS_VERSION}`
    },
    {
      id: `vite-plus-bootstrap-pnpm-${VITE_PLUS_BOOTSTRAP_PNPM_VERSION}`,
      required: true,
      consumer: 'vite-plus',
      source: 'package-registry',
      url: `${PACKAGE_REGISTRY_URL}pnpm/-/pnpm-${VITE_PLUS_BOOTSTRAP_PNPM_VERSION}.tgz`,
      packageSpec: `pnpm@${VITE_PLUS_BOOTSTRAP_PNPM_VERSION}`
    }
  ]
}

function conservativeManager(snapshot: EnvironmentSnapshot, choices: UserChoices): 'nvm' | 'fnm' | undefined {
  if (choices.manager)
    return choices.manager
  const existing = snapshot.managers.filter(manager => manager.exists && (manager.name === 'nvm' || manager.name === 'fnm'))
  return existing.length === 1 ? existing[0]!.name as 'nvm' | 'fnm' : undefined
}

function missingPairs(snapshot: EnvironmentSnapshot, matrix: readonly ToolchainPair[], manager?: 'nvm' | 'fnm'): ToolchainPair[] {
  const installed = new Set(snapshot.baselineNodes.filter(node => !manager || node.manager === manager).map(node => node.version))
  return matrix.filter(pair => !installed.has(pair.node))
}

function needsFnm(snapshot: EnvironmentSnapshot, choices: UserChoices): boolean {
  if (choices.mode !== 'conservative')
    return false
  return !snapshot.managers.some(manager => manager.exists && (manager.name === 'nvm' || manager.name === 'fnm'))
}

// Consumer-specific asset planning converges at this composition boundary.
// eslint-disable-next-line nlab/nested_complexity
export function buildAssetRequirements(
  snapshot: EnvironmentSnapshot,
  choices: UserChoices,
  options: { currentNode?: string, matrix?: readonly ToolchainPair[], migrationPackages?: readonly GlobalPackageRecord[] } = {}
): AssetRequirement[] {
  const matrix = options.matrix ?? TOOLCHAIN_MATRIX
  // Existing nvm/fnm Nodes cannot satisfy a Vite+ installation plan.
  const pairs = choices.mode === 'aggressive' ? [...matrix] : missingPairs(snapshot, matrix, conservativeManager(snapshot, choices))
  const nodeRequirements = pairs.flatMap(pair => nodeAssets(snapshot, pair))
  const requirements = [
    ...(needsFnm(snapshot, choices) ? [fnmAsset(snapshot)] : []),
    ...(choices.mode === 'aggressive' ? vitePlusAssets(snapshot) : []),
    ...nodeRequirements,
    ...pnpmAssets(snapshot, choices, matrix),
    ...(choices.mode === 'conservative' ? [nrmAsset(snapshot, choices)] : [])
  ]

  if (choices.mode === 'aggressive') {
    if (!options.currentNode)
      throw new AssetPlanError('aggressive plan requires an exact Current Node version')
    requirements.push(...nodeAssets(snapshot, { node: options.currentNode, pnpm: matrix.at(-1)?.pnpm ?? '10.12.4', legacy: false }))
    requirements.push(...(options.migrationPackages ?? []).map(pkg => ({
      id: `global-${pkg.name.replace(/[^a-z0-9.-]+/gi, '-')}-${pkg.version}`,
      required: true,
      consumer: choices.globalProvider === 'bun' ? 'bun' as const : 'vite-plus' as const,
      source: 'package-registry' as const,
      url: `${PACKAGE_REGISTRY_URL}${encodeURIComponent(pkg.name)}`,
      packageSpec: `${pkg.name}@${pkg.version}`
    })))
  }

  const ids = new Set<string>()
  return requirements.filter((asset) => {
    if (ids.has(asset.id))
      return false
    ids.add(asset.id)
    return true
  })
}
