import type { NetworkProbeReport, NetworkProbeResult } from '../../types'
import type { TerminalTheme } from '../terminal-theme'

import { REPORT_SCHEMA_VERSION } from '../../constants'
import { terminalTheme } from '../terminal-theme'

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

function formatReportState(state: NetworkProbeReport['state'], theme: TerminalTheme): string {
  if (state === 'ready')
    return theme.success(state)
  if (state === 'degraded')
    return theme.warning(state)
  return theme.error(state)
}

export function formatNetworkProbeReport(report: NetworkProbeReport, theme: TerminalTheme = terminalTheme): string {
  const lines = report.results.map((result) => {
    const status = result.ok ? theme.success('ok') : theme.error(`failed:${result.errorKind ?? 'unknown'}`)
    const route = result.proxyUsed ? 'proxy' : 'direct'
    const host = result.finalHost ?? 'unknown-host'
    return `${theme.accent(result.target.id)}: ${status} ${theme.muted(route)} ${theme.path(host)} ${theme.muted(`${String(result.durationMs)}ms`)}`
  })
  return [`${theme.heading('network')}: ${formatReportState(report.state, theme)}`, ...lines].join('\n')
}
