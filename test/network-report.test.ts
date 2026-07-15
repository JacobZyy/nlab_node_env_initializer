import type { NetworkProbeResult } from '../src/types'

import { stripVTControlCharacters } from 'node:util'

import { Chalk } from 'chalk'
import { describe, expect, it } from 'vitest'

import { buildNetworkProbeReport, formatNetworkProbeReport } from '../src/lib/network/report'
import { createTerminalTheme } from '../src/lib/terminal-theme'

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
    const plain = createTerminalTheme(new Chalk({ level: 0 }))
    const colored = formatNetworkProbeReport(report, createTerminalTheme(new Chalk({ level: 1 })))

    expect(formatNetworkProbeReport(report, plain)).toBe('network: ready\none: ok direct one.example.com 10ms')
    expect(colored).toContain('\u001B[')
    expect(stripVTControlCharacters(colored)).toBe('network: ready\none: ok direct one.example.com 10ms')
  })
})
