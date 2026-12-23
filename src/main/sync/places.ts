/** The cloud folders of this computer: OneDrive, iCloud Drive, Google Drive, Dropbox (docs/SYNC.md). */
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SyncPlace } from '@shared/sync/types'
import { isRefused, limited } from './folder'

export type Found = Omit<SyncPlace, 'holds'>

export interface Computer {
  platform: NodeJS.Platform
  home: string
  env: Record<string, string | undefined>
}

const MS = 2_000

/** Each cloud once, the first of its folders that is there. */
export async function foundPlaces({ platform, home, env }: Computer = { platform: process.platform, home: homedir(), env: process.env }): Promise<Found[]> {
  const under = async (dir: string, starts: RegExp): Promise<string[]> => (await limited(() => readdir(dir), MS).catch((): string[] => [])).filter((name) => starts.test(name)).sort().map((name) => join(dir, name))
  const dropbox = async (dir: string | undefined): Promise<string[]> => {
    if (!dir) return []
    try {
      const info = JSON.parse(await limited(() => readFile(join(dir, 'info.json'), 'utf8'), MS)) as Record<string, { path?: unknown } | null>
      return [info.personal, info.business].flatMap((one) => (typeof one?.path === 'string' ? [one.path] : []))
    } catch {
      return []
    }
  }
  const candidates: Array<{ id: string; name: string; paths: string[] }> = []
  if (platform === 'darwin') {
    const storage = join(home, 'Library', 'CloudStorage')
    const google = await under(storage, /^GoogleDrive-/)
    candidates.push(
      { id: 'onedrive', name: 'OneDrive', paths: [join(storage, 'OneDrive-Personal'), ...(await under(storage, /^OneDrive/)), join(home, 'OneDrive')] },
      { id: 'icloud', name: 'iCloud Drive', paths: [join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs')] },
      { id: 'google', name: 'Google Drive', paths: google.map((dir) => join(dir, 'My Drive')) },
      { id: 'dropbox', name: 'Dropbox', paths: [...(await dropbox(join(home, '.dropbox'))), join(storage, 'Dropbox'), join(home, 'Dropbox')] }
    )
  } else {
    const given = [env.OneDriveConsumer, env.OneDrive, env.OneDriveCommercial].filter((path): path is string => !!path)
    candidates.push(
      { id: 'onedrive', name: 'OneDrive', paths: [...given, ...(await under(home, /^OneDrive/))] },
      { id: 'icloud', name: 'iCloud Drive', paths: [join(home, 'iCloudDrive')] },
      { id: 'google', name: 'Google Drive', paths: [...(platform === 'win32' ? ['G', 'H', 'I'].map((letter) => `${letter}:\\My Drive`) : []), join(home, 'Google Drive')] },
      { id: 'dropbox', name: 'Dropbox', paths: [...(await dropbox(env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Dropbox'))), ...(await dropbox(env.APPDATA && join(env.APPDATA, 'Dropbox'))), join(home, 'Dropbox')] }
    )
  }
  const found: Found[] = []
  for (const { id, name, paths } of candidates) {
    for (const path of new Set(paths)) {
      // One the Mac does not let us into is there: once he picks it, the panel says where to allow it.
      if (!(await limited(async () => (await stat(path)).isDirectory(), MS).catch((error: unknown) => platform === 'darwin' && isRefused(error)))) continue
      found.push({ id, name, path: await limited(() => realpath(path), MS).catch(() => path) })
      break
    }
  }
  return found
}
