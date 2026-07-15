import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const dockerE2EPath = fileURLToPath(new URL('./docker-e2e.sh', import.meta.url))

describe('docker E2E script', () => {
  it('runs the read-only local TypeScript source with pinned Bun', () => {
    execFileSync('/bin/bash', ['-n', dockerE2EPath])
    const script = readFileSync(dockerE2EPath, 'utf8')

    expect(script).toContain('oven/bun:1.3.14-debian')
    expect(script).toContain('-v "$ROOT:/workspace:ro"')
    expect(script).toContain('/workspace/src/index.ts')
    expect(script).toContain('command -v bun')
    expect(script).toContain('--cleanup-old-env')
    expect(script).toContain('grep -q \'nlab-node-env-init proto\'')
    expect(script).not.toContain('--global-provider')
    expect(script).not.toContain('--keep-old-env')
    expect(script).not.toContain('vp env default')
    expect(script).not.toContain('pnpm --dir "$ROOT" build')
    expect(script).not.toContain('$ROOT/dist:/cli')
    expect(script).not.toContain('/cli/index.mjs')
  })
})
