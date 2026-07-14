import { Buffer } from 'node:buffer'
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { buildFixedNodeWrapper, classifyBin, installFixedRuntimeWrapper, installManagedCommand } from '../src/lib/migration/wrappers'

describe('global CLI wrappers', () => {
  it.each([
    [Buffer.from('#!/usr/bin/env node\n'), 'node-script'],
    [Buffer.from('#!/bin/bash\n'), 'shell-script'],
    [Buffer.from([0x7F, 0x45, 0x4C, 0x46]), 'native'],
    [Buffer.from('plain text'), 'unknown']
  ] as const)('classifies executable kind %#', (content, kind) => {
    expect(classifyBin(content)).toBe(kind)
  })

  it('pins Node scripts to absolute runtime and entry paths', () => {
    expect(buildFixedNodeWrapper('/runtime/node', '/globals/tool.js')).toBe('#!/bin/sh\nexec \'/runtime/node\' \'/globals/tool.js\' "$@"\n')
  })

  it('quotes single quotes without shell injection', () => {
    expect(buildFixedNodeWrapper('/runtime/node', '/globals/a\'b.js')).toContain('\'/globals/a\'"\'"\'b.js\'')
  })

  it('rejects relative paths', () => {
    expect(() => buildFixedNodeWrapper('node', '/entry')).toThrow('absolute paths')
  })
})

describe('fixed runtime wrapper installation', () => {
  it('resolves symlinks and writes an executable absolute wrapper', () => {
    const root = join(tmpdir(), `nlab-wrapper-${String(process.pid)}-${String(Date.now())}`)
    mkdirSync(join(root, 'runtime'), { recursive: true })
    mkdirSync(join(root, 'package'), { recursive: true })
    writeFileSync(join(root, 'runtime', 'bun'), 'binary')
    writeFileSync(join(root, 'package', 'nrm.js'), '#!/usr/bin/env node\n')
    symlinkSync(join(root, 'package', 'nrm.js'), join(root, 'nrm'))
    const wrapper = join(root, 'managed', 'nrm')
    expect(installFixedRuntimeWrapper(join(root, 'runtime', 'bun'), join(root, 'nrm'), wrapper)).toBe(wrapper)
    const content = readFileSync(wrapper, 'utf8')
    expect(content).toContain(join(root, 'runtime', 'bun'))
    expect(content).toContain(join(root, 'package', 'nrm.js'))
  })

  it('keeps shell scripts as direct symlinks instead of wrapping them with Node', () => {
    const root = join(tmpdir(), `nlab-wrapper-shell-${String(process.pid)}-${String(Date.now())}`)
    mkdirSync(root)
    const runtime = join(root, 'node')
    const entry = join(root, 'tool.sh')
    writeFileSync(runtime, 'binary')
    writeFileSync(entry, '#!/bin/sh\necho ok\n')
    const managed = join(root, 'managed', 'tool')
    expect(installManagedCommand(runtime, entry, managed)).toBe('shell-script')
    expect(readFileSync(managed, 'utf8')).toContain('echo ok')
  })
})
