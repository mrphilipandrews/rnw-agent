// Page source fixtures captured from a React Native Windows app, parsed into the compact tree.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { findNode, formatTree, parseTree } from '../../src/tree.js'

const fixture = (name: string) => fs.readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8')

test('home: unnamed panes are dropped and Setup sits under the window', () => {
  const [window] = parseTree(fixture('page-source-home.xml'))
  assert.equal(window?.name, 'MyApp')
  assert.deepEqual(
    window?.children.map((node) => `${node.role} ${node.name || node.automationId}`),
    ['Button Setup', 'Button Badge preview', 'TitleBar TitleBar'],
  )
})

test('home: a label that repeats its button name is dropped', () => {
  const setup = findNode(parseTree(fixture('page-source-home.xml')), { name: 'Setup', role: 'Button' })
  assert.deepEqual(setup?.children, [])
})

test('home: one line per element with role, name, id and bounds', () => {
  const lines = formatTree(parseTree(fixture('page-source-home.xml'))).split('\n')
  assert.equal(lines[0], 'Window "MyApp" (0,0 842x993)')
  assert.equal(lines[1], '  Button "Setup" (25,55 96x40)')
  assert.ok(lines.includes('    Button "Close" #Close (795,1 47x30)'))
})

test('setup: the Instance edit is found apart from its label and disabled elements are marked', () => {
  const tree = parseTree(fixture('page-source-setup.xml'))
  assert.equal(findNode(tree, { name: 'Instance' })?.role, 'Text')
  assert.ok(findNode(tree, { name: 'Instance', role: 'Edit' }))
  const out = formatTree(tree)
  assert.match(out, /Edit "Serial" .* disabled$/m)
  assert.match(out, /Button "Check-in" .* disabled$/m)
  assert.doesNotMatch(out, /Edit "Instance" .* disabled$/m)
})

test('setup: an Edit carries its RuntimeId to read the value from, a Button does not', () => {
  const tree = parseTree(fixture('page-source-setup.xml'))
  assert.equal(findNode(tree, { name: 'Instance', role: 'Edit' })?.valueId, '42.9047562.4.102')
  assert.equal(findNode(tree, { name: 'Login', role: 'Button' })?.valueId, undefined)
})

test('a value prints after the bounds', () => {
  const [instance] = parseTree(fixture('page-source-setup.xml'))
  const edit = instance && findNode([instance], { name: 'Instance', role: 'Edit' })
  assert.ok(edit)
  assert.equal(formatTree([{ ...edit, value: 'demo' }]), 'Edit "Instance" (41,191 760x40) = "demo"')
})
