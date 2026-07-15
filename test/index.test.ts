import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

describe('root CLI contract', () => {
  it('exposes one root workflow without legacy subcommands', () => {
    const root = process.cwd()
    const source = readFileSync(join(root, 'src/index.ts'), 'utf8')
    expect(source).toContain('async run(')
    expect(source).not.toContain('subCommands')
    expect(source).not.toContain('global-provider')
    expect(source).not.toContain('keep-old-env')
    expect(existsSync(join(root, 'src/commands'))).toBe(false)
  })

  it('publishes the single bundled entry', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
      bin: Record<string, string>
      exports: { '.': { import: string } }
    }
    expect(Object.values(pkg.bin)).toEqual(['dist/index.mjs'])
    expect(pkg.exports['.'].import).toBe('./dist/index.mjs')
  })
})
