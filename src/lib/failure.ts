import type { FailureEntry } from '../types'
import { consola } from 'consola'
import { terminalTheme } from './terminal-theme'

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
      consola.success(terminalTheme.success('All steps completed successfully'))
      return
    }

    for (const entry of this._entries) {
      const style = entry.critical ? terminalTheme.danger : terminalTheme.warning
      const tag = style(entry.critical ? '[CRITICAL]' : '[WARN]')
      const head = style(`${entry.step} → ${entry.target}: ${entry.error}`)
      consola.log(`${tag} ${head}`)
      if (entry.recoverCmd)
        consola.log(terminalTheme.command(`  recover: ${entry.recoverCmd}`))
    }
  }
}
