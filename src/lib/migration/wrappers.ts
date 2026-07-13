import type { BinKind } from '../../types'
import { Buffer } from 'node:buffer'
import { chmodSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { dirname } from 'node:path'

import { atomicWriteFile } from '../transaction/files'

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`
}

export function classifyBin(content: Buffer): BinKind {
  const prefix = content.subarray(0, 256).toString('utf8')
  if (prefix.startsWith('#!') && /\b(?:node|nodejs)(?:\s|$)/.test(prefix.split('\n')[0] ?? ''))
    return 'node-script'
  if (prefix.startsWith('#!') && /\b(?:sh|bash|zsh|fish)(?:\s|$)/.test(prefix.split('\n')[0] ?? ''))
    return 'shell-script'
  if (content.subarray(0, 4).equals(Buffer.from([0x7F, 0x45, 0x4C, 0x46])) || content.subarray(0, 4).equals(Buffer.from([0xCF, 0xFA, 0xED, 0xFE])))
    return 'native'
  return 'unknown'
}

export function buildFixedNodeWrapper(nodePath: string, entryPath: string): string {
  if (!nodePath.startsWith('/') || !entryPath.startsWith('/'))
    throw new Error('fixed runtime wrapper requires absolute paths')
  return `#!/bin/sh\nexec ${shellQuote(nodePath)} ${shellQuote(entryPath)} "$@"\n`
}

export function installFixedRuntimeWrapper(runtimePath: string, entryPath: string, wrapperPath: string): string {
  const runtime = realpathSync(runtimePath)
  const entry = realpathSync(entryPath)
  if (runtime === entry || wrapperPath === runtime || wrapperPath === entry)
    throw new Error('fixed runtime wrapper would recurse')
  mkdirSync(dirname(wrapperPath), { recursive: true, mode: 0o700 })
  atomicWriteFile(wrapperPath, buildFixedNodeWrapper(runtime, entry))
  chmodSync(wrapperPath, 0o700)
  return wrapperPath
}

export function installManagedCommand(runtimePath: string, entryPath: string, managedPath: string): BinKind {
  const entry = realpathSync(entryPath)
  const kind = classifyBin(readFileSync(entry))
  if (kind === 'node-script') {
    installFixedRuntimeWrapper(runtimePath, entry, managedPath)
    return kind
  }
  if (kind === 'native' || kind === 'shell-script') {
    mkdirSync(dirname(managedPath), { recursive: true, mode: 0o700 })
    rmSync(managedPath, { force: true })
    symlinkSync(entry, managedPath)
    return kind
  }
  throw new Error(`unsupported global bin type: ${entryPath}`)
}
