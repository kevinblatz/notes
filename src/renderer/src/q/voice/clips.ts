import type { QVoice } from '@shared/qSpeak'
import fable from './samples/fable.wav?url'
import bm_george from './samples/bm_george.wav?url'
import onyx from './samples/onyx.wav?url'
import echo from './samples/echo.wav?url'
import ash from './samples/ash.wav?url'
import nova from './samples/nova.wav?url'

// 32 RMS bins per recording, normalized within each sample.
export const clips: Record<QVoice, { name: string, src: string, peaks: number[] }> = {
  fable: { name: 'Fable', src: fable, peaks: [16, 12, 5, 11, 4, 5, 8, 4, 5, 3, 7, 7, 6, 6, 5, 7, 4, 5, 4, 2, 10, 17, 6, 7, 6, 5, 8, 7, 5, 6, 6, 4] },
  bm_george: { name: 'George', src: bm_george, peaks: [2, 16, 15, 13, 7, 13, 12, 14, 3, 13, 11, 13, 12, 12, 5, 2, 8, 17, 11, 12, 13, 8, 12, 8, 14, 10, 9, 10, 11, 4, 2, 2] },
  onyx: { name: 'Onyx', src: onyx, peaks: [10, 16, 17, 13, 9, 11, 3, 3, 12, 10, 6, 5, 8, 5, 5, 4, 2, 2, 5, 15, 10, 11, 9, 11, 9, 11, 5, 6, 5, 2, 2, 2] },
  echo: { name: 'Echo', src: echo, peaks: [14, 17, 10, 9, 7, 12, 15, 8, 10, 7, 8, 13, 8, 11, 7, 9, 9, 4, 2, 2, 14, 10, 11, 10, 10, 6, 10, 5, 6, 10, 4, 2] },
  ash: { name: 'Ash', src: ash, peaks: [15, 13, 15, 17, 10, 12, 13, 12, 4, 7, 17, 13, 13, 12, 12, 14, 10, 6, 2, 13, 13, 11, 15, 11, 12, 11, 12, 12, 10, 12, 8, 3] },
  nova: { name: 'Nova', src: nova, peaks: [14, 12, 11, 15, 12, 12, 10, 9, 10, 9, 8, 3, 2, 5, 17, 8, 11, 15, 12, 13, 6, 10, 11, 10, 8, 8, 10, 10, 9, 9, 3, 2] },
}
