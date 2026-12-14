// ffmpeg recording start and stop, with fakes in place of ffmpeg: node (fails at once) and a compiled C# program.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { holdLastFrame, recordingActive, startRecording, stopRecording } from '../../src/recording.js'

const CSC = path.join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')

const FAKE_FFMPEG = `class FakeFfmpeg {
  static int Main() {
    System.Console.Error.WriteLine("[info] Output #0, mp4, to 'out.mp4':");
    if (System.Console.In.ReadToEnd() == "q") {
      System.Console.Error.Write("[info] \\n\\n[q] command received. Exiting.\\n\\n");
      return 0;
    }
    System.Console.Error.WriteLine("[error] the capture stopped");
    return 1;
  }
}`

let dir = ''
let fakeDir = ''
let fakeFfmpeg = ''

before(() => {
  fakeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rnw-agent-fake-ffmpeg-'))
  const source = path.join(fakeDir, 'fake-ffmpeg.cs')
  fakeFfmpeg = path.join(fakeDir, 'ffmpeg.exe')
  fs.writeFileSync(source, FAKE_FFMPEG)
  execFileSync(CSC, ['/nologo', `/out:${fakeFfmpeg}`, source])
})

after(() => fs.rmSync(fakeDir, { recursive: true, force: true }))

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rnw-agent-recording-'))
  process.env.RNW_AGENT_LOCK = path.join(dir, 'lock.json')
})

test('start fails when ffmpeg cannot be spawned', async () => {
  await assert.rejects(
    startRecording(path.join(dir, 'no-such-ffmpeg.exe'), 1, path.join(dir, 'out.mp4')),
    /ffmpeg ended at the start .*ENOENT/,
  )
})

test('start fails with the exit code and stderr of an ffmpeg that exits at once', async () => {
  await assert.rejects(
    startRecording(process.execPath, 1, path.join(dir, 'out.mp4')),
    /ffmpeg ended at the start \(exit code 9\): .*bad option: -hide_banner/,
  )
})

test('start answers on the Output #0 line and stop ends ffmpeg with q', async () => {
  const recording = await startRecording(fakeFfmpeg, 1, path.join(dir, 'out.mp4'))
  assert.equal(recordingActive(recording), true)
  await stopRecording(recording)
  assert.equal(recording.recorder.exitCode, 0)
  assert.deepEqual(recording.errors, [])
  assert.equal(process.getActiveResourcesInfo().includes('Timeout'), false)
})

test('stop names the exit code and stderr of an ffmpeg that ended on its own', async () => {
  const recording = await startRecording(fakeFfmpeg, 1, path.join(dir, 'out.mp4'))
  const closed = new Promise((resolve) => recording.recorder.once('close', resolve))
  recording.recorder.stdin?.end('x')
  await closed
  await assert.rejects(stopRecording(recording), /exit code 1\): \[error\] the capture stopped/)
})

const ffmpeg = spawnSync('where', ['ffmpeg'], { encoding: 'utf8' }).stdout.split(/\r?\n/)[0] ?? ''

test('the last frame is held up to the stop', { skip: !ffmpeg && 'no ffmpeg on PATH' }, () => {
  const file = path.join(dir, 'still.mp4')
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=1:rate=30', file])
  assert.equal(Math.round(holdLastFrame(ffmpeg, file, 3)), 3)
})
