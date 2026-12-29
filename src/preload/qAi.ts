import { contextBridge, ipcRenderer } from 'electron'
import { Q_CHANNEL, type QAi, type QResult } from '@shared/qAi'

export async function invoke<T>(channel: string, input?: unknown): Promise<T> {
  const response: QResult<T> = await ipcRenderer.invoke(channel, input)
  if (!response.ok) throw new Error(response.message)
  return response.value
}

export function exposeQAi(): void {
  const api: QAi = {
    status: () => invoke(Q_CHANNEL.status),
    find: () => invoke(Q_CHANNEL.find),
    local: (on) => invoke(Q_CHANNEL.local, on),
    setUp: () => invoke(Q_CHANNEL.setUp),
    george: () => invoke(Q_CHANNEL.george),
    configure: (settings) => invoke(Q_CHANNEL.configure, settings),
    probe: () => invoke(Q_CHANNEL.probe),
    ask: (request) => invoke(Q_CHANNEL.ask, request),
    transcribe: (recording) => invoke(Q_CHANNEL.transcribe, recording)
  }
  contextBridge.exposeInMainWorld('qAi', api)
}
