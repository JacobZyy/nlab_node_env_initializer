import type { ManagerAdapter } from './managers/adapter'

import { NRM_REGISTRIES } from '../constants'

export interface NrmSourceState {
  sources: Record<string, string>
  current?: string
}

export function parseNrmList(output: string): NrmSourceState {
  const sources: Record<string, string> = {}
  let current: string | undefined
  output.split('\n').forEach((line) => {
    const match = /^(\*)? ?([\w.-]+)\s+-+\s+(https?:\/\/\S+)$/.exec(line.trim())
    if (!match?.[2] || !match[3])
      return
    sources[match[2]] = normalizeRegistryUrl(match[3])
    if (match[1])
      current = match[2]
  })
  return { sources, current }
}

function normalizeRegistryUrl(value: string): string {
  return `${value.replace(/\/+$/, '')}/`
}

export function decodeNrmSources(value: unknown): NrmSourceState {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('invalid nrm source payload')
  const root = value as Record<string, unknown>
  const rawSources = typeof root.sources === 'object' && root.sources !== null && !Array.isArray(root.sources)
    ? root.sources as Record<string, unknown>
    : root
  const sources = Object.fromEntries(Object.entries(rawSources).flatMap(([name, url]) => typeof url === 'string' ? [[name, normalizeRegistryUrl(url)]] : []))
  return { sources, current: typeof root.current === 'string' ? root.current : undefined }
}

export function missingManagedSources(state: NrmSourceState): Array<{ name: 'zz' | 'taobao', url: string }> {
  return NRM_REGISTRIES
    .filter((source): source is { name: 'zz' | 'taobao', url: string } => source.name === 'zz' || source.name === 'taobao')
    .filter(source => state.sources[source.name] !== normalizeRegistryUrl(source.url))
}

export function configureNrmSources(input: {
  adapter: ManagerAdapter
  nodeVersion: string
  state: NrmSourceState
  firstInstall: boolean
}): void {
  missingManagedSources(input.state).forEach((source) => {
    if (input.state.sources[source.name]) {
      const removed = input.adapter.exec(input.nodeVersion, 'nrm', ['del', source.name])
      if (removed.exitCode !== 0)
        throw new Error(`nrm del ${source.name} failed`)
    }
    const result = input.adapter.exec(input.nodeVersion, 'nrm', ['add', source.name, source.url])
    if (result.exitCode !== 0)
      throw new Error(`nrm add ${source.name} failed`)
  })
  // Existing current registry is user state and must survive source repair.
  if (input.state.current) {
    const restored = input.adapter.exec(input.nodeVersion, 'nrm', ['use', input.state.current])
    if (restored.exitCode !== 0)
      throw new Error(`nrm use ${input.state.current} failed`)
  }
  // A fresh install prefers zz, but current selection is not a readiness gate.
  else if (input.firstInstall) {
    input.adapter.exec(input.nodeVersion, 'nrm', ['use', 'zz'])
  }
}
