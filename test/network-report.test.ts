import type { NetworkProbeResult } from '../src/types'

import { describe, expect, it } from 'vitest'

import { buildNetworkProbeReport, formatNetworkProbeReport } from '../src/lib/network/report'

function result(id: string, ok: boolean, required = true): NetworkProbeResult {
  return {
    target: { id, url: `https://${id}.example.com`, required, consumer: 'curl' },
    ok,
    durationMs: 10,
    proxyUsed: false,
    ...(ok ? { statusCode: 200, finalHost: `${id}.example.com` } : { errorKind: 'tls', error: 'TLS failed' })
  }
}

describe('network report', () => {
  it('is ready when every target succeeds', () => {
    expect(buildNetworkProbeReport([result('one', true)]).state).toBe('ready')
  })

  it('is degraded only for optional failures', () => {
    expect(buildNetworkProbeReport([result('one', true), result('optional', false, false)]).state).toBe('degraded')
  })

  it('is blocked for any required failure', () => {
    expect(buildNetworkProbeReport([result('one', false)])).toMatchObject({ schemaVersion: 1, state: 'blocked' })
  })

  it('formats stable human-readable output', () => {
    const report = buildNetworkProbeReport([result('one', true)])
    expect(formatNetworkProbeReport(report)).toBe('network: ready\none: ok direct one.example.com 10ms')
  })
})
