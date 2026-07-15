import type { ProbeCommandRunner } from '../src/lib/network/probe'

import { describe, expect, it, vi } from 'vitest'

import { probeNetworkTarget } from '../src/lib/network/probe'

const target = {
  id: 'github',
  url: 'https://github.com/',
  required: true,
  consumer: 'curl' as const
}

function runner(result: { stdout?: string, stderr?: string, exitCode: number }): ProbeCommandRunner {
  return vi.fn(() => ({ stdout: result.stdout ?? '', stderr: result.stderr ?? '', exitCode: result.exitCode }))
}

describe('probeNetworkTarget', () => {
  it('captures redirects, status, duration, and proxy usage', () => {
    const commandRunner = runner({
      stdout: '\n__NLAB_PROBE__206|https://objects.githubusercontent.com/file|0.125',
      exitCode: 0
    })
    const result = probeNetworkTarget(target, { HTTPS_PROXY: 'http://127.0.0.1:7890' }, commandRunner)

    expect(result).toMatchObject({ ok: true, statusCode: 206, finalHost: 'objects.githubusercontent.com', durationMs: 125, proxyUsed: true })
    expect(commandRunner).toHaveBeenCalledWith('curl', expect.arrayContaining(['--connect-timeout', '5', '--max-time', '12']), expect.objectContaining({ timeout: 15_000 }))
  })

  it.each([
    [6, 'dns'],
    [28, 'connect-timeout'],
    [60, 'tls'],
    [97, 'proxy'],
    [18, 'partial-download'],
    [1, 'unknown']
  ] as const)('classifies curl exit %s as %s', (exitCode, errorKind) => {
    const result = probeNetworkTarget(target, {}, runner({ stderr: 'curl failed', exitCode }))
    expect(result.errorKind).toBe(errorKind)
  })

  it('classifies non-success HTTP status without exposing URL error text', () => {
    const result = probeNetworkTarget(target, {}, runner({
      stdout: '\n__NLAB_PROBE__503|https://github.com/|0.2',
      exitCode: 0
    }))
    expect(result).toMatchObject({ ok: false, errorKind: 'http-status', error: 'HTTP 503' })
  })

  it('redacts URLs from curl errors', () => {
    const result = probeNetworkTarget(target, {}, runner({
      stderr: 'curl: failed https://user:secret@example.com/path?token=x',
      exitCode: 56
    }))
    expect(result.error).toBe('curl: failed [redacted-url]')
  })
})
