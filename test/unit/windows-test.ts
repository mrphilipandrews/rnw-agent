// Windows host queries: the desktop state from `query user`, listening ports, app processes by install path.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { desktopState, listening, sessionState, stopApp } from '../../src/windows.js'

const fixture = (name: string) => fs.readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8')

test('a disconnected session with no session name reads Disc', () => {
  assert.equal(sessionState(fixture('query-user-disc.txt')), 'Disc')
})

test('a port is listening while a server holds it and not after it closes', async () => {
  const server = net.createServer().listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const { port } = server.address() as net.AddressInfo
  assert.equal(listening(port), true)
  await new Promise((resolve) => server.close(resolve))
  assert.equal(listening(port), false)
})

test('no query.exe fails with a message that names query user', () => {
  const pathBefore = process.env.PATH
  process.env.PATH = ''
  try {
    assert.throws(() => desktopState(), /`query user` did not run/)
  } finally {
    process.env.PATH = pathBefore
  }
})

test('stopApp stops a process under an install path with brackets and a quote', async (t) => {
  const installLocation = fs.mkdtempSync(path.join(os.tmpdir(), "rnw-agent [app] 'x' "))
  t.after(() => fs.rmSync(installLocation, { recursive: true, force: true }))
  const exe = path.join(installLocation, 'app.exe')
  fs.copyFileSync(process.execPath, exe)
  const app = spawn(exe, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
  const exited = once(app, 'exit')
  await once(app, 'spawn')
  stopApp(installLocation)
  const leftRunning = app.kill()
  await exited
  assert.equal(leftRunning, false)
})
