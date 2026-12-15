// Finds and validates the per-app rnw-agent.config.json; a tool reads each key it needs through requireKey.
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

export const CONFIG_FILE = 'rnw-agent.config.json'

const port = z.number().int().min(1).max(65535)

const schema = z.strictObject({
  windowName: z.string().min(1).optional(),
  packageName: z.string().min(1).optional(),
  metroPort: port.optional(),
  driverPort: port.optional(),
  screenshotMaxEdge: z.number().int().positive().optional(),
  settleMs: z.number().int().positive().optional(),
  testCommand: z.string().min(1).optional(),
  outputDir: z.string().min(1).optional(),
  windowSize: z.strictObject({ width: z.number().int().positive(), height: z.number().int().positive() }).optional(),
})

type Values = z.infer<typeof schema>

export type WindowSize = NonNullable<Values['windowSize']>

export type Config = { file: string; dir: string; values: Values }

const findUpward = (start: string): string | undefined => {
  const candidate = path.join(start, CONFIG_FILE)
  if (fs.existsSync(candidate)) {
    return candidate
  }
  const parent = path.dirname(start)
  return parent === start ? undefined : findUpward(parent)
}

const readJson = (file: string): unknown => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${(error as Error).message}`, { cause: error })
  }
}

export const loadConfig = (cwd: string, configPath?: string): Config => {
  const file = configPath ? path.resolve(cwd, configPath) : findUpward(path.resolve(cwd))
  if (!file || !fs.existsSync(file)) {
    throw new Error(
      configPath
        ? `${file} not found`
        : `no ${CONFIG_FILE} found in ${cwd} or any folder above it; create one or pass --config`,
    )
  }
  const parsed = schema.safeParse(readJson(file))
  if (!parsed.success) {
    throw new Error(`${file} is not valid: ${z.prettifyError(parsed.error)}`)
  }
  return { file, dir: path.dirname(file), values: parsed.data }
}

export const requireKey = <K extends keyof Values>(config: Config, key: K): NonNullable<Values[K]> => {
  const value = config.values[key]
  if (value === undefined) {
    throw new Error(`${key} is not set in ${config.file}`)
  }
  return value as NonNullable<Values[K]>
}
