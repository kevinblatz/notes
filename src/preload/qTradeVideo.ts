import { contextBridge } from 'electron'
import { TRADE_VIDEO_CHANNEL, type TradeVideoApi } from '@shared/qTradeVideo'
import { invoke } from './qAi'

export function exposeTradeVideos(): void {
  const api: TradeVideoApi = {
    list: (entryId) => invoke(TRADE_VIDEO_CHANNEL, { action: 'list', entryId }),
    pick: (entryId, replaceId) => invoke(TRADE_VIDEO_CHANNEL, { action: 'pick', entryId, replaceId }),
    unlink: (entryId, id) => invoke(TRADE_VIDEO_CHANNEL, { action: 'unlink', entryId, id }),
    move: (entryId, toId) => invoke(TRADE_VIDEO_CHANNEL, { action: 'move', entryId, toId }),
    play: (entryId, id) => invoke(TRADE_VIDEO_CHANNEL, { action: 'play', entryId, id }),
    release: (url) => invoke(TRADE_VIDEO_CHANNEL, { action: 'release', url })
  }
  contextBridge.exposeInMainWorld('qTradeVideo', api)
}
