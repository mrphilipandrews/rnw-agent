// Saves a window screenshot as PNG, scaled down with one ffmpeg call when its longest edge is over the limit.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { requireFfmpeg } from './windows.js'

export type Screenshot = { file: string; png: Buffer; width: number; height: number }

export const pngSize = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }) // IHDR fields

export const stamp = () => new Date().toISOString().replace(/[-:.]/g, '').replace('T', '_').slice(0, 18)

export const saveScreenshot = (base64: string, dir: string, maxEdge: number): Screenshot => {
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `screenshot-${stamp()}.png`)
  const original = Buffer.from(base64, 'base64')
  const { width, height } = pngSize(original)
  const scale = maxEdge / Math.max(width, height)
  if (scale >= 1) {
    fs.writeFileSync(file, original)
    return { file, png: original, width, height }
  }
  const ffmpeg = requireFfmpeg()
  const size = { width: Math.round(width * scale), height: Math.round(height * scale) }
  execFileSync(
    ffmpeg,
    [
      ...['-hide_banner', '-loglevel', 'error', '-f', 'png_pipe', '-i', 'pipe:0'],
      ...['-vf', `scale=${size.width}:${size.height}`, '-y', file],
    ],
    { input: original, stdio: ['pipe', 'ignore', 'pipe'] },
  )
  return { file, png: fs.readFileSync(file), ...size }
}
