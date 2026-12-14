// Lock file: children are recorded, stopped only while their exe path still matches, and a stale lock is recovered.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, test } from 'node:test'
import { addChild, lockOwnerEnv, releaseLock, removeChild, stopAll } from '../../src/lock.js'

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const sleeper = () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
  child.unref()
  assert.ok(child.pid)
  return child.pid
}

const readLock = () => JSON.parse(fs.readFileSync(process.env.RNW_AGENT_LOCK ?? '', 'utf8'))

beforeEach(() => {
  delete process.env.RNW_AGENT_LOCK_OWNER
  process.env.RNW_AGENT_LOCK = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rnw-agent-lock-')), 'lock.json')
})

test('add and remove a child; the lock goes with the last child', () => {
  addChild({ name: 'a', pid: 1, exe: 'a.exe' })
  addChild({ name: 'b', pid: 2, exe: 'b.exe' })
  removeChild(1)
  assert.deepEqual(readLock().children, [{ name: 'b', pid: 2, exe: 'b.exe' }])
  assert.equal(readLock().owner.pid, process.pid)
  removeChild(2)
  assert.equal(fs.existsSync(process.env.RNW_AGENT_LOCK ?? ''), false)
})

test('stopAll stops a child whose exe matches and spares one whose exe does not', () => {
  const matching = sleeper()
  const reused = sleeper()
  addChild({ name: 'matching', pid: matching, exe: process.execPath })
  addChild({ name: 'reused', pid: reused, exe: 'C:\\not\\the\\same.exe' })
  assert.deepEqual(
    stopAll().map((child) => child.name),
    ['matching'],
  )
  assert.equal(alive(matching), false)
  assert.equal(alive(reused), true)
  assert.equal(fs.existsSync(process.env.RNW_AGENT_LOCK ?? ''), false)
  process.kill(reused)
})

test('an empty lock file is ignored on start and replaced by the next child', () => {
  fs.writeFileSync(process.env.RNW_AGENT_LOCK ?? '', '')
  assert.deepEqual(releaseLock(), [])
  addChild({ name: 'x', pid: 1, exe: 'x.exe' })
  assert.deepEqual(readLock().children, [{ name: 'x', pid: 1, exe: 'x.exe' }])
})

test('a lock left by a dead server is recovered on start', () => {
  const child = sleeper()
  fs.writeFileSync(
    process.env.RNW_AGENT_LOCK ?? '',
    JSON.stringify({
      owner: { pid: 999999, exe: process.execPath },
      children: [{ name: 'driver', pid: child, exe: process.execPath }],
    }),
  )
  assert.deepEqual(
    releaseLock().map((stopped) => stopped.pid),
    [child],
  )
  assert.equal(alive(child), false)
})

test('a lock whose owner pid now runs another exe is taken over with its children kept', () => {
  const reused = sleeper()
  const left = { name: 'driver', pid: 2, exe: 'driver.exe' }
  const lock = { owner: { pid: reused, exe: 'C:\\old\\node.exe' }, children: [left] }
  fs.writeFileSync(process.env.RNW_AGENT_LOCK ?? '', JSON.stringify(lock))
  addChild({ name: 'x', pid: 1, exe: 'x.exe' })
  assert.equal(readLock().owner.pid, process.pid)
  assert.deepEqual(readLock().children, [left, { name: 'x', pid: 1, exe: 'x.exe' }])
  process.kill(reused)
})

test('a lock held by another live server is left alone and blocks addChild', () => {
  const other = sleeper()
  const lock = { owner: { pid: other, exe: process.execPath }, children: [] }
  fs.writeFileSync(process.env.RNW_AGENT_LOCK ?? '', JSON.stringify(lock))
  assert.deepEqual(releaseLock(), [])
  assert.throws(() => addChild({ name: 'x', pid: 1, exe: 'x.exe' }), new RegExp(`pid ${other}`))
  process.kill(other)
})

test('a child refused by another live server is stopped, not left running', () => {
  const other = sleeper()
  const child = sleeper()
  fs.writeFileSync(
    process.env.RNW_AGENT_LOCK ?? '',
    JSON.stringify({ owner: { pid: other, exe: process.execPath }, children: [] }),
  )
  assert.throws(
    () => addChild({ name: 'driver', pid: child, exe: process.execPath }),
    /another rnw-agent process .*the rnw-agent cleanup tool/,
  )
  assert.equal(alive(child), false)
  process.kill(other)
})

test('a client run by the server that holds the lock adds its child to that lock', () => {
  const server = sleeper()
  const runner = { name: 'test', pid: 3, exe: 'cmd.exe' }
  fs.writeFileSync(
    process.env.RNW_AGENT_LOCK ?? '',
    JSON.stringify({ owner: { pid: server, exe: process.execPath }, children: [runner] }),
  )
  process.env.RNW_AGENT_LOCK_OWNER = String(server)
  const driver = { name: 'winappdriver', pid: 4, exe: 'WinAppDriver.exe' }
  addChild(driver)
  assert.deepEqual(readLock(), { owner: { pid: server, exe: process.execPath }, children: [runner, driver] })
  process.kill(server)
})

test('lockOwnerEnv names this process, or passes on the lock owner it was given', () => {
  assert.deepEqual(lockOwnerEnv(), { RNW_AGENT_LOCK_OWNER: String(process.pid) })
  process.env.RNW_AGENT_LOCK_OWNER = '1234'
  assert.deepEqual(lockOwnerEnv(), { RNW_AGENT_LOCK_OWNER: '1234' })
})
