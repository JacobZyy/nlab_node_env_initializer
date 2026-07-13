import type { NetworkProbeReport, NetworkProbeResult } from '../../types'

import { REPORT_SCHEMA_VERSION } from '../../constants'

function getReportState(results: readonly NetworkProbeResult[]): NetworkProbeReport['state'] {
  if (results.some(result => !result.ok && result.target.required))
    return 'blocked'
  if (results.some(result => !result.ok))
    return 'degraded'
  return 'ready'
}

export function buildNetworkProbeReport(results: NetworkProbeResult[]): NetworkProbeReport {
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    state: getReportState(results),
    results
  }
}

export function formatNetworkProbeReport(report: NetworkProbeReport): string {
  const lines = report.results.map((result) => {
    const status = result.ok ? 'ok' : `failed:${result.errorKind ?? 'unknown'}`
    const route = result.proxyUsed ? 'proxy' : 'direct'
    const host = result.finalHost ?? 'unknown-host'
    return `${result.target.id}: ${status} ${route} ${host} ${String(result.durationMs)}ms`
  })
  return [`network: ${report.state}`, ...lines].join('\n')
}
