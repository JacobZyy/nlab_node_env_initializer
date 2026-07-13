import { describe, expect, it } from 'vitest'

import { parseProxyAssignments, ProxyInputError, redactProxyValue } from '../src/lib/network/proxy'

describe('parseProxyAssignments', () => {
  it('parses export, plain, multiline, and semicolon assignments', () => {
    const session = parseProxyAssignments([
      'export HTTP_PROXY=http://127.0.0.1:7890',
      'HTTPS_PROXY="http://127.0.0.1:7890"; NO_PROXY=localhost,127.0.0.1'
    ].join('\n'))

    expect(session.env.HTTP_PROXY).toBe('http://127.0.0.1:7890')
    expect(session.env.http_proxy).toBe('http://127.0.0.1:7890')
    expect(session.env.https_proxy).toBe('http://127.0.0.1:7890')
    expect(session.env.no_proxy).toBe('localhost,127.0.0.1')
  })

  it('accepts authenticated, IPv6, and socks proxy URLs', () => {
    const session = parseProxyAssignments('ALL_PROXY=socks5://user:secret@[::1]:7890')
    expect(session.env.ALL_PROXY).toBe('socks5://user:secret@[::1]:7890')
    expect(session.redacted.ALL_PROXY).toBe('socks5://***:***@[::1]:7890')
  })

  it.each([
    'HTTP_PROXY=$(touch /tmp/pwned)',
    'HTTP_PROXY=`touch /tmp/pwned`',
    'HTTP_PROXY=http://127.0.0.1:7890 | sh',
    'HTTP_PROXY=http://127.0.0.1:7890 > /tmp/out',
    'HTTP_PROXY=http://127.0.0.1:7890; PATH=/tmp',
    'HTTP_PROXY=ftp://127.0.0.1:21',
    'HTTP_PROXY=http://127.0.0.1',
    'HTTP_PROXY=http://127.0.0.1:7890/path',
    'NO_PROXY=localhost, 127.0.0.1'
  ])('rejects unsafe or invalid input: %s', (input) => {
    expect(() => parseProxyAssignments(input)).toThrow(ProxyInputError)
  })

  it('rejects the whole input when one assignment is invalid', () => {
    expect(() => parseProxyAssignments('HTTP_PROXY=http://127.0.0.1:7890; TOKEN=secret')).toThrow('unknown proxy key')
  })

  it('rejects conflicting duplicate keys across aliases', () => {
    expect(() => parseProxyAssignments('HTTP_PROXY=http://127.0.0.1:7890; http_proxy=http://127.0.0.1:7891'))
      .toThrow('conflicting duplicate proxy key')
  })

  it('accepts identical duplicate aliases', () => {
    const session = parseProxyAssignments('HTTP_PROXY=http://127.0.0.1:7890; http_proxy=http://127.0.0.1:7890')
    expect(session.env.HTTP_PROXY).toBe('http://127.0.0.1:7890')
  })
})

describe('redactProxyValue', () => {
  it('does not expose credentials', () => {
    expect(redactProxyValue('http://alice:secret@proxy.example.com:8080')).toBe('http://***:***@proxy.example.com:8080')
  })

  it('preserves NO_PROXY-like values', () => {
    expect(redactProxyValue('localhost,127.0.0.1')).toBe('localhost,127.0.0.1')
  })
})
