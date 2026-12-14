// Selector → WinAppDriver locator: one key uses its own strategy, anything else one XPath.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toLocator } from '../../src/selector.js'

test('id alone is an accessibility id find', () => {
  assert.deepEqual(toLocator({ id: 'setup-button' }), { using: 'accessibility id', value: 'setup-button' })
})

test('name alone is a name find', () => {
  assert.deepEqual(toLocator({ name: 'Setup' }), { using: 'name', value: 'Setup' })
})

test('role alone is an XPath on the ControlType', () => {
  assert.deepEqual(toLocator({ role: 'Edit' }), { using: 'xpath', value: '//Edit' })
})

test('a combination is one XPath', () => {
  assert.deepEqual(toLocator({ id: 'go', name: 'Setup', role: 'Button' }), {
    using: 'xpath',
    value: '//Button[@AutomationId="go" and @Name="Setup"]',
  })
})

test('quotes in a value stay valid XPath', () => {
  assert.equal(toLocator({ name: 'Say "hi"', role: 'Text' }).value, `//Text[@Name='Say "hi"']`)
  assert.equal(toLocator({ name: `it's "x"`, role: 'Text' }).value, `//Text[@Name=concat("it's ", '"', "x", '"', "")]`)
})

test('an empty selector fails', () => {
  assert.throws(() => toLocator({}), /empty selector/)
})
