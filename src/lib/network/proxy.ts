import type { ProxyEnvKey, ProxySession } from '../../types'

import { PROXY_ENV_KEYS } from '../../constants'

const PROXY_KEYS = new Set<string>(PROXY_ENV_KEYS)
const PROXY_URL_PROTOCOLS = new Set(['http:', 'https:', 'socks:', 'socks5:', 'socks5h:'])
const UNSAFE_SHELL_SYNTAX_RE = /[`|&<>]|\$\(/

export class ProxyInputError extends Error {
  override name = 'ProxyInputError'
}

function unwrapQuotedValue(value: string): string {
  if (value.length < 2)
    return value

  const first = value[0]
  const last = value.at(-1)
  if ((first === '"' || first === '\'') && last === first)
    return value.slice(1, -1)
  if (first === '"' || first === '\'' || last === '"' || last === '\'')
    throw new ProxyInputError('unmatched quote in proxy assignment')
  return value
}

function validateProxyUrl(value: string, key: ProxyEnvKey): string {
  let url: URL
  try {
    url = new URL(value)
  }
  catch {
    throw new ProxyInputError(`${key} must be a valid proxy URL`)
  }

  if (!PROXY_URL_PROTOCOLS.has(url.protocol))
    throw new ProxyInputError(`${key} uses unsupported protocol ${url.protocol}`)
  if (!url.hostname)
    throw new ProxyInputError(`${key} must include a host`)
  if (!url.port)
    throw new ProxyInputError(`${key} must include a port`)
  if ((url.pathname !== '' && url.pathname !== '/') || url.search || url.hash)
    throw new ProxyInputError(`${key} must not include path, query, or fragment`)

  return url.toString().replace(/\/$/, '')
}

function validateNoProxy(value: string, key: ProxyEnvKey): string {
  if (!value)
    throw new ProxyInputError(`${key} must not be empty`)
  if (/\s/.test(value))
    throw new ProxyInputError(`${key} must be comma-separated without spaces`)
  return value
}

function normalizeValue(key: ProxyEnvKey, rawValue: string): string {
  const value = unwrapQuotedValue(rawValue.trim())
  if (key.toLowerCase() === 'no_proxy')
    return validateNoProxy(value, key)
  return validateProxyUrl(value, key)
}

function aliasKey(key: ProxyEnvKey): ProxyEnvKey {
  return (key === key.toUpperCase() ? key.toLowerCase() : key.toUpperCase()) as ProxyEnvKey
}

function stripExportPrefix(assignment: string): string {
  if (assignment.startsWith('export '))
    return assignment.slice('export '.length).trimStart()
  return assignment
}

function readAssignmentParts(assignment: string): readonly [string, string] {
  const content = stripExportPrefix(assignment)
  const separatorIndex = content.indexOf('=')
  if (separatorIndex <= 0)
    throw new ProxyInputError(`invalid proxy assignment: ${assignment}`)
  return [content.slice(0, separatorIndex).trim(), content.slice(separatorIndex + 1).trim()]
}

function readProxyKey(key: string, assignment: string): ProxyEnvKey {
  if (!/^[A-Z_]\w*$/i.test(key))
    throw new ProxyInputError(`invalid proxy assignment: ${assignment}`)
  if (!PROXY_KEYS.has(key))
    throw new ProxyInputError(`unknown proxy key: ${key}`)
  return key as ProxyEnvKey
}

// Composition boundary; validation complexity lives in the focused helpers above.
// eslint-disable-next-line nlab/nested_complexity
function parseAssignment(assignment: string): readonly [ProxyEnvKey, string] {
  const [key, rawValue] = readAssignmentParts(assignment)
  const typedKey = readProxyKey(key, assignment)
  return [typedKey, normalizeValue(typedKey, rawValue)]
}

export function redactProxyValue(value: string): string {
  try {
    const url = new URL(value)
    if (url.username)
      url.username = '***'
    if (url.password)
      url.password = '***'
    return url.toString().replace(/\/$/, '')
  }
  catch {
    return value
  }
}

function assertSafeProxyInput(input: string): void {
  if (!input.trim())
    throw new ProxyInputError('proxy input must not be empty')
  if (UNSAFE_SHELL_SYNTAX_RE.test(input))
    throw new ProxyInputError('proxy input contains forbidden shell syntax')
}

function splitAssignments(input: string): string[] {
  const assignments = input.split(/[;\n]/).map(part => part.trim()).filter(Boolean)
  if (assignments.length === 0)
    throw new ProxyInputError('proxy input contains no assignments')
  return assignments
}

export function parseProxyAssignments(input: string): ProxySession {
  assertSafeProxyInput(input)
  const pairs = splitAssignments(input).map(parseAssignment)
  pairs.reduce((canonical, [key, value]) => {
    const normalizedKey = key.toLowerCase()
    const previous = canonical.get(normalizedKey)
    if (previous !== undefined && previous !== value)
      throw new ProxyInputError(`conflicting duplicate proxy key: ${key}`)
    canonical.set(normalizedKey, value)
    return canonical
  }, new Map<string, string>())
  const env = Object.fromEntries(pairs.flatMap(([key, value]) => [
    [key, value],
    [aliasKey(key), value]
  ])) as Partial<Record<ProxyEnvKey, string>>
  const redacted = Object.fromEntries(Object.entries(env).map(([key, value]) => [
    key,
    redactProxyValue(value ?? '')
  ])) as Partial<Record<ProxyEnvKey, string>>

  return { source: 'prompt', env, redacted }
}
