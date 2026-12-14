// Runs the app's own test command for one test and reads PASS/FAIL and the video path from its output.
import { spawn } from 'node:child_process'
import { addChild, LOCK_OWNER_ENV, removeChild, stopChildren } from './lock.js'

export type TestResult = { verdict: string; video?: string; output: string }

const verdictOf = (output: string, code: number | null) => {
  const verdict = [...output.matchAll(/\b(PASS|FAIL)\b/g)].at(-1)?.[1]
  if (!verdict) {
    return `no PASS or FAIL in the output (exit code ${code})`
  }
  return verdict === 'PASS' && code !== 0 ? `PASS (exit code ${code})` : verdict
}

const parseTestOutput = (output: string, code: number | null) => ({
  verdict: verdictOf(output, code),
  video: output.match(/[A-Za-z]:\\[^\r\n]*?\.mp4/)?.[0],
})

export const runTestCommand = (command: string, cwd: string, test: string, signal: AbortSignal): Promise<TestResult> =>
  new Promise((resolve, reject) => {
    const child = spawn(command.replaceAll('{test}', test), {
      cwd,
      env: { ...process.env, [LOCK_OWNER_ENV]: String(process.pid) },
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    const { pid } = child
    if (pid) {
      const shell = { name: 'test', pid, exe: process.env.ComSpec ?? 'cmd.exe' }
      addChild(shell)
      signal.addEventListener('abort', () => stopChildren([shell]), { once: true })
    }
    let output = ''
    child.stdout.on('data', (data: Buffer) => (output += data.toString()))
    child.stderr.on('data', (data: Buffer) => (output += data.toString()))
    child.once('error', reject)
    child.once('close', (code) => {
      if (pid) {
        removeChild(pid)
      }
      resolve({ ...parseTestOutput(output, code), output })
    })
  })
