// Drives `node dist/rnw-agent.mjs mcp` through an MCP SDK Client and checks every server stdout line is JSON-RPC.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { serializeMessage } from '@modelcontextprotocol/sdk/shared/stdio.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { JSONRPCMessageSchema, type JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js'
import { loadConfig, requireKey, type Config } from '../src/config.js'
import { pngSize } from '../src/screenshot.js'
import { WINDOW_WAIT_MS } from '../src/session.js'
import { desktopState, listening } from '../src/windows.js'

const EXIT_WAIT_MS = 10_000

const args = process.argv.slice(2)
const configFlag = args.indexOf('--config')
const configPath = configFlag >= 0 ? args[configFlag + 1] : undefined
const cli = path.resolve(import.meta.dirname, '..', 'dist', 'rnw-agent.mjs')

const server = spawn(process.execPath, [cli, 'mcp', ...(configPath ? ['--config', configPath] : [])], {
  stdio: ['pipe', 'pipe', 'inherit'],
})
const badLines: string[] = []
const exited = new Promise<number | null>((resolve) => server.once('exit', resolve))

const parseJson = (line: string): unknown => {
  try {
    return JSON.parse(line)
  } catch {
    return undefined
  }
}

const transport: Transport = {
  start: async () => {
    readline.createInterface({ input: server.stdout }).on('line', (line) => {
      const parsed = JSONRPCMessageSchema.safeParse(parseJson(line))
      if (parsed.success) {
        transport.onmessage?.(parsed.data)
      } else {
        badLines.push(line)
      }
    })
  },
  send: async (message: JSONRPCMessage) => {
    server.stdin.write(serializeMessage(message))
  },
  close: async () => {
    server.stdin.end()
  },
}

type CallResult = { isError?: boolean; content: { type: string; text?: string; data?: string }[] }

const client = new Client({ name: 'rnw-agent-smoke', version: '0.1.0' })

const call = async (name: string, toolArgs: Record<string, unknown> = {}) => {
  const result = (await client.callTool({ name, arguments: toolArgs })) as CallResult
  const summary = result.content.map((item) => (item.type === 'text' ? item.text : `[${item.type}]`)).join(' ')
  console.info(`${name}${result.isError ? ' (error)' : ''}: ${summary.split('\n').slice(0, 12).join('\n  ')}`)
  return result
}

const deviceConfig = (): Config | string => {
  try {
    const config = loadConfig(process.cwd(), configPath)
    const state = desktopState()
    return state === 'Active' ? config : `the desktop session is ${state}, not Active`
  } catch (error) {
    return `no config: ${(error as Error).message}`
  }
}

const leftovers = (driverPort: number) => {
  const tasks = execFileSync('tasklist', { encoding: 'utf8' }).match(/^.*(WinAppDriver|ffmpeg).*$/gim) ?? []
  return listening(driverPort) ? [...tasks, `port ${driverPort} listening`] : tasks
}

const textOf = (result: CallResult) => result.content[0]?.text ?? ''

const attachedChecks = async (config: Config) => {
  const launched = await call('launch-app')
  assert.ok(!launched.isError, 'launch-app failed')
  const installLocation = textOf(launched).match(/ from (.+)$/m)?.[1] ?? ''
  assert.ok(fs.existsSync(installLocation), `launch-app named no install path: "${installLocation}"`)

  const home = await call('await-ui-element', { name: 'Setup', role: 'Button', timeoutMs: WINDOW_WAIT_MS })
  assert.ok(!home.isError, 'no Setup button on Home')

  const shot = await call('screenshot')
  const image = shot.content.find((item) => item.type === 'image')
  assert.ok(image?.data, 'screenshot returned no image')
  const { width, height } = pngSize(Buffer.from(image.data, 'base64'))
  const maxEdge = requireKey(config, 'screenshotMaxEdge')
  assert.ok(Math.max(width, height) <= maxEdge, `screenshot ${width}x${height} is over ${maxEdge}`)

  const described = await call('describe')
  assert.ok(!described.isError)
  assert.equal(textOf(described), textOf(home), 'describe differs from the await-ui-element tree')
}

const actChecks = async () => {
  const missing = await call('await-ui-element', { name: 'NoSuchButton', timeoutMs: 2000 })
  assert.ok(missing.isError, 'await-ui-element passed for a missing element')
  assert.match(textOf(missing), /not found after 2000 ms/)

  assert.ok(!(await call('screen-recording-start')).isError, 'screen-recording-start failed')
  const tapped = await call('gesture-tap', { name: 'Setup', role: 'Button' })
  assert.ok(!tapped.isError, 'gesture-tap failed')
  assert.match(textOf(tapped), /Edit "Instance"/)
  assert.match(textOf(tapped), /Button "Login"/)

  const gone = await call('await-ui-element', { name: 'Setup', role: 'Button', gone: true, timeoutMs: 2000 })
  assert.ok(!gone.isError, 'the Setup button is still shown on Setup')

  assert.ok(!(await call('fill', { name: 'Instance', text: 'demo' })).isError, 'fill failed')
  assert.match(textOf(await call('describe')), /Edit "Instance" .*= "demo"/)

  const typed = await call('keyboard', { keys: ['End', 'Backspace'] })
  assert.match(textOf(typed), /Edit "Instance" .*= "dem"/)

  const [, video, seconds] = textOf(await call('screen-recording-stop')).match(/^(.+\.mp4) \((.+) s\)$/) ?? []
  assert.ok(video && fs.existsSync(video), `no recording at "${video}"`)
  assert.ok(Number(seconds) > 0, `recording duration ${seconds}`)
}

const closedStdinLeavesNothing = async (driverPort: number) => {
  await transport.close()
  const deadline = Date.now() + EXIT_WAIT_MS
  let left = leftovers(driverPort)
  while (left.length && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500))
    left = leftovers(driverPort)
  }
  assert.deepEqual(left, [], `left ${EXIT_WAIT_MS} ms after stdin closed`)
}

await client.connect(transport)
const tools = (await client.listTools()).tools.map((tool) => tool.name).sort()
console.info(`tools: ${tools.join(', ')}`)
assert.deepEqual(tools, [
  'await-ui-element',
  'cleanup',
  'describe',
  'fill',
  'gesture-tap',
  'keyboard',
  'launch-app',
  'run-test',
  'screen-recording-start',
  'screen-recording-stop',
  'screenshot',
  'stop-app',
])

assert.match(textOf(await call('describe')), /call launch-app first/)

const device = deviceConfig()
let stdinClosed = false
if (typeof device === 'string') {
  console.info(`device calls skipped: ${device}`)
  if (!configPath) {
    assert.match(textOf(await call('launch-app')), /rnw-agent\.config\.json/)
  }
} else if (!listening(requireKey(device, 'metroPort'))) {
  const metroPort = requireKey(device, 'metroPort')
  const failed = await call('launch-app')
  assert.ok(failed.isError, 'launch-app passed with Metro stopped')
  assert.match(textOf(failed), new RegExp(`port ${metroPort}\\b`))
} else {
  await attachedChecks(device)
  await actChecks()
  await closedStdinLeavesNothing(requireKey(device, 'driverPort'))
  stdinClosed = true
}

if (!stdinClosed) {
  await call('cleanup')
  await transport.close()
}
const code = await Promise.race([
  exited,
  new Promise((resolve) => setTimeout(() => resolve('timeout'), EXIT_WAIT_MS).unref()),
])
assert.notEqual(code, 'timeout', `server still running ${EXIT_WAIT_MS} ms after stdin closed`)
assert.deepEqual(badLines, [], 'server wrote non-JSON-RPC lines to stdout')
console.info('smoke: PASS')
