// One app window driven through WinAppDriver: launch, read, act, wait, screenshot, record and stop. The MCP tools and the Node client both call it.
import path from 'node:path'
import type { BrowserObject } from 'webdriverio'
import { loadConfig, requireKey, type Config } from './config.js'
import type { Wait } from './client.js'
import { addChild, releaseLock, removeChild } from './lock.js'
import { holdLastFrame, recordingActive, startRecording, stopRecording, type Recording } from './recording.js'
import { saveScreenshot, stamp } from './screenshot.js'
import { toLocator, type Selector } from './selector.js'
import { closeSession, elementById, findId, openSession, waitForAppWindow, type Session } from './session.js'
import { findNode, formatTree, parseTree, type TreeNode } from './tree.js'
import {
  appWindow,
  findPackage,
  listening,
  openApp,
  requireActiveDesktop,
  requireDeveloperMode,
  requireFfmpeg,
  requireWinAppDriver,
  resizeClient,
  stopApp,
  type AppPackage,
} from './windows.js'

export type AppOptions = { cwd: string; configPath?: string }

type Attached = Session & { app: AppPackage; appPid?: number; hwnd: number }

// An Edit can leave the screen between the page source and this read: it then shows no value.
const readValue = async (browser: BrowserObject, id: string) =>
  (await elementById(browser, id)).getAttribute('Value.Value').catch(() => undefined)

const withValues = (browser: BrowserObject, nodes: TreeNode[]): Promise<TreeNode[]> =>
  Promise.all(
    nodes.map(async (node) => ({
      ...node,
      value: node.valueId ? await readValue(browser, node.valueId) : undefined,
      children: await withValues(browser, node.children),
    })),
  )

// WinAppDriver answers page source with an empty body while the screen is changing: read again.
export const settle = async (read: () => Promise<string>, before: string, settleMs: number) => {
  const deadline = Date.now() + settleMs
  const next = () => read().catch(() => before)
  let after = await next()
  while (after === before && Date.now() < deadline) {
    after = await next()
  }
  return after === before ? read() : after
}

export const createApp = (options: AppOptions) => {
  let attached: Attached | undefined
  let recording: Recording | undefined

  const config = () => loadConfig(options.cwd, options.configPath)

  const outputDir = (current: Config) => path.resolve(current.dir, requireKey(current, 'outputDir'))

  const session = (): Attached => {
    if (!attached) {
      throw new Error('no app session: call launch-app first')
    }
    return attached
  }

  const describe = async (root?: Selector) => {
    const { browser } = session()
    const tree = await withValues(browser, parseTree(await browser.getPageSource()))
    if (!root) {
      return formatTree(tree)
    }
    const node = findNode(tree, root)
    if (!node) {
      throw new Error(`no element matches ${JSON.stringify(root)}`)
    }
    return formatTree([node])
  }

  const firstElement = async (selector: Selector) => {
    const { browser } = session()
    const id = await findId(browser, selector)
    if (!id) {
      throw new Error(`no element matches ${JSON.stringify(selector)}`)
    }
    return elementById(browser, id)
  }

  const act = async (action: (browser: BrowserObject) => Promise<unknown>) => {
    const { browser } = session()
    const settleMs = requireKey(config(), 'settleMs')
    requireActiveDesktop()
    const before = await describe()
    await action(browser)
    return settle(describe, before, settleMs)
  }

  const detach = async () => {
    if (attached) {
      await closeSession(attached)
      attached = undefined
    }
  }

  const requireDriver = (current: Config) => {
    const driverPort = requireKey(current, 'driverPort')
    requireActiveDesktop()
    requireWinAppDriver()
    requireDeveloperMode()
    if (listening(driverPort)) {
      throw new Error(`port ${driverPort} (driverPort) is in use: stop what listens on it or pick another driverPort`)
    }
    return driverPort
  }

  const launch = async () => {
    const current = config()
    if (attached) {
      return `Attached to ${attached.app.installLocation}\n\n${await describe()}`
    }
    const windowName = requireKey(current, 'windowName')
    const packageName = requireKey(current, 'packageName')
    const metroPort = requireKey(current, 'metroPort')
    const windowSize = requireKey(current, 'windowSize')
    const driverPort = requireDriver(current)
    if (!listening(metroPort)) {
      throw new Error(`Metro is not listening on port ${metroPort} (metroPort): start it in ${current.dir}`)
    }
    const app = findPackage(packageName)
    const open = appWindow(app.installLocation)
    const window = open ?? (openApp(app.family), await waitForAppWindow(app.installLocation))
    if (!open) {
      addChild({ name: 'app', pid: window.pid, exe: window.exe })
    }
    resizeClient(window.hwnd, windowSize)
    attached = {
      ...(await openSession(driverPort, windowName, window.hwnd)),
      app,
      appPid: open ? undefined : window.pid,
      hwnd: window.hwnd,
    }
    return `Attached to "${windowName}" from ${app.installLocation}\n\n${await describe()}`
  }

  return {
    launch,
    describe,
    detach,

    check: () => {
      requireDriver(config())
      requireFfmpeg()
    },

    stop: async () => {
      const app = attached?.app ?? findPackage(requireKey(config(), 'packageName'))
      const appPid = attached?.appPid
      await detach()
      stopApp(app.installLocation)
      if (appPid) {
        removeChild(appPid)
      }
      return `Stopped the app from ${app.installLocation}`
    },

    screenshot: async () => {
      const current = config()
      const maxEdge = requireKey(current, 'screenshotMaxEdge')
      const dir = outputDir(current)
      requireActiveDesktop()
      return saveScreenshot(await session().browser.takeScreenshot(), dir, maxEdge)
    },

    tap: (selector: Selector) => act(async () => (await firstElement(selector)).click()),

    fill: ({ text, ...selector }: Selector & { text: string }) =>
      act(async () => (await firstElement({ ...selector, role: selector.role ?? 'Edit' })).setValue(text)),

    keyboard: (keys: string[]) => act((browser) => browser.keys(keys)),

    awaitElement: async ({ timeoutMs, gone, ...selector }: Wait) => {
      toLocator(selector)
      const { browser } = session()
      await browser.waitUntil(async () => Boolean(await findId(browser, selector)) !== Boolean(gone), {
        timeout: timeoutMs,
        timeoutMsg: `${JSON.stringify(selector)} ${gone ? 'still shown' : 'not found'} after ${timeoutMs} ms`,
      })
      return describe()
    },

    startRecording: async (file?: string) => {
      const target = file ?? path.join(outputDir(config()), `recording-${stamp()}.mp4`)
      const { hwnd } = session()
      requireActiveDesktop()
      if (recording && recordingActive(recording)) {
        throw new Error(`already recording to ${recording.file}: call screen-recording-stop first`)
      }
      recording = await startRecording(requireFfmpeg(), hwnd, target)
      return recording.file
    },

    stopRecording: async () => {
      if (!recording) {
        throw new Error('no recording: call screen-recording-start first')
      }
      const stopping = recording
      recording = undefined
      const stopSeconds = await stopRecording(stopping)
      const { file } = stopping
      return { file, seconds: holdLastFrame(requireFfmpeg(), file, stopSeconds) }
    },

    cleanup: async () => {
      await detach()
      recording = undefined
      return releaseLock()
    },
  }
}
