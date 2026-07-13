import { describe, expect, it, vi } from 'vitest'

import { fetchCurrentNode, resolveCurrentNode } from '../src/lib/network/current-node'

describe('resolveCurrentNode', () => {
  it('selects highest exact non-LTS release', () => {
    expect(resolveCurrentNode([
      { version: 'v24.18.0', lts: 'Krypton' },
      { version: 'v26.4.0', lts: false },
      { version: 'v26.5.0', lts: false }
    ])).toBe('26.5.0')
  })

  it('rejects invalid, empty, and LTS-only indexes', () => {
    expect(() => resolveCurrentNode({})).toThrow('array')
    expect(() => resolveCurrentNode([{ version: 'latest', lts: false }, { version: 'v24.18.0', lts: 'Krypton' }])).toThrow('no Current')
  })

  it('resolves Current through the reviewed official index with session env', () => {
    const runner = vi.fn(() => ({ stdout: JSON.stringify([{ version: 'v26.5.0', lts: false }]), stderr: '', exitCode: 0 }))
    expect(fetchCurrentNode({ HTTPS_PROXY: 'http://127.0.0.1:7890' }, runner)).toBe('26.5.0')
    expect(runner).toHaveBeenCalledWith('curl', expect.arrayContaining(['https://nodejs.org/download/release/index.json']), expect.objectContaining({ env: expect.objectContaining({ HTTPS_PROXY: 'http://127.0.0.1:7890' }) }))
  })
})
