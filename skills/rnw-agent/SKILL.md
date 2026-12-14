---
name: rnw-agent
description: Rules for rnw-agent, the MCP server that drives a React Native Windows app on this PC — launch it, read the UI tree, tap, type, wait, screenshot, record a video and run the app's e2e test. Load before any rnw-agent tool call (mcp__plugin_rnw-agent_rnw-agent__* or mcp__rnw-agent__*), and before running, tapping, screenshotting, QA-ing or checking a visible UI change in a React Native Windows app.
---

<description>
rnw-agent drives one React Native Windows app window through WinAppDriver, the way argent drives an iOS simulator or
an Android emulator. Installed as the Claude Code plugin, its tools are `mcp__plugin_rnw-agent_rnw-agent__*`; from a
project `.mcp.json` entry they are `mcp__rnw-agent__*`. The app is named by the first `rnw-agent.config.json` found
from the folder Claude Code started in upward, or by `--config` in a `.mcp.json` entry.

Use it when:

- The user asks to run, open, tap, type into, screenshot or QA a React Native Windows app.
- A code change affects visible UI in a React Native Windows app and you want to see it.
- The user wants a video of a flow in that app, or wants one of the app's e2e tests run.

It is not for iOS, Android or a browser: those are argent.
</description>

<availability_check>
Run once per session, before the first rnw-agent call.

1. Are rnw-agent tools in your tool list? If not, rnw-agent is not available: tell the user once and ask
   whether to go on without it. Setup is in the rnw-agent README.
2. Run `query user`. The session must show `Active`. `Disc` means the remote desktop is disconnected: no frames, no
   screenshots and no clicks reach the app. Ask the user to connect before you go on.
   </availability_check>

<prerequisites>
A tool that finds one of these missing fails and says what to install. Fix it, do not work around it. To check them
all at once: `node ${CLAUDE_PLUGIN_ROOT}/dist/rnw-agent.mjs doctor` (Metro is not in it).

- **WinAppDriver 1.2.1**: `winget install Microsoft.WindowsApplicationDriver` (admin prompt).
- **Developer Mode on**: Settings > System > For developers.
- **ffmpeg with `gfxcapture`**, for recordings and scaled screenshots: `winget install Gyan.FFmpeg`.
- **A rendered desktop.** The session is `Active`, the screen is unlocked, and on a remote desktop the RDP window is
  on screen and **not minimised**. A minimised RDP client stops rendering: then `screenshot`, `gesture-tap` and
  `fill` fail with WinAppDriver's "An unknown error occurred in the remote end". If you see that error, stop and
  ask the user to restore the RDP window. Do not retry.
- **Metro running** on the config's `metroPort`. rnw-agent checks Metro but never starts it. Start it from the app
  folder, keep its PID, and stop it with `taskkill /T /F /PID <pid>` when done.
- **The app installed** as the Appx package named in `packageName` (for a React Native Windows app: `yarn windows`
once). `launch-app` returns the install path it attached to; check it is this worktree's build.
</prerequisites>

<loop>
1. `launch-app` — opens the app if it is not open, attaches to its window and returns the UI tree. A freshly started
   app renders blank until the JS bundle loads: if the tree lacks what you expect, call `await-ui-element` on it.
2. `describe` — the UI tree, one element per line:
   `ControlType "Name" #AutomationId (x,y widthxheight) = "value" disabled`; `= "value"` is an Edit's text, and
   `disabled` shows only when the element is not enabled. Give `root` to get one element and its children.
3. Act — `gesture-tap`, `fill`, `keyboard`. Each returns the tree **after** the action: it waits until the tree
   changes, for at most the config's `settleMs`. No separate `describe` is needed after an action.
4. `screenshot` — a PNG of the app window, which you see as an image, and the path it is saved at.

Take targets from the tree, never from screenshot pixels. Use `screenshot` when the look matters (layout, colour,
images, text that the tree does not carry); use the tree to find and check elements.

To wait for something to appear or go (a loading screen, a toast), call `await-ui-element { …selector, timeoutMs }`
(add `gone: true` to wait for it to go). Do not call `screenshot` or `describe` in a loop.
</loop>

<selectors>
Every element tool takes a selector: `{ id?, name?, role? }`. At least one is needed. The first match wins.

- `id` — the UIA AutomationId, which is the React Native `testID`. Best when the app sets one.
- `name` — the UIA Name, which is the `accessibilityLabel` or the text.
- `role` — the UIA ControlType: `Button`, `Edit`, `Text`, `Window`, …

Tips:

- A text field's label often comes before the field and has the same Name. `{ name: 'Instance' }` then finds the
  label `Text`. Target the field with `{ name: 'Instance', role: 'Edit' }`. `fill` already uses `role: 'Edit'` when
  you give no role.
- A plain `View` is not in the tree unless it is `accessible`. If an element you need is missing, the app must give
  it a `testID` and `accessible`, or an `accessibilityLabel`.
- `keyboard` sends keys to the focused element: characters, or WebDriver key names such as `Enter`, `Tab`,
  `Backspace`, `End`.
- If a tap fails twice on the same selector, stop and call `describe` again.
</selectors>

<recording>
`screen-recording-start`, then the actions, then `screen-recording-stop`. Stop returns the mp4 path and its length in
seconds. One recording at a time. The video is of the window area of the screen: anything on top of the window is in
it. Recordings and screenshots go to the config's `outputDir`.
</recording>

<run_test>
`run-test { test }` runs the app's own e2e runner (the config's `testCommand`) for one test and returns PASS or FAIL,
the video path the runner printed, and its whole output. It closes rnw-agent's own session first.

- It takes about a minute. That is normal: do not cancel it.
- An app runner may need the Metro port free and start its own Metro. If it does, stop your Metro before
  `run-test`.
- A runner may reset the app's saved state. If it does, ask the user before the first `run-test` in a session.
- After `run-test`, call `launch-app` again to go on driving the app.
- To write a test for an app runner, use the Node client `rnw-agent/client` (README): it takes the same selectors as
  these tools, so a path you walked with `describe` and `gesture-tap` becomes `tap` and `awaitElement` calls.
  </run_test>

<cleanup>
When the task is done, or the user says they are done, call `cleanup`. It closes the session and stops every process
rnw-agent started: WinAppDriver, ffmpeg, the test command, and the app if `launch-app` opened it. Then stop any Metro
you started, by its PID. `stop-app` closes the app and the session but keeps the server ready for a new `launch-app`.

The server also cleans up when Claude Code exits, and on its next start after a crash. From a shell:
`node ${CLAUDE_PLUGIN_ROOT}/dist/rnw-agent.mjs cleanup`.
</cleanup>

<limits>
- Windows only, one app window. Dialogs in another top-level window are not in the tree.
- No screenshots, clicks or video on a locked screen, a disconnected session or a minimised RDP window.
- A screenshot is the screen cropped to the window: the taskbar or another window on top shows in it, and a window
  taller than the screen is cut off (black below the edge). The tree still lists the elements you cannot see.
- `describe` shows an Edit's value even for a password field when the app does not mark it as a password.
- No JS debugger, component tree or profiler tools (argent's `debugger-*`): only UI Automation.
- No scroll or swipe tool. An element scrolled out of view may be missing from the tree or not take a tap.
</limits>
