// The doctor's check runner: every check runs, and a failed one reports its message.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runChecks } from '../../src/doctor.js'

test('a failed check reports its message and the checks after it still run', () => {
  const results = runChecks([
    { name: 'first', run: () => 'ok' },
    {
      name: 'second',
      run: () => {
        throw new Error('broken')
      },
    },
    { name: 'third', run: () => 'ok' },
  ])
  assert.deepEqual(results, [{ name: 'first' }, { name: 'second', error: 'broken' }, { name: 'third' }])
})
