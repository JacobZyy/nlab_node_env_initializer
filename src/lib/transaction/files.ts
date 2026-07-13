import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import process from 'node:process'

export function atomicWriteFile(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true })
  const tempPath = `${path}.tmp-${String(process.pid)}-${String(Date.now())}`
  writeFileSync(tempPath, content, { mode: 0o600 })
  renameSync(tempPath, path)
}
