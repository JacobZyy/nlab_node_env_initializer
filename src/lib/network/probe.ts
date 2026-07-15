import type {
  NetworkErrorKind,
  NetworkProbeResult,
  NetworkProbeTarget,
  ProxyEnvKey,
  RunOptions,
  RunResult
} from '../../types'

import { run } from '../run'

const WRITE_OUT_MARKER = '__NLAB_PROBE__'
const WRITE_OUT_FORMAT = `\n${WRITE_OUT_MARKER}%{http_code}|%{url_effective}|%{time_total}`

export type ProbeCommandRunner = (cmd: string, args: string[], opts: RunOptions) => RunResult

function classifyCurlFailure(exitCode: number, stderr: string): NetworkErrorKind {
  if (exitCode === 5 || exitCode === 6)
    return 'dns'
  if (exitCode === 7 || exitCode === 28)
    return 'connect-timeout'
  if ([35, 51, 53, 58, 59, 60, 64, 66, 77, 80, 82, 83, 90, 91].includes(exitCode))
    return 'tls'
  if ([56, 97].includes(exitCode) || /proxy/i.test(stderr))
    return 'proxy'
  if (exitCode === 18)
    return 'partial-download'
  return 'unknown'
}

function hasProxyEnv(env: Record<string, string | undefined>): boolean {
  const keys: ProxyEnvKey[] = ['HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy', 'HTTP_PROXY', 'http_proxy']
  return keys.some(key => Boolean(env[key]))
}

function readProbeMetadata(stdout: string): { statusCode?: number, finalHost?: string, durationMs: number } {
  const markerIndex = stdout.lastIndexOf(WRITE_OUT_MARKER)
  if (markerIndex < 0)
    return { durationMs: 0 }

  const [statusText, finalUrl = '', durationText = '0'] = stdout.slice(markerIndex + WRITE_OUT_MARKER.length).trim().split('|')
  const statusCode = Number(statusText)
  const durationMs = Math.round(Number(durationText) * 1000)
  let finalHost: string | undefined
  try {
    finalHost = new URL(finalUrl).host
  }
  catch {
    finalHost = undefined
  }
  return {
    statusCode: Number.isInteger(statusCode) ? statusCode : undefined,
    finalHost,
    durationMs: Number.isFinite(durationMs) ? durationMs : 0
  }
}

function sanitizeCurlError(stderr: string): string {
  return stderr.trim().split('\n').at(-1)?.replace(/https?:\/\/\S+/g, '[redacted-url]') ?? 'curl failed'
}

export function probeNetworkTarget(
  target: NetworkProbeTarget,
  env: Record<string, string | undefined>,
  runner: ProbeCommandRunner = run
): NetworkProbeResult {
  const result = runner('curl', [
    '--silent',
    '--show-error',
    '--location',
    '--range',
    '0-0',
    '--connect-timeout',
    '5',
    '--max-time',
    '12',
    '--output',
    '/dev/null',
    '--write-out',
    WRITE_OUT_FORMAT,
    target.url
  ], { allowFail: true, env, timeout: 15_000 })

  const metadata = readProbeMetadata(result.stdout)
  const httpOk = metadata.statusCode !== undefined && metadata.statusCode >= 200 && metadata.statusCode < 400
  if (result.exitCode === 0 && httpOk) {
    return {
      target,
      ok: true,
      ...metadata,
      proxyUsed: hasProxyEnv(env)
    }
  }

  return {
    target,
    ok: false,
    ...metadata,
    proxyUsed: hasProxyEnv(env),
    errorKind: result.exitCode === 0 ? 'http-status' : classifyCurlFailure(result.exitCode, result.stderr),
    error: result.exitCode === 0 ? `HTTP ${String(metadata.statusCode ?? 'unknown')}` : sanitizeCurlError(result.stderr)
  }
}

/* eslint-disable nlab/nested_complexity -- Thin batch wrapper over validated single-target probe. */
export function probeNetworkTargets(
  targets: readonly NetworkProbeTarget[],
  env: Record<string, string | undefined>,
  runner: ProbeCommandRunner = run
): NetworkProbeResult[] {
  return targets.map(target => probeNetworkTarget(target, env, runner))
}
/* eslint-enable nlab/nested_complexity */
