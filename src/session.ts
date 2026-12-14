// Starts WinAppDriver and attaches a window session to the app: a root session finds the window, then hands over.
import { spawn, type ChildProcess } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { setTimeout as sleep } from 'node:timers/promises'
import { remote, type BrowserObject, type RemoteOptions } from 'webdriverio'
import { addChild, removeChild } from './lock.js'
import { toLocator, type Selector } from './selector.js'
import { appWindow, killTree, WINAPPDRIVER, type AppWindow } from './windows.js'

export const WINDOW_WAIT_MS = 120_000
const WINDOW_POLL_MS = 2000
const ELEMENT_KEY = 'element-6066-11e4-a52e-4f735466cecf' // webdriverio's key for an element reference

export type Session = { driver: ChildProcess; browser: BrowserObject }

const stopDriver = (driver: ChildProcess) => {
  if (driver.pid) {
    killTree(driver.pid)
    removeChild(driver.pid)
  }
}

const spawnWinAppDriver = (port: number): Promise<ChildProcess> =>
  new Promise((resolve, reject) => {
    const driver = spawn(WINAPPDRIVER, [String(port)], { stdio: 'pipe', windowsHide: true })
    if (driver.pid) {
      addChild({ name: 'winappdriver', pid: driver.pid, exe: WINAPPDRIVER })
    }
    const fail = (message: string) => {
      clearTimeout(deadline)
      stopDriver(driver)
      reject(new Error(message))
    }
    const deadline = setTimeout(() => fail(`WinAppDriver did not start within ${WINDOW_WAIT_MS} ms`), WINDOW_WAIT_MS)
    const decoder = new StringDecoder('utf16le')
    let banner = ''
    let ready = false
    // WinAppDriver logs every request to stdout: the listener stays for the session so the pipe never fills.
    driver.stdout.on('data', (data: Buffer) => {
      if (ready) {
        return
      }
      banner += decoder.write(data)
      if (banner.includes('Press ENTER to exit.')) {
        ready = true
        clearTimeout(deadline)
        driver.off('exit', exitedEarly)
        resolve(driver)
      } else if (banner.includes('Failed to initialize')) {
        fail(`WinAppDriver failed to start on port ${port}: ${banner.trim()}`)
      }
    })
    driver.stderr.on('data', (data: Buffer) => console.error(data.toString()))
    driver.once('error', (error) => fail(`WinAppDriver did not start: ${error.message}`))
    const exitedEarly = (code: number | null) => fail(`WinAppDriver exited with code ${code} before it was ready`)
    driver.once('exit', exitedEarly)
  })

const options = (port: number, capabilities: Record<string, string>): RemoteOptions => {
  const winAppDriverCapabilities: Record<string, string | boolean> = {
    ...capabilities,
    'ms:experimental-webdriver': true,
  }
  return {
    hostname: '127.0.0.1',
    port,
    logLevel: 'silent',
    connectionRetryCount: 0,
    capabilities: winAppDriverCapabilities,
  }
}

const findWindow = async (root: BrowserObject, windowName: string, hwnd: number): Promise<boolean> => {
  const deadline = Date.now() + WINDOW_WAIT_MS
  while (Date.now() < deadline) {
    for (const window of await root.$$('//Window')) {
      const name = await window.getAttribute('Name')
      if (name === windowName && Number(await window.getAttribute('NativeWindowHandle')) === hwnd) {
        return true
      }
    }
    await sleep(WINDOW_POLL_MS)
  }
  return false
}

export const waitForAppWindow = async (installLocation: string): Promise<AppWindow> => {
  const deadline = Date.now() + WINDOW_WAIT_MS
  while (Date.now() < deadline) {
    const window = appWindow(installLocation)
    if (window) {
      return window
    }
    await sleep(WINDOW_POLL_MS)
  }
  throw new Error(`no window from ${installLocation} after ${WINDOW_WAIT_MS} ms`)
}

export const openSession = async (port: number, windowName: string, hwnd: number): Promise<Session> => {
  const driver = await spawnWinAppDriver(port)
  try {
    const root = await remote(options(port, { app: 'Root' }))
    const found = await findWindow(root, windowName, hwnd)
    await root.deleteSession()
    if (!found) {
      throw new Error(`no window named "${windowName}" with handle 0x${hwnd.toString(16)} after ${WINDOW_WAIT_MS} ms`)
    }
    const browser = await remote(options(port, { appTopLevelWindow: `0x${hwnd.toString(16)}` }))
    return { driver, browser }
  } catch (error) {
    stopDriver(driver)
    throw error
  }
}

export const closeSession = async ({ driver, browser }: Session) => {
  await browser.deleteSession().catch((error: Error) => console.error(`deleteSession: ${error.message}`))
  stopDriver(driver)
}

export const elementById = (browser: BrowserObject, id: string) => browser.$({ [ELEMENT_KEY]: id })

// findElements with XPath returns [] on a WinAppDriver 1.2.1 window session; findElement works, and answers a miss with { error }.
export const findId = async (browser: BrowserObject, selector: Selector): Promise<string | undefined> => {
  const { using, value } = toLocator(selector)
  const found = (await browser.findElement(using, value)) as unknown as { ELEMENT?: string }
  return found.ELEMENT
}
