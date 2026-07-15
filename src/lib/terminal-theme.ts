import type { ChalkInstance } from 'chalk'

import chalk, { chalkStderr } from 'chalk'

export interface TerminalTheme {
  heading: (text: string) => string
  accent: (text: string) => string
  muted: (text: string) => string
  success: (text: string) => string
  warning: (text: string) => string
  error: (text: string) => string
  danger: (text: string) => string
  command: (text: string) => string
  path: (text: string) => string
  value: (text: string) => string
}

export function createTerminalTheme(colors: ChalkInstance): TerminalTheme {
  return {
    heading: text => colors.bold.cyan(text),
    accent: text => colors.cyan(text),
    muted: text => colors.dim(text),
    success: text => colors.green(text),
    warning: text => colors.yellow(text),
    error: text => colors.red(text),
    danger: text => colors.bold.red(text),
    command: text => colors.dim.cyan(text),
    path: text => colors.cyan(text),
    value: text => colors.bold(text)
  }
}

export const terminalTheme = createTerminalTheme(chalk)
export const terminalErrorTheme = createTerminalTheme(chalkStderr)
