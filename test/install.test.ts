import process from 'node:process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { detectFnmStrategy } from '../src/lib/install'

vi.mock('../src/lib/run', () => ({
  run: vi.fn(),
  RunError: class RunError extends Error {},
}))

const { run } = await import('../src/lib/run')

describe('detectFnmStrategy', () => {
  const originalPlatform = process.platform

  afterEach(() => {
    vi.mocked(run).mockReset()
    Object.defineProperty(process, 'platform', { value: originalPlatform })
  })

  it('returns brew on macOS when brew is available', () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    vi.mocked(run).mockReturnValue({
      exitCode: 0,
      stdout: '/opt/homebrew/bin/brew\n',
      stderr: '',
    })
    expect(detectFnmStrategy()).toBe('brew')
  })

  it('returns binary on macOS when brew is not available', () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    vi.mocked(run).mockReturnValue({
      exitCode: 1,
      stdout: '',
      stderr: 'not found',
    })
    expect(detectFnmStrategy()).toBe('binary')
  })

  it('returns binary on Linux regardless of brew', () => {
    Object.defineProperty(process, 'platform', { value: 'linux' })
    expect(detectFnmStrategy()).toBe('binary')
  })
})
