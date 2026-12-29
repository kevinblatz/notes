import { contextBridge, ipcRenderer } from 'electron'
import { UPGRADE_CHANNEL, type UpgradeApi } from '@shared/upgrade'

/** The upgrade copies (Settings → Backup and import): a list, a restore (the app restarts for it) and a folder to show. */
export function exposeUpgrade(): void {
  const api: UpgradeApi = {
    status: () => ipcRenderer.invoke(UPGRADE_CHANNEL.status),
    restore: (name) => ipcRenderer.invoke(UPGRADE_CHANNEL.restore, name),
    reveal: (name) => ipcRenderer.invoke(UPGRADE_CHANNEL.reveal, name)
  }
  contextBridge.exposeInMainWorld('tnUpgrade', api)
}
