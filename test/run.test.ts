import { describe, expect, it } from 'vitest'
import { run, RunError } from '../src/lib/run'

describe('run', () => {
  it('should capture stdout from echo', () => {
    const result = run('echo', ['hello world'])
    expect(result.stdout.trim()).toBe('hello world')
    expect(result.exitCode).toBe(0)
  })

  it('should throw RunError on non-zero exit', () => {
    expect(() => run('false', [])).toThrow(RunError)
    try {
      run('false', [])
    }
    catch (err) {
      expect(err).toBeInstanceOf(RunError)
      const e = err as RunError
      expect(e.exitCode).toBe(1)
      expect(e.cmd).toBe('false')
    }
  })

  it('should allow non-zero exit with allowFail', () => {
    const result = run('false', [], { allowFail: true })
    expect(result.exitCode).toBe(1)
  })

  it('should throw on timeout', () => {
    expect(() => run('sleep', ['10'], { timeout: 500 })).toThrow()
  })
})
