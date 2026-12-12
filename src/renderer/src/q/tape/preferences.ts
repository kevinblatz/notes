import { z } from 'zod'
import { withinSchedule } from './timeline'

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const preferences = z.object({
  quality: z.enum(['compact', 'balanced', 'sharp', 'wide']).catch('balanced'),
  fps: z.union([z.literal(10), z.literal(15), z.literal(24)]).catch(15),
  codec: z.enum(['auto', 'vp8', 'vp9', 'h264']).catch('auto'),
  from: clock.catch('07:30'),
  to: clock.catch('15:15'),
  days: z.enum(['weekdays', 'all']).catch('weekdays'),
  zone: z.enum(['America/New_York', 'America/Chicago', 'local']).catch('America/Chicago'),
  before: z.number().int().min(1).max(30).catch(5),
  after: z.number().int().min(1).max(30).catch(5),
  quota: z.number().int().min(1).max(4096).catch(50),
  keepDays: z.union([z.literal(0), z.literal(2), z.literal(7), z.literal(30)]).catch(0)
})
export type RecorderPrefs = z.infer<typeof preferences>
export const quality = {
  compact: { width: 1280, height: 720, mbps: 1, label: '720p · 1 Mbps' },
  balanced: { width: 1920, height: 1080, mbps: 2, label: '1080p · 2 Mbps' },
  sharp: { width: 1920, height: 1080, mbps: 4, label: '1080p · 4 Mbps' },
  wide: { width: 2560, height: 1440, mbps: 6, label: '1440p · 6 Mbps' }
}
export function validPrefs(input: unknown): RecorderPrefs {
  const result = preferences.safeParse(input)
  return result.success ? result.data : preferences.parse({})
}
export function replayZone(prefs: RecorderPrefs) {
  return prefs.zone === 'local' ? Intl.DateTimeFormat().resolvedOptions().timeZone : prefs.zone
}
export function activeHours(now: number, prefs: RecorderPrefs) {
  return withinSchedule(now, prefs.from, prefs.to, replayZone(prefs), prefs.days === 'weekdays')
}
export function rateLabel(prefs: RecorderPrefs) {
  const profile = quality[prefs.quality]
  return ((profile.mbps * 3600) / 8000).toFixed(2) + ' GB/hour at target bitrate'
}
