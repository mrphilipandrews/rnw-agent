# rnw-agent

**rnw-agent** is an MCP server that lets a coding agent look at, drive, record and test a
[React Native Windows](https://microsoft.github.io/react-native-windows/) (Fabric) app on the Windows PC it runs on.
It does for one React Native Windows window what [argent](https://www.npmjs.com/package/@swmansion/argent) does for
iOS and Android: the agent launches the app, reads the UI tree, taps and types, waits for elements, takes
screenshots, records a video and runs the app's own e2e test.

It drives the app through WinAppDriver and `webdriverio`, the same stack as `@react-native-windows/automation`. It
ships as a Claude Code plugin: the MCP server plus a skill that tells the agent how to use it.

```sh
claude plugin marketplace add mrphilipandrews/rnw-agent
claude plugin install rnw-agent@rnw-agent
```

## What it does

- **Look:** the UI Automation tree of the app window, one element per line, with role, name, `testID`, bounds,
  disabled state and an Edit's text. A PNG screenshot of the window.
- **Interact:** click an element, replace an Edit's text, send keys. Each action returns the tree after it changes.
- **Wait:** until an element appears or goes, with a timeout.
- **Record:** an mp4 of the app window with ffmpeg.
- **Test:** run the app's own e2e runner for one test and read PASS or FAIL and the video path from its output.
  The runner's tests can drive the app with the same driver, through the Node client.
- **Clean up:** every process rnw-agent starts is kept in a lock file and stopped on `cleanup`, on exit, or on the
  next start after a crash.

## Supported platforms

| Target                                                         | Supported      |
| -------------------------------------------------------------- | -------------- |
| React Native Windows, New Architecture (Fabric), Appx-packaged | Yes            |
| Other Windows apps                                             | Not tested     |
| iOS, Android, web, macOS                                       | No: use argent |

One app window per server. Dialogs in another top-level window are not in the tree.

## Requirements

- Windows 10 or 11, Node.js 22 or later.
- **WinAppDriver 1.2.1:** `winget install Microsoft.WindowsApplicationDriver`.
- **Developer Mode on:** Settings > System > For developers. WinAppDriver needs it.
- **ffmpeg with the `gfxcapture` filter**, for recordings and scaled screenshots: `winget install Gyan.FFmpeg`.
- **A connected, rendered desktop.** `query user` must show `Active`, and the screen must be unlocked. rnw-agent
  reads the English state words of `query user` (`Active`, `Disc`), so a Windows display language whose `query user`
  prints other words reads as not Active. On a remote
  desktop, keep the RDP window on screen and **not minimised**: a minimised client stops rendering, and screenshots
  and clicks then fail.
- **Metro running** for the app. rnw-agent checks Metro but never starts it.
- **The app installed** as an Appx package (for a React Native Windows app, `yarn windows` once), with the
  Application Id `App` in its manifest (the React Native Windows template default): `launch-app` opens
  `shell:AppsFolder\<family>!App`.

## Quick start

1. Install the requirements above.
2. Install the plugin (below).
3. Put an `rnw-agent.config.json` in your project root (see [Config](#config)).
4. Check the setup from the project root: `node <plugin folder>/dist/rnw-agent.mjs doctor`. It lists every check
   that fails, with the fix.
5. Start Metro, then ask the agent: "Launch the app and take a screenshot."

## Install as a Claude Code plugin

This repo is a Claude Code plugin and its own one-plugin marketplace. One install adds the MCP server and the
`rnw-agent` skill. The server is one committed file, `dist/rnw-agent.mjs`, with every dependency bundled, so the
install runs no build and needs no `node_modules`.

From GitHub:

```sh
claude plugin marketplace add mrphilipandrews/rnw-agent
claude plugin install rnw-agent@rnw-agent
```

From a local clone, for one project (run in the project's folder):

```sh
claude plugin marketplace add <path-to-rnw-agent> --scope local
claude plugin install rnw-agent@rnw-agent --scope local
```

A marketplace added from a local path loads the plugin in place: a `git pull` in the clone takes effect at the next
session. Use `--scope user` on both lines for every project.

To offer it to everyone who clones a project, commit this to the project's `.claude/settings.json`:

```json
{
  "extraKnownMarketplaces": {
    "rnw-agent": { "source": { "source": "github", "repo": "mrphilipandrews/rnw-agent" } }
  },
  "enabledPlugins": { "rnw-agent@rnw-agent": true }
}
```

The tools are named `mcp__plugin_rnw-agent_rnw-agent__<tool>`. Use that name in permission rules, for example
`--allowedTools "mcp__plugin_rnw-agent_rnw-agent__*"`. Note that `--strict-mcp-config` skips plugin servers too.

No `env` block and no timeout are needed. Claude Code passes its whole environment to a stdio server, and `run-test`
(about a minute) is well inside its default tool-call limit.

## Without the plugin

Any MCP client can run the server over stdio:

```sh
yarn install                       # dev tools only; dist/rnw-agent.mjs is committed, run yarn build after a change
node dist/rnw-agent.mjs mcp        # serve the tools over stdio
node dist/rnw-agent.mjs mcp --config path/to/rnw-agent.config.json
node dist/rnw-agent.mjs doctor     # check every requirement and the config; exits 1 if one fails
node dist/rnw-agent.mjs cleanup    # stop every process a crashed server left
```

In a project's `.mcp.json`, with paths relative to the folder Claude Code starts in:

```json
{
  "mcpServers": {
    "rnw-agent": {
      "type": "stdio",
      "command": "node",
      "args": ["path/to/rnw-agent/dist/rnw-agent.mjs", "mcp", "--config", "path/to/app/rnw-agent.config.json"]
    }
  }
}
```

The tools are then named `mcp__rnw-agent__<tool>`. Copy `skills/rnw-agent/` into the project's `.claude/skills/`
so agents load the rules before they use the tools.

## How agents use it

The `rnw-agent` skill ([skills/rnw-agent/SKILL.md](skills/rnw-agent/SKILL.md)) loads before the first tool call. It
tells the agent to:

1. Check `query user` shows `Active` once per session.
2. `launch-app`, then read the tree. Act with `gesture-tap`, `fill` and `keyboard`; each returns the tree after the
   action, so no extra `describe` is needed.
3. Take targets from the tree, never from screenshot pixels. Use `screenshot` only when the look matters.
4. Wait with `await-ui-element`, not a loop of screenshots.
5. Call `cleanup` when done.

### Selectors

Every element tool takes `{ id?, name?, role? }`; give at least one. The first match wins.

| Field  | UI Automation property | React Native source          |
| ------ | ---------------------- | ---------------------------- |
| `id`   | AutomationId           | `testID`                     |
| `name` | Name                   | `accessibilityLabel` or text |
| `role` | ControlType            | `Button`, `Edit`, `Text`, …  |

A plain `View` is not in the tree unless it is `accessible` or has an `accessibilityLabel`.

## Tools

| Tool                     | Arguments                                     | Does                                                                                                     |
| ------------------------ | --------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `launch-app`             | none                                          | Opens the app if it is not open, attaches to its window, returns the install path and the UI tree        |
| `stop-app`               | none                                          | Closes the session, its WinAppDriver and the app                                                         |
| `describe`               | `root?` (selector)                            | The UI tree, or one element and its children                                                             |
| `screenshot`             | none                                          | PNG of the window, scaled to `screenshotMaxEdge`, and the path it is saved at                            |
| `gesture-tap`            | `id?`, `name?`, `role?`                       | Clicks the first match; returns the tree once it changes, or after `settleMs`                            |
| `fill`                   | `id?`, `name?`, `role?`, `text`               | Replaces the text of the first matching Edit (`role` defaults to `Edit`); returns the tree after         |
| `keyboard`               | `keys` (string array)                         | Sends characters or WebDriver key names (`Enter`, `Tab`, `Backspace`, `End`) to the focused element      |
| `await-ui-element`       | `id?`, `name?`, `role?`, `timeoutMs`, `gone?` | Waits until an element matches, or with `gone` until none does; returns the tree                         |
| `screen-recording-start` | none                                          | Starts an mp4 recording of the window in `outputDir`; one at a time                                      |
| `screen-recording-stop`  | none                                          | Stops it; returns the mp4 path and its length in seconds                                                 |
| `run-test`               | `test` (letters, digits, `_`, `-`)            | Closes the session, runs `testCommand` for one test, returns PASS or FAIL, the video path and the output |
| `cleanup`                | none                                          | Closes the session and stops every process rnw-agent started, including any left by a crash              |

There is no scroll or swipe tool, and no JS debugger, component tree or profiler: only UI Automation.

## Config

`rnw-agent.config.json`, one per app. The server uses `--config` when given; otherwise the first
`rnw-agent.config.json` found from the folder it starts in upward. As a plugin, it starts in the folder Claude Code
started in, so put the config in the project root.

Paths are relative to the config file's folder. No key has a default: a tool that needs a missing key fails and
names it. Unknown keys are an error.

| Key                 | Used by                                | Meaning                                                                         |
| ------------------- | -------------------------------------- | ------------------------------------------------------------------------------- |
| `windowName`        | `launch-app`                           | `Name` of the app's top-level window                                            |
| `packageName`       | `launch-app`, `stop-app`               | Appx package name (`Get-AppxPackage <name>`)                                    |
| `metroPort`         | `launch-app`                           | Port Metro listens on; checked before launch                                    |
| `driverPort`        | `launch-app`                           | rnw-agent's own WinAppDriver port                                               |
| `screenshotMaxEdge` | `screenshot`                           | Longest edge of a returned screenshot, in px; larger shots are scaled down      |
| `settleMs`          | `gesture-tap`, `fill`, `keyboard`      | After an action, how long to wait for the UI tree to change                     |
| `testCommand`       | `run-test`                             | Shell command run from the config folder; `{test}` is replaced by the test name |
| `outputDir`         | `screenshot`, `screen-recording-start` | Where screenshots and recordings go                                             |
| `windowSize`        | `launch-app`                           | `{ width, height }` of the window's client area in px, set on every launch      |

Example:

```json
{
  "windowName": "MyApp",
  "packageName": "my-app",
  "metroPort": 8081,
  "driverPort": 4724,
  "screenshotMaxEdge": 1280,
  "settleMs": 2000,
  "testCommand": "node scripts/e2e.js {test}",
  "outputDir": "test-results/rnw-agent",
  "windowSize": { "width": 1280, "height": 800 }
}
```

The lock file of child processes is `%LOCALAPPDATA%\rnw-agent\lock.json`; set `RNW_AGENT_LOCK` to move it.

## Running e2e tests (`run-test`)

`run-test` does not run Jest itself. It runs your app's own runner, `testCommand`, with `{test}` replaced by the
test name, and reads its output:

- The verdict is the last `PASS` or `FAIL` word in the output. A Jest run prints one per test file.
- The video is the first Windows path ending in `.mp4` in the output, if any.
- The tool result is an error unless the verdict is `PASS` and the command exits with code 0. A `PASS` with
  another exit code is reported as `PASS (exit code N)`.

A typical runner runs one Jest test file that drives the app through the [Node client](#node-client-for-tests),
for example `"testCommand": "npx jest e2e/{test}-test.ts"`. rnw-agent closes its own session and WinAppDriver first,
so the test's client can start its own on the same `driverPort`. The test command gets `RNW_AGENT_LOCK_OWNER` set to
the server's process id: a client under it adds its WinAppDriver, ffmpeg and app to the server's lock file instead
of being refused as a second server, so `cleanup` also stops what a cancelled test left. It takes about a minute.
After it, call `launch-app` again to go on driving the app.

## Node client for tests

`rnw-agent/client` (`dist/client.cjs`, types in `dist/client.d.ts`) is the driver behind the tools, for an e2e test
written in Jest or any Node test runner. A test and an agent then use one driver, one selector model and one
recorder. It is CommonJS, so Jest loads it without its experimental ESM mode, and it bundles every dependency.

Install as a dev dependency of the app. `dist/` is committed, so the install runs no build:

```json
{
  "devDependencies": {
    "rnw-agent": "github:mrphilipandrews/rnw-agent"
  }
}
```

The package installs on any OS, so a CI on Linux can install the app's dependencies, but it only runs on Windows.

```ts
import { connect } from 'rnw-agent/client'

const app = connect() // reads the first rnw-agent.config.json from process.cwd() upward; or connect({ cwd, configPath })

beforeAll(async () => {
  await app.launch()
  await app.startRecording('test-results/setup.mp4')
})

afterAll(async () => {
  await app.stop() // closes the window first: that ends the capture with its last screen
  await app.stopRecording()
})

test('Setup opens the Setup screen', async () => {
  await app.tap({ name: 'Setup', role: 'Button' })
  await app.awaitElement({ name: 'Instance', role: 'Edit', timeoutMs: 30000 })
})
```

| Method                                            | Tool                     | Returns                                                                                                                      |
| ------------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `check()`                                         | —                        | nothing; throws when the desktop is not Active, WinAppDriver, Developer Mode or ffmpeg is missing, or `driverPort` is in use |
| `launch()`                                        | `launch-app`             | the install path and the UI tree                                                                                             |
| `stop()`                                          | `stop-app`               | the install path it stopped                                                                                                  |
| `describe(root?)`                                 | `describe`               | the UI tree                                                                                                                  |
| `screenshot()`                                    | `screenshot`             | `{ file, png, width, height }`                                                                                               |
| `tap(selector)`                                   | `gesture-tap`            | the UI tree after                                                                                                            |
| `fill({ ...selector, text })`                     | `fill`                   | the UI tree after                                                                                                            |
| `keyboard(keys)`                                  | `keyboard`               | the UI tree after                                                                                                            |
| `awaitElement({ ...selector, timeoutMs, gone? })` | `await-ui-element`       | the UI tree; throws after `timeoutMs`                                                                                        |
| `startRecording(file?)`                           | `screen-recording-start` | the mp4 path; `outputDir` when no file given                                                                                 |
| `stopRecording()`                                 | `screen-recording-stop`  | `{ file, seconds }`                                                                                                          |

Each method throws where the tool returns an error. The client also exports helpers for a test runner:

| Export                         | Does                                                                                                                                                                    |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `appPackages(name)`            | the registered Appx packages with that name: `{ family, installLocation }[]`                                                                                            |
| `stopApp(installLocation)`     | closes the app's processes                                                                                                                                              |
| `listening(port)`              | `true` when something listens on the port                                                                                                                               |
| `addChild({ name, pid, exe })` | records a process the runner started in rnw-agent's lock file, so `cleanup` stops it after a crash; throws (and stops it) when another rnw-agent process holds the lock |
| `stopChild(child)`             | stops a recorded process, only while its pid still runs `exe`, and takes it out of the lock file                                                                        |
| `lockOwnerEnv()`               | the environment variable to pass to a child process (the test runner), so its clients join this process's lock file                                                     |
| `cleanup()`                    | stops every process in the lock file and deletes it, as the `cleanup` tool does; returns what it stopped                                                                |

The window sends a frame only when it changes, so a still last screen is one frame in the capture. The stop clones
that frame up to the stop time, so the video lasts until the stop. Close the app window before the stop (`stop()`,
then `stopRecording()`) to keep every frame: a stop with `q` alone, as `screen-recording-stop` does on an open
window, loses about the last second of change.

## Troubleshooting

| Symptom                                                                   | Cause and fix                                                                                                                                                                |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `An unknown error occurred in the remote end` on screenshot, tap or fill  | The RDP window is minimised, so the desktop does not render. Restore it. Retrying does not help.                                                                             |
| `the desktop session is Disc, not Active`                                 | The remote desktop is disconnected or the screen is locked. Connect and unlock it.                                                                                           |
| `Metro is not listening on port …`                                        | Start Metro for the app on `metroPort`.                                                                                                                                      |
| `port … (driverPort) is in use`                                           | Something else listens on `driverPort`, often a WinAppDriver left by another tool on that port. Stop it or pick another `driverPort`.                                        |
| `WinAppDriver is missing at …`                                            | `winget install Microsoft.WindowsApplicationDriver`.                                                                                                                         |
| `Developer Mode is off`                                                   | Settings > System > For developers.                                                                                                                                          |
| `ffmpeg with the gfxcapture filter is missing`                            | `winget install Gyan.FFmpeg`, or put an ffmpeg with `gfxcapture` on `PATH`.                                                                                                  |
| `expected one registered Appx package "…", found 0`                       | The app is not installed: build and deploy it once (`yarn windows`). More than one: remove the extra package.                                                                |
| `another rnw-agent process (pid …) holds …lock.json`                      | Another server or test client holds the lock. Close the other Claude Code session or test, call the `cleanup` tool, or run `node dist/rnw-agent.mjs cleanup` in this folder. |
| `no rnw-agent.config.json found`                                          | Put the config in the folder Claude Code starts in or one above it, or pass `--config`.                                                                                      |
| Screenshot shows the taskbar or another window, or is black at the bottom | A screenshot is the screen cropped to the window: anything on top shows, and a window taller than the screen is cut off. The tree still has every element.                   |
| No tools in the agent's list                                              | `claude plugin list` must show `rnw-agent` enabled. `--strict-mcp-config` hides plugin servers.                                                                              |

## Development

```sh
yarn install          # own yarn.lock
yarn build            # esbuild → dist/rnw-agent.mjs and dist/client.cjs + client.d.ts (scripts/build.ts)
yarn lint             # tsc --noEmit, eslint, prettier --check
yarn test             # node --test, test/unit/*-test.ts
yarn smoke            # after a build: an MCP client drives dist/rnw-agent.mjs; add --config <file> for device calls
```

The device part of the smoke expects an example app with a `Setup` button that opens a screen with an `Instance`
edit and a `Login` button. `test/smoke.config.json` holds placeholder values for an app named `MyApp`; point
`--config` at your own app's config and adapt the checks in `scripts/smoke.ts` to its screens.

The plugin runs `dist/rnw-agent.mjs` as committed: rebuild and commit `dist/` with every change under `src/`. CI fails
when the committed bundle differs from a fresh build.

## License

[MIT](LICENSE)
