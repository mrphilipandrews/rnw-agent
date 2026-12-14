// Records the app window to mp4 with ffmpeg gfxcapture; stops it, then holds the last frame up to the stop.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { addChild, removeChild } from './lock.js'
import { killTree } from './windows.js'

const FPS = 30
const STOP_GRACE_MS = 10_000

const EVEN_CROP = 'crop=trunc(iw/2)*2:trunc(ih/2)*2' // yuv420p in libx264 fails on an odd window width or height

const X264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-g', String(FPS)]

export type Recording = {
  recorder: ChildProcess
  file: string
  errors: string[]
  openedAt?: number // wall time of the Output #0 line, the first frame
  exitedAt?: number
}

export const recordingActive = ({ recorder }: Recording) => recorder.exitCode === null && recorder.signalCode === null

// An idle window may send no first frame, so ffmpeg still running after the grace period counts as started.
export const startRecording = async (ffmpeg: string, hwnd: number, file: string): Promise<Recording> => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const recorder = spawn(
    ffmpeg,
    [
      ...['-hide_banner', '-nostats', '-loglevel', 'level+info'], // level tags split the Output #0 start line from errors
      ...[
        '-filter_complex',
        `gfxcapture=hwnd=${hwnd}:max_framerate=${FPS},hwdownload,format=bgra,${EVEN_CROP},format=yuv420p`,
      ],
      ...['-fps_mode', 'cfr', '-r', String(FPS)], // gfxcapture sends a frame only when the window changes: fill the gaps
      ...X264,
      ...['-movflags', '+frag_keyframe+empty_moov', '-flush_packets', '1'], // playable when ffmpeg is killed
      ...['-y', file],
    ],
    { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true },
  )
  const recording: Recording = { recorder, file, errors: [] }
  const { pid } = recorder
  if (pid) {
    addChild({ name: 'ffmpeg', pid, exe: ffmpeg })
    recorder.once('exit', () => removeChild(pid))
  }
  recorder.once('exit', () => (recording.exitedAt = Date.now()))
  const logError = (message: string) => {
    console.error(message)
    recording.errors.push(message)
  }
  recorder.once('error', (error) => logError(`ffmpeg: ${error.message}`))
  recorder.stdin.on('error', () => {}) // EPIPE when ffmpeg exits as q is sent: the exit already ends the stop
  const closed = new Promise((resolve) => recorder.once('close', resolve))
  const opened = new Promise((resolve) => {
    readline.createInterface({ input: recorder.stderr }).on('line', (line) => {
      if (line.startsWith('[info] Output #0')) {
        recording.openedAt = Date.now()
        resolve(line)
      } else if (line && !line.includes('[info] ') && !line.startsWith('[q] command received')) {
        logError(line)
      }
    })
  })
  await Promise.race([opened, closed, sleep(STOP_GRACE_MS, undefined, { ref: false })])
  if (!recordingActive(recording)) {
    throw new Error(`ffmpeg ended at the start (exit code ${recorder.exitCode}): ${recording.errors.join('\n')}`)
  }
  return recording
}

// q is not read while gfxcapture waits for a frame, so an idle window needs the kill.
export const stopRecording = async (recording: Recording): Promise<number> => {
  const { recorder, openedAt } = recording
  const stopSeconds = openedAt === undefined ? 0 : ((recording.exitedAt ?? Date.now()) - openedAt) / 1000
  if (!recordingActive(recording)) {
    if (recorder.exitCode !== 0) {
      throw new Error(`ffmpeg ended before the stop (exit code ${recorder.exitCode}): ${recording.errors.join('\n')}`)
    }
    return stopSeconds
  }
  const exited = new Promise((resolve) => recorder.once('exit', resolve))
  recorder.stdin?.end('q')
  await Promise.race([exited, sleep(STOP_GRACE_MS, undefined, { ref: false })])
  if (recordingActive(recording) && recorder.pid) {
    killTree(recorder.pid)
    await exited
  }
  return stopSeconds
}

const videoSeconds = (ffmpeg: string, file: string): number =>
  Number(
    execFileSync(
      path.join(path.dirname(ffmpeg), 'ffprobe.exe'),
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file],
      { encoding: 'utf8' },
    ).trim(),
  )

// gfxcapture sends no frame while the window is still, so the last screen lasts one frame: clone it up to the stop.
export const holdLastFrame = (ffmpeg: string, file: string, stopSeconds: number): number => {
  const gap = stopSeconds - videoSeconds(ffmpeg, file)
  if (gap > 0) {
    const padded = `${file}.padded.mp4`
    execFileSync(ffmpeg, [
      '-v',
      'error',
      '-y',
      '-i',
      file,
      '-vf',
      `tpad=stop_mode=clone:stop_duration=${gap}`,
      ...X264,
      padded,
    ])
    fs.renameSync(padded, file)
  }
  return videoSeconds(ffmpeg, file)
}
