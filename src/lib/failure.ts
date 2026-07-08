import type { FailureEntry } from '../types'
import { consola } from 'consola'
import pc from 'picocolors'

/** Accumulates failures and prints a structured summary at subcommand end. */
export class FailureList {
  private readonly _entries: FailureEntry[] = []

  add(entry: FailureEntry): void {
    this._entries.push(entry)
  }

  get hasCritical(): boolean {
    return this._entries.some(e => e.critical)
  }

  get entries(): readonly FailureEntry[] {
    return this._entries
  }

  get isEmpty(): boolean {
    return this._entries.length === 0
  }

  /** Print summary. Empty → success banner. Otherwise per-entry formatted lines. */
  printSummary(): void {
    if (this._entries.length === 0) {
      consola.success(pc.green('All steps completed successfully'))
      return
    }

    for (const entry of this._entries) {
      const tag = entry.critical ? pc.red('[CRITICAL]') : pc.yellow('[WARN]')
      const head = entry.critical ? pc.red(`${entry.step} → ${entry.target}: ${entry.error}`) : pc.yellow(`${entry.step} → ${entry.target}: ${entry.error}`)
      consola.log(`${tag} ${head}`)
      if (entry.recoverCmd)
        consola.log(pc.dim(`  recover: ${entry.recoverCmd}`))
    }
  }
}
