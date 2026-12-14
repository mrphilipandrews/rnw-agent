// `rnw-agent doctor`: runs every setup check and lists each result, without stopping at the first failure.
import { loadConfig, requireKey, type Config } from './config.js'
import {
  findPackage,
  requireActiveDesktop,
  requireDeveloperMode,
  requireFfmpeg,
  requireWinAppDriver,
} from './windows.js'

export type Check = { name: string; run: () => unknown }

export type CheckResult = { name: string; error?: string }

export const runChecks = (checks: Check[]): CheckResult[] =>
  checks.map(({ name, run }) => {
    try {
      run()
      return { name }
    } catch (error) {
      return { name, error: (error as Error).message }
    }
  })

export const doctor = (cwd: string, configPath?: string): CheckResult[] => {
  let config: Config | undefined
  return runChecks([
    { name: 'desktop session', run: requireActiveDesktop },
    { name: 'WinAppDriver', run: requireWinAppDriver },
    { name: 'Developer Mode', run: requireDeveloperMode },
    { name: 'ffmpeg', run: requireFfmpeg },
    { name: 'config', run: () => (config = loadConfig(cwd, configPath)) },
    {
      name: 'app package',
      run: () => {
        if (!config) {
          throw new Error('skipped: needs a valid config')
        }
        return findPackage(requireKey(config, 'packageName'))
      },
    },
  ])
}
