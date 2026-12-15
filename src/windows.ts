// Windows host queries: processes, ports, the desktop session, Appx packages, WinAppDriver and ffmpeg locations.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { WindowSize } from './config.js'

export const WINAPPDRIVER = path.join(
  process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)',
  'Windows Application Driver',
  'WinAppDriver.exe',
)

const WINGET_FFMPEG = path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe')

const quoted = (value: string) => `'${value.replaceAll("'", "''")}'`

const powershell = (command: string): string =>
  execFileSync('powershell', ['-NoProfile', '-Command', command], { encoding: 'utf8' }).trim()

export const killTree = (pid: number) => spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)])

export const exePath = (pid: number): string =>
  powershell(`(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).Path`)

export const listening = (port: number): boolean =>
  powershell(`@(Get-NetTCPConnection -State Listen -LocalPort ${port} -ErrorAction SilentlyContinue).Count`) !== '0'

export const sessionState = (queryUser: string): string =>
  queryUser
    .split(/\r?\n/)
    .find((line) => line.startsWith('>'))
    ?.match(/\s(Active|Disc|Conn|Listen|Down|Idle)\s/)?.[1] ?? 'unknown'

// `query user` exits 1 even when it prints the table, so only stdout is read.
export const desktopState = (): string => {
  const { stdout, error } = spawnSync('query', ['user'], { encoding: 'utf8' })
  if (error) {
    throw new Error(`\`query user\` did not run (${error.message}): rnw-agent reads the desktop session state from it`)
  }
  return sessionState(stdout)
}

const developerMode = (): boolean =>
  powershell(
    "(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AppModelUnlock' -ErrorAction SilentlyContinue).AllowDevelopmentWithoutDevLicense",
  ) === '1'

const rows = <T>(json: string): T[] => (json ? [JSON.parse(json)].flat() : [])

export type AppPackage = { family: string; installLocation: string }

export const appPackages = (packageName: string): AppPackage[] => {
  const json = powershell(
    `@(Get-AppxPackage -Name ${quoted(packageName)} | Select-Object PackageFamilyName, InstallLocation) | ConvertTo-Json`,
  )
  return rows<{ PackageFamilyName: string; InstallLocation: string }>(json).map((row) => ({
    family: row.PackageFamilyName,
    installLocation: row.InstallLocation,
  }))
}

const appProcesses = (installLocation: string) =>
  `Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith(${quoted(installLocation)}, 'OrdinalIgnoreCase') }`

export type AppWindow = { pid: number; exe: string; hwnd: number }

export const appWindow = (installLocation: string): AppWindow | undefined => {
  const json = powershell(
    `@(${appProcesses(installLocation)} | Where-Object { $_.MainWindowHandle -ne 0 } | ` +
      'Select-Object -First 1 Id, Path, @{ n = "Hwnd"; e = { [int64]$_.MainWindowHandle } }) | ConvertTo-Json',
  )
  const [row] = rows<{ Id: number; Path: string; Hwnd: number }>(json)
  return row && { pid: row.Id, exe: row.Path, hwnd: row.Hwnd }
}

const WIN32 = `
[DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
[DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr hwnd, out RECT rect);
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
public struct RECT { public int Left, Top, Right, Bottom; }
`

const SWP_NOMOVE_NOZORDER_NOACTIVATE = 0x16
const PER_MONITOR_AWARE_V2 = -4 // DPI_AWARENESS_CONTEXT: without it Windows scales the rects of a DPI-aware window

export const resizeClient = (hwnd: number, { width, height }: WindowSize) => {
  const script = [
    `Add-Type -Namespace RnwAgent -Name Win32 -MemberDefinition @'${WIN32}'@`,
    `[void][RnwAgent.Win32]::SetThreadDpiAwarenessContext([IntPtr]${PER_MONITOR_AWARE_V2})`,
    `$hwnd = [IntPtr]${hwnd}`,
    '$window = New-Object RnwAgent.Win32+RECT',
    '$client = New-Object RnwAgent.Win32+RECT',
    '[void][RnwAgent.Win32]::GetWindowRect($hwnd, [ref]$window)',
    '[void][RnwAgent.Win32]::GetClientRect($hwnd, [ref]$client)',
    `$cx = ${width} + ($window.Right - $window.Left) - $client.Right`,
    `$cy = ${height} + ($window.Bottom - $window.Top) - $client.Bottom`,
    `if (-not [RnwAgent.Win32]::SetWindowPos($hwnd, [IntPtr]::Zero, 0, 0, $cx, $cy, ${SWP_NOMOVE_NOZORDER_NOACTIVATE})) { exit 1 }`,
  ].join('\n')
  // -EncodedCommand: -Command would need the C# double quotes escaped through Windows argument quoting.
  execFileSync('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')])
}

export const openApp = (family: string) => powershell(`Start-Process 'shell:AppsFolder\\${family}!App'`)

export const stopApp = (installLocation: string) => powershell(`${appProcesses(installLocation)} | Stop-Process -Force`)

export const requireFfmpeg = (): string => {
  const onPath = spawnSync('where', ['ffmpeg'], { encoding: 'utf8' }).stdout.split(/\r?\n/)[0] ?? ''
  const ffmpeg = onPath || (fs.existsSync(WINGET_FFMPEG) ? WINGET_FFMPEG : '')
  const filters = ffmpeg ? spawnSync(ffmpeg, ['-hide_banner', '-filters'], { encoding: 'utf8' }).stdout : ''
  if (!filters.includes('gfxcapture')) {
    throw new Error('ffmpeg with the gfxcapture filter is missing. Run: winget install Gyan.FFmpeg')
  }
  return ffmpeg
}

export const requireActiveDesktop = () => {
  const state = desktopState()
  if (state !== 'Active') {
    throw new Error(
      `the desktop session is ${state}, not Active: connect and unlock it; no frames or clicks reach the app`,
    )
  }
}

export const requireWinAppDriver = () => {
  if (!fs.existsSync(WINAPPDRIVER)) {
    throw new Error(
      `WinAppDriver is missing at ${WINAPPDRIVER}. Run: winget install Microsoft.WindowsApplicationDriver`,
    )
  }
}

export const requireDeveloperMode = () => {
  if (!developerMode()) {
    throw new Error('Developer Mode is off: WinAppDriver needs it. Turn it on in Settings > System > For developers')
  }
}

export const findPackage = (packageName: string): AppPackage => {
  const packages = appPackages(packageName)
  const [app] = packages
  if (!app || packages.length > 1) {
    throw new Error(`expected one registered Appx package "${packageName}", found ${packages.length}`)
  }
  return app
}
