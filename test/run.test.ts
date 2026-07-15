import { describe, expect, it } from 'vitest'
import { run, runAsync, RunError } from '../src/lib/run'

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

  it('can explicitly remove inherited environment keys', () => {
    const original = process.env.NLAB_RUN_UNSET_TEST
    process.env.NLAB_RUN_UNSET_TEST = 'stale'
    try {
      const result = run(process.execPath, ['-e', 'process.stdout.write(String(process.env.NLAB_RUN_UNSET_TEST))'], {
        env: { NLAB_RUN_UNSET_TEST: undefined }
      })
      expect(result.stdout).toBe('undefined')
    }
    finally {
      if (original === undefined)
        delete process.env.NLAB_RUN_UNSET_TEST
      else
        process.env.NLAB_RUN_UNSET_TEST = original
    }
  })

  it('runs asynchronously without blocking terminal render timers', async () => {
    let timerAdvanced = false
    setImmediate(() => {
      timerAdvanced = true
    })
    const result = await runAsync(process.execPath, ['-e', 'setTimeout(() => process.stdout.write("done"), 30)'])
    expect(result).toEqual({ stdout: 'done', stderr: '', exitCode: 0 })
    expect(timerAdvanced).toBe(true)
  })
})
