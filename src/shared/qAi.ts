/**
 * A separate, optional conversation lane. It cannot write the journal, run tools or place orders.
 * Q needs no account and no API key: 'off' (the built-in rules, counts, chart reader and candle
 * checks) and 'ollama' (a local model on this PC) are all it offers. 'openai' is for the developer's
 * own `npm run dev`, started with TRADING_NOTES_Q_OPENAI=1 (`Q_CLOUD_SETTING`); a build has no such code.
 */
export type QEngine = 'off' | 'ollama' | 'openai'
/** The environment variable that shows the OpenAI option in `npm run dev`. Off by default, and nothing in a build. */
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
/** The AI on this PC (Ollama), as Q settings shows it. */
export interface QLocal {
  /** His switch, on until he turns it off. On, Q finds the AI by itself when a question needs it; off, it never looks. */
  on: boolean
  /** The model Q uses; '' while there is none on this PC. */
  model: string
  /** That model can look at pictures. */
  sees: boolean
  /** There is none now, but he had one: its program is not running, most likely. */
  stopped: boolean
  /** The setup the installer brings is here to be opened. */
  setup: boolean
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
  /** The same, once Q has looked for an AI on this PC, if he left that on. */
  find(): Promise<QStatus>
  /** What Q settings shows of it, looked up now; `on`: his switch. */
  local(on?: boolean): Promise<QLocal>
  /** Opens the setup the installer brings. */
  setUp(): Promise<void>
  /** Whether George, the voice of a program he may run on this PC, can speak now. */
  george(): Promise<boolean>
  configure(settings: QSettings): Promise<QStatus>
  probe(): Promise<string>
  ask(request: QRequest): Promise<QReply>
  transcribe(input: QRecording): Promise<string>
}
export type QResult<T> = { ok: true; value: T } | { ok: false; message: string }
export const Q_CHANNEL = {
  status: 'q:status',
  find: 'q:find',
  local: 'q:local',
  setUp: 'q:set-up',
  george: 'q:george',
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
