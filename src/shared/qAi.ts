/**
 * A separate, optional conversation lane. It cannot write the journal, run tools or place orders.
 * Q needs no account and no API key: 'off' (the built-in rules, counts, chart reader and candle
 * checks) and 'ollama' (a local model on this PC) are all it offers. 'openai' is a developer
 * setting only, off unless the app is started with TRADING_NOTES_Q_OPENAI=1 (`Q_CLOUD_SETTING`).
 */
export type QEngine = 'off' | 'ollama' | 'openai'
/** The environment variable of the developer setting that shows the OpenAI option. Off by default. */
export const Q_CLOUD_SETTING = 'TRADING_NOTES_Q_OPENAI'
export interface QStatus {
  provider: QEngine
  model: string
  hasKey: boolean
  canTranscribe: boolean
  /** The developer setting is on: the OpenAI option, its key and its voices may be shown. False for everyone else. */
  cloud: boolean
  /**
   * An OpenAI key is saved on this PC (encrypted), whatever the setting: with the setting off, one
   * an earlier version left, which Q never uses. Q settings offers to remove it.
   */
  storedKey: boolean
}
export interface QAnnotation {
  /** Relative to the original image, with the origin at its upper left. */
  x: number
  y: number
  label: string
  image: number
}
export interface QReply {
  text: string
  annotations: QAnnotation[]
}
export interface QSettings {
  provider: QEngine
  model: string
  /** Omitting the key preserves the saved one. It never comes back to the page. */
  key?: string
  forgetKey?: boolean
}
export interface QRequest {
  question: string
  context: string
  images: string[]
}
export interface QRecording {
  bytes: ArrayBuffer
  mime: string
}
export interface QAi {
  status(): Promise<QStatus>
  configure(settings: QSettings): Promise<QStatus>
  probe(): Promise<string>
  ask(request: QRequest): Promise<QReply>
  transcribe(input: QRecording): Promise<string>
}
export type QResult<T> = { ok: true; value: T } | { ok: false; message: string }
export const Q_CHANNEL = {
  status: 'q:status',
  configure: 'q:configure',
  probe: 'q:probe',
  ask: 'q:ask',
  transcribe: 'q:transcribe'
} as const

declare global {
  interface Window {
    qAi: QAi
  }
}
