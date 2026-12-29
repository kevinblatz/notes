import { Q_SPEAK } from '@shared/qSpeak'
import { invoke } from './qAi'

export function qSpeak(voice: string, text: string): Promise<Uint8Array> {
  return invoke(Q_SPEAK, { voice, text })
}
