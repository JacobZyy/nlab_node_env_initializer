import type { ToolchainPair, VersionedPayload } from '../types'

const EXACT_SEMVER_RE = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/

export class ManifestError extends Error {
  override name = 'ManifestError'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readExactVersion(value: unknown, field: string): string {
  if (typeof value !== 'string' || !EXACT_SEMVER_RE.test(value))
    throw new ManifestError(`${field} must be an exact SemVer`)
  return value
}

function readLegacy(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean')
    throw new ManifestError(`${field} must be a boolean`)
  return value
}

export function decodeToolchainManifest(input: unknown): ToolchainPair[] {
  if (!Array.isArray(input) || input.length === 0)
    throw new ManifestError('toolchain manifest must be a non-empty array')

  const nodes = new Set<string>()
  return input.map((value, index) => {
    if (!isRecord(value))
      throw new ManifestError(`toolchain[${index}] must be an object`)

    const node = readExactVersion(value.node, `toolchain[${index}].node`)
    const pnpm = readExactVersion(value.pnpm, `toolchain[${index}].pnpm`)
    const legacy = readLegacy(value.legacy, `toolchain[${index}].legacy`)

    if (nodes.has(node))
      throw new ManifestError(`duplicate Node version: ${node}`)
    nodes.add(node)

    const nodeMajor = Number(node.slice(0, node.indexOf('.')))
    if (legacy !== (nodeMajor < 18))
      throw new ManifestError(`legacy flag does not match Node ${node}`)

    return { node, pnpm, legacy }
  })
}

export function decodeVersionedPayload(input: unknown, expectedVersion: number): VersionedPayload {
  if (!isRecord(input) || !Number.isInteger(input.schemaVersion))
    throw new ManifestError('schemaVersion must be an integer')
  if (input.schemaVersion !== expectedVersion)
    throw new ManifestError(`unsupported schemaVersion: ${String(input.schemaVersion)}`)
  return { schemaVersion: expectedVersion }
}
