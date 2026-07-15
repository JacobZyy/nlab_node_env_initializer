import { stripVTControlCharacters } from 'node:util'

import { Chalk } from 'chalk'
import { describe, expect, it } from 'vitest'

import { createTerminalTheme } from '../src/lib/terminal-theme'

describe('terminal theme', () => {
  it('keeps every semantic role readable with colors disabled', () => {
    const theme = createTerminalTheme(new Chalk({ level: 0 }))

    expect(Object.values(theme).map(style => style('message'))).toEqual(Array.from({ length: 10 }).fill('message'))
  })

  it('adds ANSI styles without changing visible text', () => {
    const theme = createTerminalTheme(new Chalk({ level: 1 }))
    const rendered = [
      theme.heading('heading'),
      theme.success('success'),
      theme.warning('warning'),
      theme.error('error'),
      theme.command('$ vp env setup')
    ].join(' ')

    expect(rendered).toContain('\u001B[')
    expect(stripVTControlCharacters(rendered)).toBe('heading success warning error $ vp env setup')
  })
})
