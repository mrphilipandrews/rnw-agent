// Config lookup upward from the working directory, validation, and the named-key failure.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { loadConfig, requireKey } from '../../src/config.js'

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rnw-agent-config-'))

const writeConfig = (dir: string, values: object) =>
  fs.writeFileSync(path.join(dir, 'rnw-agent.config.json'), JSON.stringify(values))

test('found in a folder above the working directory', () => {
  const root = tempDir()
  const nested = path.join(root, 'a', 'b')
  fs.mkdirSync(nested, { recursive: true })
  writeConfig(root, { windowName: 'MyApp', metroPort: 8081 })
  const config = loadConfig(nested)
  assert.equal(config.dir, root)
  assert.equal(requireKey(config, 'windowName'), 'MyApp')
})

test('--config wins over the upward search', () => {
  const root = tempDir()
  writeConfig(root, { windowName: 'Upward' })
  const other = tempDir()
  writeConfig(other, { windowName: 'Flag' })
  assert.equal(loadConfig(root, path.join(other, 'rnw-agent.config.json')).values.windowName, 'Flag')
})

test('no file names rnw-agent.config.json', () => {
  assert.throws(() => loadConfig(tempDir()), /rnw-agent\.config\.json/)
})

test('a missing key fails with its name', () => {
  const root = tempDir()
  writeConfig(root, { windowName: 'MyApp' })
  assert.throws(() => requireKey(loadConfig(root), 'driverPort'), /driverPort is not set/)
})

test('an unknown key or a bad port is rejected', () => {
  const root = tempDir()
  writeConfig(root, { windowNmae: 'MyApp' })
  assert.throws(() => loadConfig(root), /windowNmae/)
  writeConfig(root, { driverPort: 70000 })
  assert.throws(() => loadConfig(root), /driverPort/)
})

test('invalid JSON names the file', () => {
  const root = tempDir()
  fs.writeFileSync(path.join(root, 'rnw-agent.config.json'), '{ "windowName": ')
  assert.throws(() => loadConfig(root), /rnw-agent\.config\.json is not valid JSON/)
})

test('a windowSize without an integer height fails', () => {
  const root = tempDir()
  writeConfig(root, { windowSize: { width: 1280, height: 800.5 } })
  assert.throws(() => loadConfig(root), /windowSize\.height/)
})
