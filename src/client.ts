// The Node client for e2e tests: the app driver the MCP tools use, for the app in the nearest rnw-agent.config.json.
import { createApp } from './app.js'
import { addChild as addLockChild, lockOwnerEnv as ownerEnv, removeChild, stopAll, stopChildren } from './lock.js'
import { appPackages as findAppPackages, listening as portListening, stopApp as stopAppProcesses } from './windows.js'

export type Selector = { id?: string; name?: string; role?: string }

export type Wait = Selector & { timeoutMs: number; gone?: boolean }

export type AppPackage = { family: string; installLocation: string }

export type Child = { name: string; pid: number; exe: string }

export type Client = {
  check: () => void
  launch: () => Promise<string>
  stop: () => Promise<string>
  describe: (root?: Selector) => Promise<string>
  screenshot: () => Promise<{ file: string; png: Uint8Array; width: number; height: number }>
  tap: (selector: Selector) => Promise<string>
  fill: (input: Selector & { text: string }) => Promise<string>
  keyboard: (keys: string[]) => Promise<string>
  awaitElement: (wait: Wait) => Promise<string>
  startRecording: (file?: string) => Promise<string>
  stopRecording: () => Promise<{ file: string; seconds: number }>
}

export const appPackages: (packageName: string) => AppPackage[] = findAppPackages

export const stopApp: (installLocation: string) => string = stopAppProcesses

export const listening: (port: number) => boolean = portListening

export const addChild: (child: Child) => void = addLockChild

export const stopChild = (child: Child): void => {
  stopChildren([child])
  removeChild(child.pid)
}

export const lockOwnerEnv: () => Record<string, string> = ownerEnv

export const cleanup = (): Child[] => stopAll()

export const connect = ({ cwd = process.cwd(), configPath }: { cwd?: string; configPath?: string } = {}): Client => {
  const app = createApp({ cwd, configPath })
  return {
    check: app.check,
    launch: app.launch,
    stop: app.stop,
    describe: app.describe,
    screenshot: app.screenshot,
    tap: app.tap,
    fill: app.fill,
    keyboard: app.keyboard,
    awaitElement: app.awaitElement,
    startRecording: app.startRecording,
    stopRecording: app.stopRecording,
  }
}
