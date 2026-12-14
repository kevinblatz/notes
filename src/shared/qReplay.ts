/** Local, silent recording of one explicitly authorized chart window.
 * Timestamps are UTC epoch milliseconds. IDs are opaque, never paths. */
export interface ReplaySource {
  id: string
  title: string
  thumbnail: string
}
export interface ReplaySegment {
  id: string
  start: number
  end: number
  bytes: number
  mime: string
  recovered: boolean
}
export interface ReplayInfo {
  segments: ReplaySegment[]
  freeBytes: number
  usedBytes: number
  selectedId: string | null
  folder: string
}
export interface ReplayApi {
  sources(): Promise<ReplaySource[]>
  select(id: string | null): Promise<void>
  arm(maxBytes?: number): Promise<void>
  onMinute(callback: () => void): () => void
  onStop(callback: (reason: string) => void): () => void
  release(): Promise<void>
  check(): Promise<boolean>
  begin(start: number, mime: string): Promise<string>
  append(id: string, bytes: ArrayBuffer, end: number): Promise<void>
  finish(id: string, end: number): Promise<void>
  list(): Promise<ReplayInfo>
  read(id: string): Promise<ArrayBuffer>
  verify(ids: string[]): Promise<boolean>
  purge(ids: string[]): Promise<number>
  reveal(): Promise<void>
  /** The main process opens a native folder picker. Keep existing files where they are. */
  chooseFolder(reset?: boolean): Promise<void>
}
export const REPLAY_CHANNEL = 'q:replay'
export const REPLAY_STOP = 'q:stop-replay'
export const Q_HIDDEN = 'q:window-hidden'
export const REPLAY_MINUTE = 'q:replay-minute'
