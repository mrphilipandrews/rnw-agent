// The MCP tool registry: launch, describe, screenshot, act, wait, record, run-test and cleanup for one app window.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import packageJson from '../package.json' with { type: 'json' }
import { createApp, type AppOptions } from './app.js'
import { loadConfig, requireKey, CONFIG_FILE } from './config.js'
import { childList } from './lock.js'
import { runTestCommand } from './run-test.js'
import { selectorSchema, selectorShape } from './selector.js'

const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] })

export const createServer = (options: AppOptions) => {
  const server = new McpServer({ name: 'rnw-agent', version: packageJson.version })
  const app = createApp(options)

  server.registerTool(
    'launch-app',
    {
      description:
        `Opens the app from ${CONFIG_FILE} if it is not open, attaches to its window, sizes it to windowSize and returns the UI tree. ` +
        'Needs Metro running and an Active desktop session.',
    },
    async () => text(await app.launch()),
  )

  server.registerTool(
    'stop-app',
    { description: 'Closes the window session, its WinAppDriver and the app.' },
    async () => text(await app.stop()),
  )

  server.registerTool(
    'describe',
    {
      description:
        'Returns the UI tree, one line per element: ControlType "Name" #AutomationId (x,y widthxheight) = "value" ' +
        'disabled, where = "value" is an Edit\'s text and disabled shows only when not enabled. ' +
        'Give root to return only the first matching element and its children.',
      inputSchema: { root: selectorSchema.optional() },
    },
    async ({ root }) => text(await app.describe(root)),
  )

  server.registerTool(
    'screenshot',
    { description: 'Returns a PNG of the app window, scaled to screenshotMaxEdge, and the path it is saved at.' },
    async () => {
      const shot = await app.screenshot()
      return {
        content: [
          { type: 'image' as const, data: shot.png.toString('base64'), mimeType: 'image/png' },
          { type: 'text' as const, text: `${shot.file} (${shot.width}x${shot.height})` },
        ],
      }
    },
  )

  server.registerTool(
    'gesture-tap',
    {
      description: 'Clicks the first element that matches and returns the UI tree once it changes (or after settleMs).',
      inputSchema: selectorShape,
    },
    async (selector) => text(await app.tap(selector)),
  )

  server.registerTool(
    'fill',
    {
      description:
        'Replaces the text of the first matching Edit (role defaults to Edit) and returns the UI tree after.',
      inputSchema: { ...selectorShape, text: z.string() },
    },
    async (input) => text(await app.fill(input)),
  )

  server.registerTool(
    'keyboard',
    {
      description:
        'Sends keys to the focused element, in order: characters, or WebDriver key names such as Enter, Tab, ' +
        'Backspace, End. Returns the UI tree after.',
      inputSchema: { keys: z.array(z.string().min(1)).min(1) },
    },
    async ({ keys }) => text(await app.keyboard(keys)),
  )

  server.registerTool(
    'await-ui-element',
    {
      description:
        'Waits until an element matches (or, with gone, until none does), then returns the UI tree. ' +
        'Fails after timeoutMs.',
      inputSchema: { ...selectorShape, timeoutMs: z.number().int().positive(), gone: z.boolean().optional() },
    },
    async (wait) => text(await app.awaitElement(wait)),
  )

  server.registerTool(
    'screen-recording-start',
    { description: 'Starts an mp4 recording of the app window (ffmpeg gfxcapture) in outputDir.' },
    async () => text(`Recording to ${await app.startRecording()}`),
  )

  server.registerTool(
    'screen-recording-stop',
    { description: 'Stops the recording and returns the mp4 path and its duration in seconds.' },
    async () => {
      const { file, seconds } = await app.stopRecording()
      return text(`${file} (${seconds} s)`)
    },
  )

  server.registerTool(
    'run-test',
    {
      description:
        "Closes the app session and its WinAppDriver, then runs the config's testCommand for one test from the " +
        'config folder. Returns PASS or FAIL, the video path it printed and its output.',
      inputSchema: {
        test: z
          .string()
          .regex(/^[\w-]+$/)
          .describe('test name, e.g. open-setup'),
      },
    },
    async ({ test }, { signal }) => {
      const current = loadConfig(options.cwd, options.configPath)
      const command = requireKey(current, 'testCommand')
      await app.detach()
      const { verdict, video, output } = await runTestCommand(command, current.dir, test, signal)
      return {
        ...text([`${verdict} ${test}`, video && `video ${video}`, output].filter(Boolean).join('\n')),
        isError: verdict !== 'PASS',
      }
    },
  )

  server.registerTool(
    'cleanup',
    { description: 'Closes the session and stops every process rnw-agent started, including any left by a crash.' },
    async () => text(`Stopped: ${childList(await app.cleanup())}`),
  )

  return server
}
