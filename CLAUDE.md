# CLAUDE.md

Guidance for agents working in this repo.

## Commands

```sh
yarn install          # own yarn.lock; this repo is not a workspace member
yarn build            # esbuild → dist/rnw-agent.mjs and dist/client.cjs (+ client.d.ts), each with every dependency
yarn lint             # tsc --noEmit, eslint, prettier --check
yarn test             # node --test via tsx, test/unit/*-test.ts
yarn format           # prettier --write
yarn smoke            # after yarn build: MCP Client → node dist/rnw-agent.mjs mcp; add --config <file> for device calls
```

The smoke skips device calls when no config is found or the desktop session is not `Active` (`query user`). Its
device part expects an example app with a `Setup` button that opens a screen with an `Instance` edit and a `Login`
button; `test/smoke.config.json` holds placeholder values for an app named `MyApp`.

## Rules

- Node 22+, TypeScript, ESM. Prettier: no semicolons, single quotes, 120 wide. Arrow functions. No `any`.
- Work only inside this folder.
- Device steps need a connected, unlocked desktop (`query user` shows `Active`). If it shows `Disc`, stop the device
  part and report; finish the parts that need no device.
- Every child process goes in the lock file (`src/lock.ts`) the moment it starts. Never `taskkill /IM`.
- Server stdout is the MCP channel: `src/cli.ts` sends `console.log`/`info`/`debug` to stderr before anything
  imports `webdriverio`; every `remote()` gets `logLevel: 'silent'` and `connectionRetryCount: 0`; every child is
  spawned with stdout `'pipe'` or `'ignore'`, never `'inherit'`.
- No new number is chosen by an agent. Ports and sizes come from the config; a missing key fails with its name.
- The repo is a Claude Code plugin that runs `dist/rnw-agent.mjs` as committed: rebuild and commit `dist/`
  with every change under `src/`. A new runtime `require` by name in a dependency needs a rewrite in
  `scripts/build.ts`; check the bundle from a folder with no `node_modules`.

## Comments

Default is no comment. Each source file opens with one `//` line saying what it does. A comment is earned only
where someone would otherwise change the code and break it (an external bug, a constraint from outside the file);
it is one line, tight, with no ticket IDs and no cross-references. A declaration whose name cannot carry its unit
or meaning gets a short trailing comment on the same line. Tests: the test name is the comment.

## Layout

- `src/cli.ts` — entry: `mcp`, `doctor` and `cleanup`.
- `src/doctor.ts` — `doctor`: runs the setup checks from `src/windows.ts` and the config, and reports each one.
- `src/server.ts` — the tool registry: each tool calls one method of `src/app.ts`.
- `src/app.ts` — the driver for one app window (launch, describe, act, wait, screenshot, record, stop), shared by the
  tools and the Node client.
- `src/client.ts` — the Node client for e2e tests (`rnw-agent/client`); its types are written out by hand, because
  `dist/client.d.ts` is emitted from this file alone.
- `src/config.ts`, `src/lock.ts`, `src/session.ts`, `src/tree.ts`, `src/selector.ts`, `src/screenshot.ts`,
  `src/recording.ts`, `src/run-test.ts`, `src/windows.ts` — config, child-process lock, WinAppDriver session,
  page-source tree, selectors, screenshots, ffmpeg recording, the app's test command, Windows host queries.
- `test/fixtures/` — captured output: page source, `query user`, and a `run-test` runner output.
- `scripts/smoke.ts` — the MCP client smoke against the bundle; its device part drives an example app.
- `skills/rnw-agent/SKILL.md` — the agent skill shipped with the server.
- `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `.mcp.json` — the plugin and its one-plugin
  marketplace; `.mcp.json` runs the bundle. Keep `version` in `plugin.json` and `marketplace.json`
  equal to `package.json` (CI checks it); the server reads its version from `package.json`.
- `scripts/build.ts` — the esbuild bundle.
