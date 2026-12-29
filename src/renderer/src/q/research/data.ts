import { commit, readAll, readOne } from './db'
import { describeSeries, type Series, type SeriesInfo } from './series'
export type { Series, SeriesInfo } from './series'
let cached: Series | undefined
export async function getSeries(id?: string): Promise<Series | undefined> {
  const key = id ?? (await readOne<string>('prefs', 'active'))
  if (!key) return
  if (key === cached?.id) return cached
  const series = await readOne<Series>('bars', key)
  if (series?.id === key) cached = series
  return series
}
export const catalog = async () => (await readAll<SeriesInfo>('catalog')).sort((a, b) => b.savedAt - a.savedAt)
export async function saveSeries(series: Series, name: string) {
  await commit(
    ['bars', series.id, series],
    ['catalog', series.id, describeSeries(series, name, Date.now())],
    ['prefs', 'active', series.id]
  )
  cached = series
}
export async function chooseSeries(key: string) {
  const series = await getSeries(key)
  if (!series) throw new Error('The selected history is no longer available.')
  await commit(['prefs', 'active', key])
  return series
}
export async function dropSeries(key: string) {
  const active = await readOne<string>('prefs', 'active')
  await commit(['bars', key], ['catalog', key], ['prefs', 'active', key === active ? undefined : active])
  if (key === cached?.id) cached = undefined
}
