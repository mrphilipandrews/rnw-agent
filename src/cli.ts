#!/usr/bin/env node
// Entry point: `mcp` serves the tools over stdio; `doctor` checks the setup; `cleanup` stops every child in the lock.
// Runs before any import that can log: stdout is the MCP channel, so console.log/info/debug go to stderr.
Object.assign(console, { log: console.error, info: console.error, debug: console.error })

const args = process.argv.slice(2)
const configFlag = args.indexOf('--config')
const configPath = configFlag >= 0 ? args[configFlag + 1] : undefined

const report = (prefix: string, stopped: string) => console.error(`rnw-agent: ${prefix}: ${stopped}`)

const serve = async () => {
  const { childList, releaseLock } = await import('./lock.js')
  report('stale lock', childList(releaseLock()))
  const { createServer } = await import('./server.js')
  const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js')
  const shutdown = (reason: string) => {
    report(reason, childList(releaseLock()))
    process.exit(0)
  }
  process.stdin.once('end', () => shutdown('stdin ended'))
  process.stdin.once('close', () => shutdown('stdin closed'))
  process.once('SIGINT', () => shutdown('SIGINT'))
  process.once('SIGTERM', () => shutdown('SIGTERM'))
  await createServer({ cwd: process.cwd(), configPath }).connect(new StdioServerTransport())
}

if (args[0] === 'mcp') {
  await serve()
} else if (args[0] === 'cleanup') {
  const { childList, stopAll } = await import('./lock.js')
  report('cleanup', childList(stopAll()))
} else if (args[0] === 'doctor') {
  const { doctor } = await import('./doctor.js')
  const results = doctor(process.cwd(), configPath)
  results.forEach(({ name, error }) => console.error(error ? `FAIL ${name}: ${error}` : `ok   ${name}`))
  process.exitCode = results.some(({ error }) => error) ? 1 : 0
} else {
  console.error('usage: rnw-agent mcp [--config <file>] | rnw-agent doctor [--config <file>] | rnw-agent cleanup')
  process.exitCode = 1
}
