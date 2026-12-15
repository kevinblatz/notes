/** Only a display name, never a path, crosses the bridge. */
export interface TradeVideo {
  id: string
  name: string
  bytes: number
}

export const TRADE_VIDEO_CHANNEL = 'q:trade-video'
export const TRADE_VIDEO_SCHEME = 'tn-trade-video'
export const MAX_TRADE_VIDEOS = 12

export interface TradeVideoApi {
  list(entryId: string): Promise<TradeVideo[]>
  pick(entryId: string, replaceId?: string): Promise<TradeVideo | null>
  unlink(entryId: string, id: string): Promise<void>
  /** Every video linked to one trade, linked to another (a said-only entry linked by hand). Resolves how many links moved or went. */
  move(entryId: string, toId: string): Promise<number>
  play(entryId: string, id: string): Promise<string>
  release(url: string): Promise<void>
}
