# Changelog

## Unreleased

- Node client: `listening`, `addChild`, `stopChild`, `lockOwnerEnv` and `cleanup`, so a test runner can record the
  processes it starts (Metro, the test runner) in rnw-agent's lock file and stop them with the same `cleanup`.
- `rnw-agent doctor [--config <file>]`: checks the desktop session, WinAppDriver, Developer Mode, ffmpeg, the
  config and the app package in one run, and lists each one that fails with its fix. Exits 1 if one fails.

## 0.1.0

First release.

- MCP server over WinAppDriver 1.2.1 for one React Native Windows (Fabric) app window: `launch-app`, `stop-app`,
  `describe`, `screenshot`, `gesture-tap`, `fill`, `keyboard`, `await-ui-element`, `screen-recording-start`,
  `screen-recording-stop`, `run-test` and `cleanup`.
- `rnw-agent.config.json` per app, found from the start folder upward or passed with `--config`.
- Every child process kept in a lock file and stopped on `cleanup`, on exit and on the next start after a crash.
- Claude Code plugin and one-plugin marketplace, with the `rnw-agent` skill and the server bundled into
  `dist/rnw-agent.mjs`.
- Node client for e2e tests, `rnw-agent/client` (`dist/client.cjs`): the same driver as the tools, as `connect()`
  with `launch`, `tap`, `fill`, `keyboard`, `awaitElement`, `describe`, `screenshot`, `startRecording`,
  `stopRecording` and `stop`. A client run by `run-test` adds its processes to the server's lock file.
