import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { classifyLegacyReference, scanLegacyReferences } from '../src/lib/migration/references'

describe('legacy reference classification', () => {
  it.each([
    ['export NVM_DIR="$HOME/.nvm"', 'init', true],
    ['eval "$(fnm env)"', 'init', true],
    ['nvm use 20', 'use-exec', false],
    ['/home/u/.nvm/versions/node/v20/bin/node app.js', 'absolute-node-path', false],
    ['nvm use 20 | tee /tmp/log', 'complex', false]
  ] as const)('classifies %s', (text, kind, autoReplace) => {
    expect(classifyLegacyReference(text)).toEqual({ kind, autoReplace })
  })

  it('does not scan excluded node_modules directories', () => {
    const root = join(tmpdir(), `nlab-references-${String(process.pid)}-${String(Date.now())}`)
    mkdirSync(join(root, 'node_modules'), { recursive: true })
    writeFileSync(join(root, '.zshrc'), 'nvm use 20\n')
    writeFileSync(join(root, 'node_modules', 'bad'), 'nvm use 14\n')
    expect(scanLegacyReferences([root])).toEqual([expect.objectContaining({ file: join(root, '.zshrc'), line: 1, kind: 'use-exec' })])
  })

  it('accepts explicit files and never follows symlinked roots', () => {
    const root = join(tmpdir(), `nlab-reference-file-${String(process.pid)}-${String(Date.now())}`)
    mkdirSync(root)
    const rcfile = join(root, '.zshrc')
    writeFileSync(rcfile, 'eval "$(fnm env)"\n')
    symlinkSync(rcfile, join(root, 'linked'))
    expect(scanLegacyReferences([rcfile])).toHaveLength(1)
    expect(scanLegacyReferences([join(root, 'linked')])).toEqual([])
  })

  it('deduplicates the same file, line, and action across overlapping roots', () => {
    const root = join(tmpdir(), `nlab-reference-dedupe-${String(process.pid)}-${String(Date.now())}`)
    mkdirSync(root)
    const rcfile = join(root, '.zshrc')
    writeFileSync(rcfile, 'eval "$(fnm env)"\n')
    expect(scanLegacyReferences([root, rcfile])).toEqual([
      expect.objectContaining({ file: rcfile, line: 1, kind: 'init', autoReplace: true })
    ])
  })
})
