/** What something says, as text that is the same on every computer: JSON with its keys in order, and what is undefined left out. */
export function canon(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (typeof value !== 'object') return typeof value === 'function' || typeof value === 'symbol' ? 'null' : JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canon).join(',')}]`
  if (ArrayBuffer.isView(value)) return `{"bytes":"${hex(value)}"}`
  const from = value as Record<string, unknown>
  const parts: string[] = []
  for (const key of Object.keys(from).sort()) if (from[key] !== undefined) parts.push(`${JSON.stringify(key)}:${canon(from[key])}`)
  return `{${parts.join(',')}}`
}

/** The packed candles of a day: a Buffer and a plain array of the same bytes say the same. */
function hex(view: ArrayBufferView): string {
  let text = ''
  for (const byte of new Uint8Array(view.buffer, view.byteOffset, view.byteLength)) text += (byte < 16 ? '0' : '') + byte.toString(16)
  return text
}
