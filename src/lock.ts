// The lock file of every child process rnw-agent starts, so a crashed server's children can still be stopped.
import fs from 'node:fs'
import path from 'node:path'
import { exePath, killTree } from './windows.js'

export type Child = { name: string; pid: number; exe: string }

export type Lock = { owner: { pid: number; exe: string }; children: Child[] }

const lockPath = () => process.env.RNW_AGENT_LOCK ?? path.join(process.env.LOCALAPPDATA ?? '', 'rnw-agent', 'lock.json')

const sameExe = (pid: number, exe: string) => exePath(pid).toLowerCase() === exe.toLowerCase()

const readLock = (): Lock | undefined => {
  if (!fs.existsSync(lockPath())) {
    return undefined
  }
  try {
    return JSON.parse(fs.readFileSync(lockPath(), 'utf8'))
  } catch (error) {
    console.error(`rnw-agent: ${lockPath()} is not valid JSON, so it is ignored: ${(error as Error).message}`)
    return undefined
  }
}

// Through a temp file: a reader never sees a half-written lock.
const writeLock = (lock: Lock) => {
  fs.mkdirSync(path.dirname(lockPath()), { recursive: true })
  const temp = `${lockPath()}.${process.pid}.tmp`
  fs.writeFileSync(temp, JSON.stringify(lock, null, 2))
  fs.renameSync(temp, lockPath())
}

const LOCK_OWNER_ENV = 'RNW_AGENT_LOCK_OWNER' // the pid whose lock this process's children join

const ownerPid = () => Number(process.env[LOCK_OWNER_ENV]) || process.pid

export const lockOwnerEnv = () => ({ [LOCK_OWNER_ENV]: String(ownerPid()) })

const ownedByOtherServer = (lock: Lock) => lock.owner.pid !== ownerPid() && sameExe(lock.owner.pid, lock.owner.exe)

export const stopChildren = (children: Child[]): Child[] => {
  const alive = children.filter((child) => sameExe(child.pid, child.exe))
  alive.forEach((child) => killTree(child.pid))
  return alive
}

export const addChild = (child: Child) => {
  const lock = readLock() ?? { owner: { pid: process.pid, exe: process.execPath }, children: [] }
  if (ownedByOtherServer(lock)) {
    stopChildren([child])
    throw new Error(
      `another rnw-agent process (pid ${lock.owner.pid}) holds ${lockPath()}: call the rnw-agent cleanup tool, or run node dist/rnw-agent.mjs cleanup in the rnw-agent folder`,
    )
  }
  const owner = lock.owner.pid === ownerPid() ? lock.owner : { pid: process.pid, exe: process.execPath }
  writeLock({ owner, children: [...lock.children, child] })
}

export const removeChild = (pid: number) => {
  const lock = readLock()
  if (!lock || ownedByOtherServer(lock)) {
    return
  }
  const children = lock.children.filter((child) => child.pid !== pid)
  if (children.length) {
    writeLock({ ...lock, children })
  } else {
    fs.rmSync(lockPath(), { force: true })
  }
}

export const childList = (children: Child[]) =>
  children.length ? children.map((child) => `${child.name} (pid ${child.pid})`).join(', ') : 'nothing to stop'

export const stopAll = (): Child[] => {
  const lock = readLock()
  const stopped = lock ? stopChildren(lock.children) : []
  fs.rmSync(lockPath(), { force: true })
  return stopped
}

export const releaseLock = (): Child[] => {
  const lock = readLock()
  return lock && !ownedByOtherServer(lock) ? stopAll() : []
}
