// The tree read after an action: the first changed tree, a retry past an empty-body error, the tree at settleMs.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { settle } from '../../src/app.js'

const reads = (...results: (string | Error)[]) => {
  const calls = { count: 0 }
  const read = async () => {
    const result = results[Math.min(calls.count++, results.length - 1)]
    if (result instanceof Error) {
      throw result
    }
    return result ?? ''
  }
  return { read, calls }
}

test('the first changed tree comes back without waiting for settleMs', async () => {
  const { read, calls } = reads('before', 'after')
  assert.equal(await settle(read, 'before', 60_000), 'after')
  assert.equal(calls.count, 2)
})

test('an empty-body error while the screen changes is read again', async () => {
  const { read } = reads(new Error('Response has empty body'), 'after')
  assert.equal(await settle(read, 'before', 60_000), 'after')
})

test('a tree that never changes comes back after settleMs', async () => {
  const { read } = reads('before')
  assert.equal(await settle(read, 'before', 50), 'before')
})
