import type { CliContext } from '../types'
import process from 'node:process'
import * as p from '@clack/prompts'
import { consola } from 'consola'
import { terminalTheme } from './terminal-theme'

/** Confirm prompt wrapper. Short-circuits to true when ctx.yes is set. */
export async function confirmOrYes(message: string, ctx: CliContext): Promise<boolean> {
  if (ctx.yes) {
    consola.info(terminalTheme.muted(`Auto-confirmed (--yes): ${message}`))
    return true
  }

  const result = await p.confirm({ message })
  if (p.isCancel(result)) {
    p.cancel('Operation cancelled.')
    process.exit(0)
  }

  return Boolean(result)
}
