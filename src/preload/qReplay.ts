import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { REPLAY_CHANNEL, REPLAY_STOP, REPLAY_MINUTE, type ReplayApi } from '@shared/qReplay'
import { invoke } from './qAi'

export function exposeReplay(): void {
  const api: ReplayApi = {
    sources: () => invoke(REPLAY_CHANNEL, { action: 'sources' }),
    select: (id) => invoke(REPLAY_CHANNEL, { action: 'select', id }),
    arm: (maxBytes) => invoke(REPLAY_CHANNEL, { action: 'arm', maxBytes }),
    onMinute(callback) {
      const handler = () => callback()
      ipcRenderer.on(REPLAY_MINUTE, handler)
      return () => {
        ipcRenderer.removeListener(REPLAY_MINUTE, handler)
      }
    },
    onStop(callback) {
      const handler = (_event: IpcRendererEvent, reason: string) => callback(reason)
      ipcRenderer.on(REPLAY_STOP, handler)
      return () => {
        ipcRenderer.removeListener(REPLAY_STOP, handler)
      }
    },
    release: () => invoke(REPLAY_CHANNEL, { action: 'release' }),
    check: () => invoke(REPLAY_CHANNEL, { action: 'check' }),
    begin: (start, mime) => invoke(REPLAY_CHANNEL, { action: 'begin', start, mime }),
    append: (id, bytes, end) => invoke(REPLAY_CHANNEL, { action: 'append', id, bytes, end }),
    finish: (id, end) => invoke(REPLAY_CHANNEL, { action: 'finish', id, end }),
    list: () => invoke(REPLAY_CHANNEL, { action: 'list' }),
    read: (id) => invoke(REPLAY_CHANNEL, { action: 'read', id }),
    verify: (ids) => invoke(REPLAY_CHANNEL, { action: 'verify', ids }),
    purge: (ids) => invoke(REPLAY_CHANNEL, { action: 'purge', ids }),
    reveal: () => invoke(REPLAY_CHANNEL, { action: 'reveal' }),
    chooseFolder: (reset) => invoke(REPLAY_CHANNEL, { action: 'chooseFolder', reset })
  }
  contextBridge.exposeInMainWorld('qReplay', api)
}
