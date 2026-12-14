// Tools called through an in-memory MCP client with no device: run-test end to end and the argument schemas.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createServer } from '../../src/server.js'

type CallResult = { isError?: boolean; content: { type: string; text?: string }[] }

let dir = ''

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rnw-agent-server-'))
  process.env.RNW_AGENT_LOCK = path.join(dir, 'lock.json')
  fs.copyFileSync(new URL('../fixtures/run-test-pass.txt', import.meta.url), path.join(dir, 'run-test-pass.txt'))
  fs.writeFileSync(path.join(dir, 'rnw-agent.config.json'), JSON.stringify({ testCommand: 'type {test}.txt' }))
})

const call = async (name: string, args: Record<string, unknown>) => {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await createServer({ cwd: dir }).connect(serverSide)
  const client = new Client({ name: 'server-test', version: '0.0.0' })
  await client.connect(clientSide)
  const result = (await client.callTool({ name, arguments: args })) as CallResult
  await client.close()
  return { isError: result.isError, text: result.content[0]?.text ?? '' }
}

test('run-test runs the test command in the config folder and reports PASS with the first video, not the Desktop copy', async () => {
  const { isError, text } = await call('run-test', { test: 'run-test-pass' })
  assert.equal(isError, false)
  const [verdict, video] = text.split('\n')
  assert.equal(verdict, 'PASS run-test-pass')
  assert.match(video ?? '', /^video C:\\Users\\.+\\test-results\\e2e\\.+-open-setup\\open-setup\.mp4$/)
})

test('run-test that prints PASS but exits non-zero is an error that names the exit code', async () => {
  fs.writeFileSync(path.join(dir, 'rnw-agent.config.json'), JSON.stringify({ testCommand: 'type {test}.txt & exit 1' }))
  const { isError, text } = await call('run-test', { test: 'run-test-pass' })
  assert.equal(isError, true)
  assert.match(text, /^PASS \(exit code 1\) run-test-pass/)
})

test('run-test with no verdict is an error that carries the stderr of the command', async () => {
  const { isError, text } = await call('run-test', { test: 'missing' })
  assert.equal(isError, true)
  assert.match(text, /^no PASS or FAIL in the output \(exit code 1\) missing/)
  assert.match(text, /cannot find the file/)
})

test('a cancelled run-test stops the test command', async () => {
  const command = `node -e "require('fs').writeFileSync('{test}.pid', String(process.pid)); setInterval(() => {}, 1000)"`
  fs.writeFileSync(path.join(dir, 'rnw-agent.config.json'), JSON.stringify({ testCommand: command }))
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await createServer({ cwd: dir }).connect(serverSide)
  const client = new Client({ name: 'server-test', version: '0.0.0' })
  await client.connect(clientSide)
  const cancel = new AbortController()
  const running = client.callTool({ name: 'run-test', arguments: { test: 'hang' } }, undefined, {
    signal: cancel.signal,
  })
  const pidFile = path.join(dir, 'hang.pid')
  while (!fs.existsSync(pidFile) || !fs.readFileSync(pidFile, 'utf8')) {
    await sleep(100)
  }
  const pid = Number(fs.readFileSync(pidFile, 'utf8'))
  cancel.abort()
  await assert.rejects(running)
  await client.close()
  assert.throws(() => process.kill(pid, 0))
})

test('run-test refuses a test name that the shell would run as a second command', async () => {
  const { isError } = await call('run-test', { test: 'x&type nul>injected' })
  assert.equal(isError, true)
  assert.equal(fs.existsSync(path.join(dir, 'injected.txt')), false)
})

test('await-ui-element without timeoutMs fails on the missing argument', async () => {
  const { isError, text } = await call('await-ui-element', { name: 'Setup' })
  assert.equal(isError, true)
  assert.match(text, /timeoutMs/)
})

test('await-ui-element with an empty selector fails at once', async () => {
  const { isError, text } = await call('await-ui-element', { timeoutMs: 60_000 })
  assert.equal(isError, true)
  assert.match(text, /empty selector/)
})
