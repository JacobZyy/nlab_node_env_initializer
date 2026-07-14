import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { CLI_VERSION } from '../src/constants'

describe('package version', () => {
  it('keeps CLI metadata aligned with package.json', () => {
    const packagePath = fileURLToPath(new URL('../package.json', import.meta.url))
    const manifest = JSON.parse(readFileSync(packagePath, 'utf8')) as { version: string }
    expect(CLI_VERSION).toBe(manifest.version)
  })
})
