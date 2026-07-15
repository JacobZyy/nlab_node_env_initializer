import type { LegacyReference, LegacyReferenceKind } from '../../types'

import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const EXCLUDED_DIRS = new Set(['.git', 'node_modules', '.cache', 'cache'])
const INIT_RE = /NVM_DIR|nvm\.sh|fnm env/
const USE_EXEC_RE = /\b(?:nvm|fnm)\s+(?:use|exec)\b/
const ABSOLUTE_NODE_RE = /\/(?:\.nvm|\.fnm|fnm\/node-versions)\/[^\s"']*\/bin\/(?:node|npm|pnpm|npx)/

export function classifyLegacyReference(text: string): { kind: LegacyReferenceKind, autoReplace: boolean } | undefined {
  const trimmed = text.trim()
  if (!trimmed || trimmed.startsWith('#'))
    return undefined
  if (ABSOLUTE_NODE_RE.test(trimmed))
    return { kind: 'absolute-node-path', autoReplace: false }
  if (INIT_RE.test(trimmed))
    return { kind: 'init', autoReplace: true }
  if (USE_EXEC_RE.test(trimmed) && !/[|;&><`]|\$\(/.test(trimmed))
    return { kind: 'use-exec', autoReplace: false }
  if (/\b(?:nvm|fnm)\b/.test(trimmed))
    return { kind: 'complex', autoReplace: false }
  return undefined
}

export function scanReferenceFile(path: string): LegacyReference[] {
  return readFileSync(path, 'utf8').split('\n').flatMap((text, index) => {
    const classification = classifyLegacyReference(text)
    return classification ? [{ file: path, line: index + 1, text, ...classification }] : []
  })
}

function walk(root: string): string[] {
  if (!existsSync(root))
    return []
  const rootStat = lstatSync(root)
  if (rootStat.isSymbolicLink())
    return []
  if (rootStat.isFile())
    return rootStat.size <= 1024 * 1024 ? [root] : []
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isSymbolicLink())
      return []
    if (entry.isDirectory() && EXCLUDED_DIRS.has(entry.name))
      return []
    const path = join(root, entry.name)
    if (entry.isDirectory())
      return walk(path)
    return entry.isFile() && statSync(path).size <= 1024 * 1024 ? [path] : []
  })
}

export function scanLegacyReferences(roots: readonly string[]): LegacyReference[] {
  const seen = new Set<string>()
  return roots.flatMap(root => walk(resolve(root)).flatMap(scanReferenceFile)).filter((reference) => {
    const action = reference.autoReplace ? 'remove' : 'report'
    const key = `${reference.file}\0${String(reference.line)}\0${action}`
    if (seen.has(key))
      return false
    seen.add(key)
    return true
  })
}
