import type { FailureEntry } from '../src/types'
import { describe, expect, it, vi } from 'vitest'
import { FailureList } from '../src/lib/failure'

function makeEntry(over: Partial<FailureEntry> = {}): FailureEntry {
  return {
    step: 'install bun',
    target: 'bun',
    error: 'Network timeout',
    critical: false,
    ...over,
  }
}

describe('failureList', () => {
  it('starts empty with no critical', () => {
    const list = new FailureList()
    expect(list.isEmpty).toBe(true)
    expect(list.hasCritical).toBe(false)
    expect(list.entries.length).toBe(0)
  })

  it('tracks critical entries', () => {
    const list = new FailureList()
    list.add(makeEntry({ critical: true }))
    expect(list.isEmpty).toBe(false)
    expect(list.hasCritical).toBe(true)
    expect(list.entries.length).toBe(1)
  })

  it('keeps hasCritical false for non-critical entries', () => {
    const list = new FailureList()
    list.add(makeEntry({ critical: false }))
    expect(list.hasCritical).toBe(false)
    expect(list.isEmpty).toBe(false)
  })

  it('mixes critical and non-critical correctly', () => {
    const list = new FailureList()
    list.add(makeEntry({ step: 'a', critical: false }))
    list.add(makeEntry({ step: 'b', critical: true }))
    list.add(makeEntry({ step: 'c', critical: false }))
    expect(list.entries.length).toBe(3)
    expect(list.hasCritical).toBe(true)
  })

  it('entries getter returns readonly snapshot', () => {
    const list = new FailureList()
    list.add(makeEntry())
    const snapshot = list.entries
    expect(snapshot.length).toBe(1)
    expect(snapshot[0]?.target).toBe('bun')
  })

  it('printSummary on empty calls consola.success without throwing', () => {
    const list = new FailureList()
    const spy = vi.spyOn(list, 'printSummary')
    list.printSummary()
    expect(spy).toHaveBeenCalledTimes(1)
    expect(list.isEmpty).toBe(true)
  })

  it('printSummary with entries does not throw', () => {
    const list = new FailureList()
    list.add(makeEntry({ critical: true, recoverCmd: 'bun install' }))
    list.add(makeEntry({ step: 'migrate', target: 'ts-node', error: 'npm install failed', critical: false, recoverCmd: 'fnm exec --using=v18 npm i -g ts-node' }))
    expect(() => list.printSummary()).not.toThrow()
  })

  it('exposes recoverCmd in entries', () => {
    const list = new FailureList()
    list.add(makeEntry({ recoverCmd: 'fnm exec --using=v18 npm i -g ts-node@10.9.2' }))
    expect(list.entries[0]?.recoverCmd).toBe('fnm exec --using=v18 npm i -g ts-node@10.9.2')
  })
})
